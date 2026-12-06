import { uid } from './id';
import { getAssetBlob, putAssetBlob } from './idb';
import type { Asset } from '../engine/types';
import { addAssets, useStore } from '../store/store';

export interface DecodedAudio {
  channels: Float32Array[];
  sampleRate: number;
  duration: number;
}

export interface TrimAudioOptions {
  startSec: number;
  endSec: number;
  volumePct: number;
  fadeSec: number;
}

/** Compute normalized visual peak bars in [0.08, 1] from mono PCM samples. */
export function computeWaveformPeaks(samples: Float32Array, bars = 48): number[] {
  const count = Math.max(8, Math.min(128, Math.round(bars)));
  if (!samples.length) return Array.from({ length: count }, () => 0.12);
  const raw: number[] = [];
  const step = Math.max(1, samples.length / count);
  let maxPeak = 0;
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * step);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * step)));
    let peak = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
    }
    if (peak > maxPeak) maxPeak = peak;
    raw.push(peak);
  }
  const scale = maxPeak > 1e-4 ? 1 / maxPeak : 1;
  return raw.map((p) => Math.max(0.08, Math.min(1, p * scale)));
}

/** Deterministic fallback waveform peaks when WebAudio decoding is unavailable (e.g. jsdom or video-only). */
export function fallbackWaveformPeaks(seed: string, bars = 48): number[] {
  const count = Math.max(8, Math.min(128, Math.round(bars)));
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const n = ((hash >>> 0) % 1000) / 1000;
    const envelope = 0.35 + 0.65 * Math.sin(((i + 0.5) / count) * Math.PI);
    out.push(Math.max(0.12, Math.min(0.95, envelope * (0.35 + 0.65 * n))));
  }
  return out;
}

/** Compute live gain multiplier (0..1) for preview playback given trim range, volume% and fade(s). */
export function liveGainAt(timeSec: number, opts: TrimAudioOptions): number {
  if (![timeSec, opts.startSec, opts.endSec, opts.volumePct, opts.fadeSec].every(Number.isFinite)) return 0;
  const base = Math.max(0, Math.min(1, opts.volumePct / 100));
  const span = Math.max(0, opts.endSec - opts.startSec);
  const fade = Math.max(0, Math.min(opts.fadeSec, span / 2));
  if (fade <= 0.001) return base;
  const fromStart = timeSec - opts.startSec;
  const toEnd = opts.endSec - timeSec;
  let env = 1;
  if (fromStart < fade) env = Math.min(env, Math.max(0, fromStart / fade));
  if (toEnd < fade) env = Math.min(env, Math.max(0, toEnd / fade));
  return Math.max(0, Math.min(1, base * env));
}

/** Slice PCM channels to [startSec, endSec], apply volume% and symmetric fade-in/fade-out ramps. */
export function trimAndFadePcm(channels: Float32Array[], sampleRate: number, opts: TrimAudioOptions): Float32Array[] {
  if (!channels.length || sampleRate <= 0) return [];
  const totalSamples = channels[0].length;
  const startIdx = Math.max(0, Math.min(totalSamples - 1, Math.floor(opts.startSec * sampleRate)));
  const endIdx = Math.max(startIdx + 1, Math.min(totalSamples, Math.ceil(opts.endSec * sampleRate)));
  const outLen = Math.max(1, endIdx - startIdx);
  const gain = Math.max(0, Math.min(2, opts.volumePct / 100));
  const fadeSamples = Math.min(Math.floor(Math.max(0, opts.fadeSec) * sampleRate), Math.floor(outLen / 2));

  return channels.map((ch) => {
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      let env = 1;
      if (fadeSamples > 0) {
        if (i < fadeSamples) env = i / fadeSamples;
        else if (i >= outLen - fadeSamples) env = (outLen - 1 - i) / fadeSamples;
      }
      const s = (ch[startIdx + i] ?? 0) * gain * env;
      out[i] = Math.max(-1, Math.min(1, s));
    }
    return out;
  });
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

/** Encode planar Float32 PCM channels into a standard 16-bit PCM RIFF/WAVE Blob (100% local, $0). */
export function encodeWavPcm16(channels: Float32Array[], sampleRate: number): Blob {
  const numChannels = Math.max(1, channels.length);
  const frames = channels[0]?.length ?? 0;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataBytes = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]?.[i] ?? 0));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Parse a standard 16-bit PCM RIFF/WAVE buffer without WebAudio (works in Node/CLI/tests too). */
export function decodeWavPcm16(buffer: ArrayBuffer): DecodedAudio | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  const tag = (off: number) => String.fromCharCode(view.getUint8(off), view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let offset = 12;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let audioFormat = 0;
  let isPcm = false;
  let dataOffset = -1;
  let dataBytes = 0;
  while (offset + 8 <= buffer.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= buffer.byteLength) {
      audioFormat = view.getUint16(body, true);
      numChannels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
      if (audioFormat === 1) {
        isPcm = bitsPerSample === 16;
      } else if (audioFormat === 0xfffe && size >= 40 && body + 40 <= buffer.byteLength) {
        const validBits = view.getUint16(body + 18, true);
        const subFormat = view.getUint16(body + 24, true);
        isPcm = subFormat === 1 && bitsPerSample === 16 && (validBits === 16 || validBits === 0);
      } else {
        isPcm = false;
      }
    } else if (id === 'data') {
      dataOffset = body;
      dataBytes = Math.min(size, buffer.byteLength - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!isPcm || numChannels < 1 || sampleRate <= 0 || dataOffset < 0) return null;
  const frames = Math.floor(dataBytes / (numChannels * 2));
  if (frames <= 0) return null;
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frames));
  let pos = dataOffset;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = view.getInt16(pos, true);
      channels[c][i] = s < 0 ? s / 0x8000 : s / 0x7fff;
      pos += 2;
    }
  }
  return { channels, sampleRate, duration: frames / sampleRate };
}

/** Decode an audio Blob locally via WebAudio (with pure-JS WAV PCM16 fallback); returns null cleanly if unsupported. */
export async function decodeAudioBlob(blob: Blob): Promise<DecodedAudio | null> {
  const buf = await blob.arrayBuffer().catch(() => null);
  if (!buf) return null;
  const Ctor = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (Ctor) {
    let ctx: AudioContext | null = null;
    try {
      ctx = new Ctor();
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      const channels: Float32Array[] = [];
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        channels.push(new Float32Array(decoded.getChannelData(c)));
      }
      return { channels, sampleRate: decoded.sampleRate, duration: decoded.duration };
    } catch {
      // Fall through to pure-JS WAV parser below.
    } finally {
      if (ctx) void ctx.close().catch(() => undefined);
    }
  }
  return decodeWavPcm16(buf);
}

/** Save a trimmed WAV Blob as a new local session asset ($0), never overwriting the original. */
export async function saveTrimmedWavAsset(
  source: Asset,
  wavBlob: Blob,
  startSec: number,
  endSec: number,
): Promise<string> {
  const duration = endSec - startSec;
  const base = (source.name || 'audio').replace(/\.[^.]+$/, '');
  const id = uid('as');
  const asset: Asset = {
    id,
    kind: 'audio',
    mime: 'audio/wav',
    width: 0,
    height: 0,
    duration,
    origin: 'upload',
    stored: true,
    favorite: false,
    createdAt: Date.now(),
    name: `${base} (trim ${startSec.toFixed(1)}s-${endSec.toFixed(1)}s).wav`,
    sessionId: source.sessionId || useStore.getState().activeSessionId,
    place: source.place,
  };
  await putAssetBlob(id, wavBlob);
  addAssets([asset]);
  return id;
}

/** Trim an existing local audio asset and persist a new WAV asset ($0) without overwriting the original. */
export async function trimAudioAssetToWav(opts: {
  assetId: string;
  startSec: number;
  endSec: number;
  volumePct?: number;
  fadeSec?: number;
}): Promise<{ assetId: string; duration: number; mime: 'audio/wav' }> {
  const source = useStore.getState().assets[opts.assetId];
  if (!source || source.kind !== 'audio') throw new Error(`No audio asset "${opts.assetId}".`);
  if (opts.endSec <= opts.startSec) throw new Error('endSec must be greater than startSec.');
  const blob = await getAssetBlob(opts.assetId);
  if (!blob) throw new Error(`Audio bytes for "${opts.assetId}" are not stored locally.`);
  const decoded = await decodeAudioBlob(blob);
  if (!decoded) throw new Error(`Audio asset "${opts.assetId}" could not be decoded locally.`);
  if (![opts.startSec, opts.endSec, opts.volumePct ?? 100, opts.fadeSec ?? 0].every(Number.isFinite) || opts.startSec >= decoded.duration || opts.endSec <= 0) throw new Error('Trim range does not intersect the audio.');
  const clampedStart = Math.max(0, opts.startSec);
  const clampedEnd = Math.min(decoded.duration, opts.endSec);
  const processed = trimAndFadePcm(decoded.channels, decoded.sampleRate, {
    startSec: clampedStart,
    endSec: clampedEnd,
    volumePct: opts.volumePct ?? 100,
    fadeSec: opts.fadeSec ?? 0,
  });
  const wavBlob = encodeWavPcm16(processed, decoded.sampleRate);
  const newId = await saveTrimmedWavAsset(source, wavBlob, clampedStart, clampedEnd);
  return { assetId: newId, duration: clampedEnd - clampedStart, mime: 'audio/wav' };
}
