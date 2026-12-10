import { execFile } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * ffmpeg arguments that join clips in order into one MP4 (join_clips). Every clip is scaled and padded to the
 * first clip's size at 30 fps; a clip without sound gets silence of its length, so the audio stays in sync.
 * Music (O4, OpenMontage sound guide: music 18–20 dB under the voice): looped and cut to the video, faded out;
 * when the clips have sound, it ducks under it (sidechain compression keyed by the clips' audio). All in one pass.
 * @param {Array<{ path: string, audio: boolean, duration: number }>} clips
 * @param {{ width: number, height: number }} size
 * @param {string} out
 * @param {string} [music]
 * @param {{ loudnorm?: boolean }} [opts] loudnorm: the final mix at −14 LUFS (social platforms).
 */
export function joinArgs(clips, size, out, music, opts = {}) {
  const w = size.width + (size.width % 2);
  const h = size.height + (size.height % 2);
  const inputs = [];
  const filters = [];
  clips.forEach((c, i) => {
    inputs.push('-i', c.path);
    filters.push(`[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`);
    filters.push(
      c.audio
        ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=0:${Math.max(0.1, c.duration).toFixed(3)}[a${i}]`,
    );
  });
  const pairs = clips.map((_, i) => `[v${i}][a${i}]`).join('');
  const n = clips.length;
  const last = opts.loudnorm ? 'mix' : 'a';
  if (music) {
    const total = clips.reduce((t, c) => t + Math.max(0.1, c.duration), 0);
    const speech = clips.some((c) => c.audio);
    inputs.push('-stream_loop', '-1', '-i', music);
    filters.push(`${pairs}concat=n=${n}:v=1:a=1[v][ca]`);
    // Alone, the music is the soundtrack (≈ −2 dB); under the clips' sound it starts at ≈ −9 dB and ducks further.
    filters.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(3)},volume=${speech ? 0.35 : 0.8},afade=t=out:st=${Math.max(0, total - 2).toFixed(3)}:d=2[m]`);
    if (speech) {
      filters.push('[ca]asplit=2[cm][key]');
      filters.push('[m][key]sidechaincompress=threshold=0.02:ratio=10:attack=20:release=400[md]');
      filters.push(`[cm][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[${last}]`);
    } else filters.push(`[ca][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[${last}]`);
  } else filters.push(`${pairs}concat=n=${n}:v=1:a=1[v][${last}]`);
  if (opts.loudnorm) filters.push('[mix]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]');
  return [
    '-y', '-loglevel', 'error', ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
    out,
  ];
}

/** Size, length and whether the clip has sound, from ffprobe. */
async function probe(path) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', path]);
  const j = JSON.parse(stdout);
  const v = j.streams?.find((s) => s.codec_type === 'video');
  return { width: v?.width ?? 0, height: v?.height ?? 0, audio: Boolean(j.streams?.some((s) => s.codec_type === 'audio')), duration: Number(j.format?.duration) || 0 };
}

/** join_clips: the clips are already in data/ (the app writes them first); the joined MP4 is returned, not kept. */
export async function handleJoin({ req, body, dir, parseKey, findBlob, send }) {
  const { keys, music, loudnorm } = JSON.parse(String(await body(req)) || '{}');
  if (!Array.isArray(keys) || keys.length < 2 || keys.length > 20) return send(400, 'join needs 2 to 20 clips');
  const clips = [];
  for (const k of keys) {
    const key = parseKey(String(k));
    const file = key && (await findBlob(key.ns, key.id));
    if (!file) return send(404, `clip ${k} is not on disk`);
    clips.push({ path: file, ...(await probe(file).catch(() => null)) });
  }
  if (clips.some((c) => !c.width)) return send(422, 'a clip has no video stream');
  let musicFile = null;
  if (music) {
    const key = parseKey(String(music));
    musicFile = key && (await findBlob(key.ns, key.id));
    if (!musicFile) return send(404, `music ${music} is not on disk`);
  }
  const out = join(dir, 'tmp', `join-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);
  await mkdir(dirname(out), { recursive: true });
  try {
    await run('ffmpeg', joinArgs(clips, clips[0], out, musicFile, { loudnorm: loudnorm === true }), { maxBuffer: 1 << 24 });
    return send(200, await readFile(out), 'video/mp4');
  } catch (err) {
    if (err?.code === 'ENOENT') return send(501, 'ffmpeg is not installed on this computer');
    return send(500, `ffmpeg failed: ${String(err?.stderr || err?.message || err).slice(0, 400)}`);
  } finally {
    await rm(out, { force: true });
  }
}
