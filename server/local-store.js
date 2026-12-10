// Local disk copy of the app's saved state and media, served by the Vite dev/preview server at /x/store.
// The app has no backend: this only exists while `npm run dev` / `npm run preview` runs. Files live in
// <project>/data (git-ignored): state.json (mode 600; API keys live in the system keyring, see keys.js) and <ns>/<id>.<ext> media files.
import { execFile } from 'node:child_process';
import { copyFile, chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile, appendFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createStoreV2 } from './store-v2.js';
import { createSqliteStore, sqliteHead, stripSqliteKeys, validateSqliteCommit } from './store-sqlite.js';
import { BROTLI_MAX_BYTES, handleUnbrotli } from './brotli.js';
import { EPS_MAX_BYTES, handleEps } from './eps.js';
import { PROVIDERS, createKeyStore, maskOf, sanitizeKeysInText } from './keys.js';
import { handleProxy } from './provider-proxy.js';
import { recordLosses, recordsBody } from './save-guard.js';
import { recordIndex } from './sqlite/delta-client.mjs';

const run = promisify(execFile);
/** data/logs/app.log rotates here: the previous file is kept as app.log.1 and then overwritten. */
const LOG_MAX_BYTES = 5 * 1024 * 1024;
/** A performance trace (ADR 0012) stops growing here: a session left on cannot fill the disk. */
const TRACE_MAX_BYTES = 50 * 1024 * 1024;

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

const MIME_EXT = {
  'model/gltf-binary': 'glb',
  'application/zip': 'zip',
  'application/vnd.autodesk.fbx': 'fbx',
  'model/obj': 'obj',
  'model/vnd.usdz+zip': 'usdz',
  'model/vnd.usd': 'usd',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  // Audio: the x- aliases first, so the reverse table maps each extension to the standard type.
  'audio/x-wav': 'wav',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/x-m4a': 'm4a',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/webm': 'weba',
};
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]));
const SAFE = /^[A-Za-z0-9_-]+$/;
const BACKUP_EVERY_MS = 10 * 60_000;
const BACKUPS_KEPT = 20;

/** @param {string} [root] project folder (default: where Vite runs, i.e. the project root) */
/** The body of a 409: why it was refused ('conflict' or 'possible-loss'), the current savedAt and, for a loss, the kept copy. */
const conflictBody = ({ reason = 'conflict', savedAt, sessionId, diskHash, rejectedFile, losses, total, records }) => JSON.stringify({ reason, ...(sessionId ? { sessionId } : {}), ...(diskHash ? { diskHash } : {}), ...(losses ? { losses } : {}), ...(total ? { total } : {}), ...(records ? { records } : {}), ...(rejectedFile ? { rejectedFile } : {}), savedAt });

/** Library guard for a format-1 write: what it loses of the records on disk ([] when either text cannot be read, as before). */
function recordsLost(prev, next) {
  try {
    const a = JSON.parse(prev.toString('utf8')).state, b = JSON.parse(next.toString('utf8')).state;
    const removed = new Set(Object.keys(a?.sessions ?? {}).filter((id) => !Object.hasOwn(b?.sessions ?? {}, id)));
    return recordsBody(recordLosses(recordIndex(a), recordIndex(b), removed));
  } catch { return []; }
}

export function localStore(root = process.cwd(), dataDir = 'data') {
  const dir = resolve(root, dataDir);
  const stateFile = join(dir, 'state.json');
  const sandbox = dir === resolve(root, '.sandbox/data');
  // Format 2 (ADR 0014): once store-v2/HEAD.json exists, reads are assembled from it and state writes become commits.
  const v2 = createStoreV2(dir);
  let sqlite = null;
  const sqliteStore = () => (sqlite ??= createSqliteStore(dir));
  const v2Files = () => stat(join(dir, 'store-v2', 'HEAD.json')).then(() => true, () => false);
  const legacyFile = () => stat(stateFile).then(() => true, () => false);
  // Format 1 (state.json) and format 2 (HEAD.json) stay on their files until phase 2 imports them.
  // SQLite is only for a folder that does not have those files yet, or that already has a readable head.
  // A broken ogs.sqlite throws here: it is never treated as "no store".
  async function commitStore() {
    if (sqliteHead(dir)) return sqliteStore();
    if (await v2Files() || await legacyFile()) return v2;
    return sqliteStore();
  }
  // API keys (keys.js): keyring or keys.json, never in the saved state. Keys still in the state files move out once, at start.
  const keys = createKeyStore(dir);
  let migration = null;
  const migrateKeys = () => (migration ??= serialState(() => keys.migrate()).catch(() => ({ migrated: [], backups: [], failed: ['error'] })));

  // State writes run one at a time, check and write together: two tabs can never both pass the baseAt check
  // before either writes. A failed write does not stop the queue.
  let stateQueue = Promise.resolve();
  let lastBackup = 0;
  function serialState(fn) {
    const run = stateQueue.then(fn);
    stateQueue = run.catch(() => undefined);
    return run;
  }

  /** Write via a temp file + rename, so an interrupted write never leaves a broken file. */
  async function atomic(path, data, mode) {
    await mkdir(dirname(path), { recursive: true });
    // Each write has its own temp file: two writes at once never share (or rename away) each other's.
    const tmp = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, data, { mode });
      await rename(tmp, path);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
    if (mode) await chmod(path, mode);
  }

  /** "asset:ast_1" → { ns: "asset", id: "ast_1" }; anything else is rejected (no path traversal). */
  function parseKey(key) {
    const [ns, id, extra] = key.split(':');
    return ns && id && extra === undefined && SAFE.test(ns) && SAFE.test(id) ? { ns, id } : null;
  }

  async function findBlob(ns, id) {
    const files = await readdir(join(dir, ns)).catch(() => []);
    const name = files.find((f) => f.startsWith(`${id}.`) && !f.endsWith('.tmp'));
    return name ? join(dir, ns, name) : null;
  }

  async function body(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks);
  }

  /** 127.0.0.0/8 and ::1, also as IPv4-mapped IPv6 (::ffff:127.x.x.x). */
  const isLoopback = (addr) => typeof addr === 'string' && (addr === '::1' || /^(::ffff:)?127\.\d+\.\d+\.\d+$/.test(addr));

  async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const path = url.pathname.slice('/x/store'.length);
    const send = (status, data = '', type = 'text/plain') => {
      res.statusCode = status;
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'no-store');
      res.end(data);
    };

    // Only this computer: with `vite --host` the server is reachable from the local network, and a device there could
    // read state.json (API keys included) or write. Every real request has a socket; one without it is refused too.
    if (!isLoopback(req.socket?.remoteAddress)) return send(403, 'only from this computer');

    if (path === '/ping') return send(200, 'ok');
    // Keys still in the saved state move out before the page can read it (a no-op after the first time).
    const m = await migrateKeys();

    // Writes (state, media, log, trace, join, wipe) only from the app itself: they carry X-OGS, which a page on another site
    // cannot send without a preflight the dev server refuses, and any Origin they carry is this server's own.
    // A plain cross-site POST (no preflight needed) would otherwise reach /wipe.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // Automated browsers may write only to the sandbox (.sandbox/data): tests save and reload there, never on real data.
      if (req.headers['x-ogs-automated'] === '1' && !sandbox) return send(403, 'automated writes are forbidden');
      const origin = req.headers.origin;
      if (req.headers['x-ogs'] !== '1' || (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`)) {
        return send(403, 'writes only from the app');
      }
    }

    // Keys and provider calls (docs/seguridad.md): the page never holds a key. Same loopback and X-OGS checks as every write.
    if (path === '/keys' || path.startsWith('/keys/') || path === '/proxy') {
      if (path === '/keys' && req.method === 'GET') return send(200, JSON.stringify({ ...(await keys.status()), migrated: m.migrated, failed: m.failed }), 'application/json');
      if (path.startsWith('/keys/')) {
        const p = path.slice('/keys/'.length);
        if (!PROVIDERS.includes(p)) return send(404, 'unknown provider');
        if (req.method === 'PUT') {
          let key;
          try { key = JSON.parse((await body(req)).toString('utf8')).key; } catch { return send(400, 'not a key'); }
          const where = await keys.set(p, key);
          if (!where) return send(400, 'not a key');
          return send(200, JSON.stringify({ mask: maskOf(String(key).trim()), where, ...(await keys.status()) }), 'application/json');
        }
        if (req.method === 'DELETE') { await keys.remove(p); return send(204); }
      }
      if (path === '/proxy' && req.method === 'POST') return handleProxy(req, res, keys);
      return send(405, 'method not allowed');
    }

    // Format 2 commit: the app sends the global record and only the sessions that changed (ADR 0014).
    if (path === '/v2/commit' && req.method === 'PUT') {
      let payload;
      try { payload = JSON.parse((await body(req)).toString('utf8')); } catch { return send(400, 'not a commit'); }
      if (payload && typeof payload === 'object') {
        if (typeof payload.globals === 'string') payload.globals = sanitizeKeysInText(payload.globals);
        if (typeof payload.delta?.small === 'string') payload.delta.small = sanitizeKeysInText(payload.delta.small);
      }
      const r = await serialState(async () => {
        if (!sqliteHead(dir) && !(await v2Files()) && !(await legacyFile())) {
          const invalid = validateSqliteCommit(payload, true);
          if (invalid) return invalid;
        }
        return (await commitStore()).commit(payload);
      });
      if (r.status === 409) return send(409, conflictBody(r), 'application/json');
      if (r.snapshotError) res.setHeader('X-OGS-Snapshot', 'failed');
      return send(r.status, r.reason ?? '');
    }

    // EPS to PNG through the system Ghostscript (eps.js). Behind the write checks above: only the app sends it.
    if (path === '/eps' && req.method === 'POST') {
      if (Number(req.headers['content-length'] ?? 0) > EPS_MAX_BYTES) return send(413, 'EPS file too large');
      const r = await handleEps(await body(req));
      return send(r.status, r.body, r.type);
    }

    // The Brotli part of a WOFF2 font (brotli.js). Behind the same checks.
    if (path === '/unbrotli' && req.method === 'POST') {
      if (Number(req.headers['content-length'] ?? 0) > BROTLI_MAX_BYTES) return send(413, 'font too large');
      const r = await handleUnbrotli(await body(req));
      return send(r.status, r.body, r.type);
    }

    if (path === '/state') {
      if (req.method === 'GET' && sqliteHead(dir)) return send(200, sqliteStore().read(), 'application/json');
      if (req.method === 'GET' && (await v2.readHead())) return send(200, await v2.read(), 'application/json');
      if (req.method === 'GET') return send(200, await readFile(stateFile).catch(() => ''), 'application/json');
      if (req.method === 'PUT' && (sqliteHead(dir) || await v2.readHead())) {
        const text = sanitizeKeysInText((await body(req)).toString('utf8'), true);
        const store = sqliteHead(dir) ? sqliteStore() : v2;
        const r = await serialState(() => store.commitLegacy(text));
        if (r.status === 409) return send(409, conflictBody(r), 'application/json');
        return send(r.status === 204 ? 204 : r.status);
      }
      if (req.method === 'PUT') {
        // A tab says which saved state it worked from (baseAt). If the file has moved on since (another tab saved),
        // the write is refused instead of overwriting newer work with an older copy.
        let next = await body(req);
        const base = /^\{"savedAt":\d+,"baseAt":(\d+),/.exec(next.toString('utf8', 0, 80))?.[1];
        // Only a whole state the app wrote replaces the file: it starts with its stamps and ends its object. A cheap
        // check (no parse of the whole document): a truncated or foreign body would leave the app unable to load.
        if (base == null || next.toString('utf8', Math.max(0, next.length - 16)).trimEnd().slice(-1) !== '}') {
          return send(400, 'not a saved state');
        }
        if (next.includes('"keys"') || next.includes('\\u')) {
          const sanitized = sanitizeKeysInText(next.toString('utf8'), true);
          next = Buffer.from(sanitized, 'utf8');
        }
        const conflict = await serialState(async () => {
          const head = await readFile(stateFile).then((b) => b.toString('utf8', 0, 40)).catch(() => '');
          const current = /^\{"savedAt":(\d+)/.exec(head)?.[1];
          if (current && current !== base) return Number(current);
          // The user's data is never exposed to loss (AGENTS.md, critical rule). A write that drops more than half the
          // sessions (an empty or foreign browser profile opening the app) is kept aside, never over the file; and the
          // file goes to data/backups before a shrinking write and at most every 10 minutes (rename: no extra copy).
          const sessions = (b) => (b.toString('utf8').match(/"id":"ses_/g) ?? []).length;
          const old = await readFile(stateFile).catch(() => null);
          const had = old ? sessions(old) : 0;
          const has = sessions(next);
          const records = old ? recordsLost(old, next) : [];
          if ((had >= 2 && has < had / 2) || records.length) {
            const rejectedFile = `rejected-${Date.now()}.json`;
            await atomic(join(dir, 'backups', rejectedFile), next, 0o600);
            return { reason: 'possible-loss', ...(records.length ? { records } : {}), rejectedFile, savedAt: Number(current) };
          }
          if (old && (has < had || Date.now() - lastBackup > BACKUP_EVERY_MS)) {
            await mkdir(join(dir, 'backups'), { recursive: true });
            await rename(stateFile, join(dir, 'backups', `state-${Date.now()}.json`));
            lastBackup = Date.now();
            const kept = (await readdir(join(dir, 'backups'))).filter((f) => f.startsWith('state-')).sort();
            for (const f of kept.slice(0, -BACKUPS_KEPT)) await rm(join(dir, 'backups', f), { force: true });
          }
          await atomic(stateFile, next, 0o600);
          return null;
        });
        if (conflict != null) return send(409, conflictBody(typeof conflict === 'object' ? conflict : { reason: 'conflict', savedAt: conflict }), 'application/json');
        return send(204);
      }
    }

    if (path === '/blobs' && req.method === 'GET') {      const keys = [];
      for (const ns of await readdir(dir).catch(() => [])) {
        if (!SAFE.test(ns)) continue;
        for (const f of await readdir(join(dir, ns)).catch(() => [])) {
          const id = f.slice(0, f.lastIndexOf('.'));
          if (SAFE.test(id) && !f.endsWith('.tmp')) keys.push(`${ns}:${id}`);
        }
      }
      return send(200, JSON.stringify(keys), 'application/json');
    }

    if (path.startsWith('/blob/')) {
      const key = parseKey(decodeURIComponent(path.slice('/blob/'.length)));
      if (!key) return send(400, 'bad key');
      const existing = await findBlob(key.ns, key.id);
      if (req.method === 'GET') {
        if (!existing) return send(404);
        // Stored media is served as data, never as a page of the app: no type sniffing, and a document opened
        // straight from here (an SVG with a script) runs sandboxed. <img>, <video> and fetch are not affected.
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', 'sandbox');
        return send(200, await readFile(existing), EXT_MIME[existing.split('.').pop()] ?? 'application/octet-stream');
      }
      if (req.method === 'PUT') {
        const ext = MIME_EXT[(req.headers['content-type'] ?? '').split(';')[0]] ?? 'bin';
        const target = join(dir, key.ns, `${key.id}.${ext}`);
        await atomic(target, await body(req));
        if (existing && existing !== target) await rm(existing, { force: true });
        return send(204);
      }
      if (req.method === 'DELETE') {
        if (existing) await rm(existing, { force: true });
        return send(204);
      }
    }

    // join_clips: the clips are already in data/ (the app writes them first); the joined MP4 is returned, not kept.
    if (path === '/join' && req.method === 'POST') {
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

    // One JSON line per event that matters (T5). Rotated at 5 MB: app.log becomes app.log.1 and a fresh one starts.
    if (path === '/log' && req.method === 'POST') {
      const text = (await body(req)).toString('utf8').slice(0, 4000).replace(/[\r\n]+/g, ' ');
      const logDir = join(dir, 'logs');
      const logFile = join(logDir, 'app.log');
      await mkdir(logDir, { recursive: true });
      const size = await stat(logFile).then((s) => s.size).catch(() => 0);
      if (size > LOG_MAX_BYTES) await rename(logFile, join(logDir, 'app.log.1')).catch(() => undefined);
      await appendFile(logFile, `${text}\n`, { mode: 0o600 });
      return send(204);
    }

    // Performance trace of a test session (ADR 0012): JSON lines appended to logs/trace-<id>.jsonl, capped per file.
    if (path === '/trace' && req.method === 'POST') {
      const id = url.searchParams.get('id') ?? '';
      if (!/^[\w-]{1,100}$/.test(id)) return send(400, 'bad trace id');
      const lines = (await body(req)).toString('utf8').split('\n').filter((l) => l.startsWith('{') && l.length < 20_000);
      const logDir = join(dir, 'logs');
      const file = join(logDir, `trace-${id}.jsonl`);
      await mkdir(logDir, { recursive: true });
      const size = await stat(file).then((s) => s.size).catch(() => 0);
      if (size > TRACE_MAX_BYTES) return send(413, 'trace file is full');
      if (lines.length) await appendFile(file, `${lines.join('\n')}\n`, { mode: 0o600 });
      return send(204);
    }

    // What is on disk: the folder and the size of each part (Settings → Data).
    if (path === '/info' && req.method === 'GET') {
      const parts = {};
      for (const ns of await readdir(dir).catch(() => [])) {
        if (ns === 'tmp') continue;
        const full = join(dir, ns);
        const st = await stat(full).catch(() => null);
        if (!st) continue;
        if (st.isFile()) { parts[ns] = { files: 1, bytes: st.size }; continue; }
        let files = 0, bytes = 0;
        for (const f of await readdir(full).catch(() => [])) {
          const fs = await stat(join(full, f)).catch(() => null);
          if (fs?.isFile()) { files++; bytes += fs.size; }
        }
        parts[ns] = { files, bytes };
      }
      return send(200, JSON.stringify({ path: dir, parts }), 'application/json');
    }

    // Everything as a ZIP (media folders + state.json without the API keys). Built in data/tmp and removed after.
    if (path === '/export' && req.method === 'GET') {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const id = `${stamp}-${randomUUID().slice(0, 8)}`;
      const work = join(dir, 'tmp', `export-${id}`);
      const out = join(dir, 'tmp', `export-${id}.zip`);
      await mkdir(work, { recursive: true });
      try {
        const sqlite = sqliteHead(dir);
        let raw = '';
        if (sqlite) {
          raw = await serialState(async () => {
            const store = sqliteStore();
            store.recordEvent('export', stamp, { at: stamp });
            store.idle();
            const state = store.read() ?? '';
            const exportedSqlite = join(work, 'ogs.sqlite');
            await copyFile(join(dir, 'ogs.sqlite'), exportedSqlite);
            stripSqliteKeys(exportedSqlite);
            return state;
          });
        } else {
          raw = await serialState(async () => {
            if (await v2.readHead()) return (await v2.read()) ?? '';
            return readFile(join(dir, 'state.json'), 'utf8').catch(() => '');
          });
        }
        if (raw) {
          const clean = sanitizeKeysInText(raw, true);
          const saved = JSON.parse(clean);
          const keys = saved?.state?.settings?.keys;
          if (keys) for (const k of Object.keys(keys)) keys[k] = '';
          await writeFile(join(work, 'state.json'), JSON.stringify(saved, null, 1), { mode: 0o600 });
        }
        const folders = [];
        for (const ns of await readdir(dir).catch(() => [])) {
          if (ns !== 'tmp' && ns !== 'backups' && ns !== 'store-v2' && SAFE.test(ns) && (await stat(join(dir, ns))).isDirectory()) folders.push(ns);
        }
        if (folders.length) await run('zip', ['-rq', out, ...folders, '-x', '*.tmp'], { cwd: dir, maxBuffer: 1 << 24 });
        if (raw) await run('zip', ['-0', '-jq', out, join(work, 'state.json')]);
        if (sqlite) await run('zip', ['-0', '-jq', out, join(work, 'ogs.sqlite')]);
        res.setHeader('Content-Disposition', `attachment; filename="open-gen-studio-${stamp.slice(0, 10)}.zip"`);
        return send(200, await readFile(out), 'application/zip');
      } catch (err) {
        if (err?.code === 'ENOENT') return send(501, 'zip is not installed on this computer');
        throw err;
      } finally {
        await rm(work, { recursive: true, force: true });
        await rm(out, { force: true });
      }
    }

    // "Wipe all data": keep a dated backup instead of deleting, so nothing is lost for good.
    if (path === '/wipe' && req.method === 'POST') {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await rename(dir, join(dirname(dir), `data.bak-${stamp}`)).catch(() => undefined);
      return send(204);
    }

    return send(404, 'not found');
  }

  const middleware = (req, res, next) => {
    if (!req.url?.startsWith('/x/store/')) return next();
    handle(req, res).catch((err) => {
      res.statusCode = 500;
      res.end(String(err?.message ?? err));
    });
  };

  return {
    name: 'local-store',
    configureServer: (server) => { void migrateKeys(); server.middlewares.use(middleware); },
    configurePreviewServer: (server) => { void migrateKeys(); server.middlewares.use(middleware); },
  };
}
