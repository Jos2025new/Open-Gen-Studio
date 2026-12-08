import { blobDb } from '../../lib/idb';
import { setDoc, useStore } from '../../store/store';
import type { DesignDoc, RasterLayer } from '../types';
import * as D from '../design/doc';
import { record } from '../design/history';
import { registerExportDevelopRestorer } from '../design/exportRaster';
import { cloneCanvas, getBuffer, setBuffer } from '../design/raster';
import { decodeExr } from './exrCodec';
import { setHighPrecisionBuffer, deleteHighPrecisionBuffer } from './highPrecisionStore';
import { decodeDng } from './rawDecode';
import { TiledBuffer } from './tiledBuffer';
import { applyViewTransformRgba8, VIEW_TRANSFORM_CATALOG } from './viewTransform';
import {
  DEFAULT_DEVELOP_SETTINGS,
  type DevelopLayerRecord,
  type DevelopSettings,
  type DevelopSourceFormat,
  type RawImportFormat,
} from './developTypes';

/* Non-destructive RAW / EXR / Raster development engine with SHA-256 immutable source storage in blobDb (`raw:<sha256>`) (T5). */

interface DecodedSource {
  width: number;
  height: number;
  rgba: Float32Array;
  rgba8?: Uint8ClampedArray;
  format: DevelopSourceFormat;
}

const RASTER_MAGIC = [0x4f, 0x47, 0x53, 0x52] as const; // 'OGSR'
const RASTER_HEADER_BYTES = 12;

function getDoc(sessionId: string, docId: string): DesignDoc | undefined {
  return useStore.getState().sessions[sessionId]?.docs.find((d) => d.id === docId);
}

const sourceMem = new Map<string, Uint8Array>();
const decodedMem = new Map<string, DecodedSource>();
const beforeCanvasMem = new Map<string, HTMLCanvasElement>();
const layerRecords = new Map<string, DevelopLayerRecord>();
const listeners = new Set<() => void>();
let devVersion = 0;

function emit() {
  devVersion++;
  for (const fn of listeners) fn();
}

/** Clears RAM caches (sourceMem, decodedMem, beforeCanvasMem, layerRecords) while leaving blobDb intact (simulates cold reload). */
export function clearDevelopMemoryCaches(): void {
  sourceMem.clear();
  decodedMem.clear();
  beforeCanvasMem.clear();
  inFlightBefore.clear();
  layerRecords.clear();
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function detectFormat(bytes: Uint8Array, hint?: RawImportFormat): RawImportFormat {
  if (bytes.length >= 4 && bytes[0] === 0x76 && bytes[1] === 0x2f && bytes[2] === 0x31 && bytes[3] === 0x01) return 'exr';
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d))) return 'dng';
  return hint ?? 'raw';
}

function encodeRasterSourceBytes(width: number, height: number, rgba8: Uint8ClampedArray | Uint8Array): Uint8Array {
  const expected = width * height * 4;
  if (rgba8.length !== expected) throw new Error('Raster source pixel length mismatch.');
  const out = new Uint8Array(RASTER_HEADER_BYTES + expected);
  out[0] = RASTER_MAGIC[0];
  out[1] = RASTER_MAGIC[1];
  out[2] = RASTER_MAGIC[2];
  out[3] = RASTER_MAGIC[3];
  const view = new DataView(out.buffer, out.byteOffset, RASTER_HEADER_BYTES);
  view.setUint32(4, width, true);
  view.setUint32(8, height, true);
  out.set(rgba8, RASTER_HEADER_BYTES);
  return out;
}

function decodeRasterSourceBytes(bytes: Uint8Array): DecodedSource {
  if (
    bytes.length < RASTER_HEADER_BYTES
    || bytes[0] !== RASTER_MAGIC[0]
    || bytes[1] !== RASTER_MAGIC[1]
    || bytes[2] !== RASTER_MAGIC[2]
    || bytes[3] !== RASTER_MAGIC[3]
  ) {
    throw new Error('Corrupt immutable raster develop source header.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, RASTER_HEADER_BYTES);
  const width = view.getUint32(4, true);
  const height = view.getUint32(8, true);
  const expected = width * height * 4;
  if (bytes.length !== RASTER_HEADER_BYTES + expected) {
    throw new Error('Corrupt immutable raster develop source payload.');
  }
  const rgba8 = new Uint8ClampedArray(expected);
  rgba8.set(bytes.subarray(RASTER_HEADER_BYTES));
  return { width, height, rgba: rgba8ToSceneLinear(rgba8), rgba8, format: 'raster' };
}

function decodeSourceBytes(bytes: Uint8Array, format: DevelopSourceFormat): DecodedSource {
  if (format === 'raster') return decodeRasterSourceBytes(bytes);
  if (format === 'exr') {
    const img = decodeExr(bytes);
    return { width: img.width, height: img.height, rgba: img.rgba, format: 'exr' };
  }
  const img = decodeDng(bytes);
  return { width: img.width, height: img.height, rgba: img.rgba, format };
}

async function persistImmutableBytes(bytes: Uint8Array): Promise<string> {
  const sourceHash = await sha256Hex(bytes);
  const key = `raw:${sourceHash}`;
  const copy = bytes.slice();
  const existing = await blobDb.get(key);
  const alreadySaved = existing && await sha256Hex(new Uint8Array(await existing.arrayBuffer())) === sourceHash;
  if (!alreadySaved) {
    await blobDb.set(key, new Blob([copy], { type: 'application/octet-stream' }));
    const saved = await blobDb.get(key);
    if (!saved || await sha256Hex(new Uint8Array(await saved.arrayBuffer())) !== sourceHash) {
      throw new Error('Could not persist the immutable develop source.');
    }
  }
  sourceMem.set(sourceHash, copy);
  return sourceHash;
}

/** Stores immutable RAW/EXR bytes by SHA-256 under `raw:<sha256>` in blobDb + memory cache. */
async function storeImmutableRawSource(
  bytes: Uint8Array,
  hint?: RawImportFormat,
): Promise<{ sourceHash: string; format: RawImportFormat; width: number; height: number }> {
  const format = detectFormat(bytes, hint);
  const decoded = decodeSourceBytes(bytes, format);
  const sourceHash = await persistImmutableBytes(bytes);
  decodedMem.set(sourceHash, decoded);
  return { sourceHash, format, width: decoded.width, height: decoded.height };
}

/** Stores untouched raster RGBA8 bytes losslessly by SHA-256 under `raw:<sha256>` in blobDb + memory cache. */
async function storeImmutableRasterSource(
  width: number,
  height: number,
  rgba8: Uint8ClampedArray,
): Promise<{ sourceHash: string; decoded: DecodedSource }> {
  const bytes = encodeRasterSourceBytes(width, height, rgba8);
  const sourceHash = await persistImmutableBytes(bytes);
  const copy8 = new Uint8ClampedArray(rgba8);
  const decoded: DecodedSource = { width, height, rgba: rgba8ToSceneLinear(copy8), rgba8: copy8, format: 'raster' };
  decodedMem.set(sourceHash, decoded);
  return { sourceHash, decoded };
}

function srgbToLinearChannel(u: number): number {
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
}

/** Converts 8-bit sRGB RGBA pixel data into scene-linear Float32 RGBA. */
export function rgba8ToSceneLinear(data: Uint8ClampedArray | Uint8Array): Float32Array {
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = srgbToLinearChannel(data[i] / 255);
    out[i + 1] = srgbToLinearChannel(data[i + 1] / 255);
    out[i + 2] = srgbToLinearChannel(data[i + 2] / 255);
    out[i + 3] = data[i + 3] / 255;
  }
  return out;
}

function buildRgba8Canvas(width: number, height: number, rgba8: Uint8ClampedArray): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(width, height);
  img.data.set(rgba8);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function hydrateBeforeCanvas(layerId: string, src: DecodedSource): HTMLCanvasElement | null {
  const rgba8 = src.rgba8 ?? applyViewTransformRgba8(src.rgba, 'standard-srgb-v1');
  const canvas = buildRgba8Canvas(src.width, src.height, rgba8);
  if (canvas) beforeCanvasMem.set(layerId, canvas);
  return canvas;
}

/** Pure local ($0) auto-develop estimator from scene-linear RGBA luminance and white balance. */
export function computeAutoDevelop(
  srcRgba: Float32Array,
): Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>> {
  const pixels = srcRgba.length / 4;
  if (pixels === 0) return {};
  const stride = Math.max(1, Math.floor(pixels / 8192)) * 4;
  let count = 0;
  let sumLum = 0;
  let sumR = 0;
  let sumB = 0;
  let bright = 0;
  let dark = 0;
  for (let i = 0; i < srcRgba.length; i += stride) {
    if (srcRgba[i + 3] < 0.05) continue;
    const r = Math.max(0, srcRgba[i]);
    const g = Math.max(0, srcRgba[i + 1]);
    const b = Math.max(0, srcRgba[i + 2]);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumLum += lum;
    sumR += r;
    sumB += b;
    if (lum > 0.85) bright++;
    if (lum < 0.04) dark++;
    count++;
  }
  if (count === 0) return {};
  const meanLum = sumLum / count;
  const brightFrac = bright / count;
  const darkFrac = dark / count;
  const rawEv = Math.log2(0.18 / Math.max(0.015, meanLum)) * 0.55;
  const exposureEv = Math.round(Math.max(-1.5, Math.min(1.5, rawEv)) * 10) / 10;
  const highlights = brightFrac > 0.05 ? -Math.min(45, Math.round(15 + brightFrac * 120)) : 0;
  const shadows = darkFrac > 0.2 ? Math.min(40, Math.round(12 + darkFrac * 55)) : 0;
  const contrast = brightFrac < 0.02 && darkFrac < 0.1 ? 14 : 8;
  let temperatureK = 6500;
  if (sumR > 1e-4 && sumB > 1e-4) {
    const shift = Math.log2(sumB / sumR) * 900;
    temperatureK = Math.round(Math.max(5000, Math.min(8000, 6500 + shift)) / 50) * 50;
  }
  return { exposureEv, temperatureK, tint: 0, highlights, shadows, contrast };
}

async function loadDecodedRawSource(sourceHash: string, format: DevelopSourceFormat): Promise<DecodedSource> {
  const hit = decodedMem.get(sourceHash);
  if (hit) return hit;
  let bytes = sourceMem.get(sourceHash);
  if (!bytes) {
    const blob = await blobDb.get(`raw:${sourceHash}`);
    if (!blob) throw new Error(`Immutable ${format.toUpperCase()} develop source "${sourceHash}" not found.`);
    bytes = new Uint8Array(await blob.arrayBuffer());
    if (await sha256Hex(bytes) !== sourceHash) throw new Error(`Immutable ${format.toUpperCase()} source hash mismatch.`);
    sourceMem.set(sourceHash, bytes);
  }
  const decoded = decodeSourceBytes(bytes, format);
  decodedMem.set(sourceHash, decoded);
  return decoded;
}

/** Pure scene-linear development pipeline: EV exposure, WB, highlights/shadows, contrast (preserves HDR > 1.0). */
export function developSceneLinear(srcRgba: Float32Array, settings: DevelopSettings): Float32Array {
  const out = new Float32Array(srcRgba.length);
  const evGain = Math.pow(2, settings.exposureEv);
  // White balance relative to 6500K neutral
  const tempNorm = (settings.temperatureK - 6500) / 4500;
  const wbR = Math.max(0.25, 1 + tempNorm * 0.35);
  const wbG = Math.max(0.25, 1 - (settings.tint / 100) * 0.25);
  const wbB = Math.max(0.25, 1 - tempNorm * 0.35);
  const hiAmt = settings.highlights / 100; // negative pulls down > 0.5 / > 1.0 highlights
  const shAmt = settings.shadows / 100;    // positive lifts darks < 0.25
  const contrastPow = Math.pow(2, settings.contrast / 100);
  const pivot = 0.18;

  for (let i = 0; i < srcRgba.length; i += 4) {
    let r = Math.max(0, srcRgba[i] * evGain * wbR);
    let g = Math.max(0, srcRgba[i + 1] * evGain * wbG);
    let b = Math.max(0, srcRgba[i + 2] * evGain * wbB);

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > 1e-6) {
      let scale = 1;
      if (hiAmt !== 0 && lum > 0.35) {
        const w = Math.min(1, (lum - 0.35) / 1.5);
        scale *= Math.pow(2, hiAmt * w);
      }
      if (shAmt !== 0 && lum < 0.35) {
        const w = Math.min(1, (0.35 - lum) / 0.35);
        scale *= Math.pow(2, shAmt * w * 1.2);
      }
      if (settings.contrast !== 0) {
        const nextLum = pivot * Math.pow(Math.max(1e-6, lum * scale) / pivot, contrastPow);
        scale = nextLum / lum;
      }
      r *= scale;
      g *= scale;
      b *= scale;
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = srcRgba[i + 3];
  }
  return out;
}

function updatePreviewAndHighPrecision(
  layerId: string,
  width: number,
  height: number,
  linearRgba: Float32Array,
  settings: DevelopSettings,
) {
  const tb = new TiledBuffer(width, height, '32-bit-float');
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const alpha = linearRgba[idx + 3];
      tb.setPixel(x, y, linearRgba[idx] * alpha, linearRgba[idx + 1] * alpha, linearRgba[idx + 2] * alpha, alpha);
    }
  }
  setHighPrecisionBuffer(layerId, tb);

  if (typeof document !== 'undefined') {
    const rgba8 = applyViewTransformRgba8(linearRgba, settings.viewTransform);
    const canvas = buildRgba8Canvas(width, height, rgba8);
    if (canvas) setBuffer(layerId, canvas);
  }
}

/** Imports a RAW/DNG/EXR into a document as a non-destructively developed raster layer linked to its immutable source. */
export async function importDevelopSource(
  sessionId: string,
  docId: string,
  bytes: Uint8Array,
  opts: {
    name?: string;
    format?: RawImportFormat;
    settings?: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>;
  } = {},
): Promise<{ layer: string; width: number; height: number; settings: DevelopSettings; view_transform_meta: typeof VIEW_TRANSFORM_CATALOG[DevelopSettings['viewTransform']] }> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const { sourceHash, format, width, height } = await storeImmutableRawSource(bytes, opts.format);
  const src = await loadDecodedRawSource(sourceHash, format);

  const settings: DevelopSettings = {
    ...DEFAULT_DEVELOP_SETTINGS,
    ...opts.settings,
    version: 1,
    sourceHash,
    sourceFormat: format,
    ...(opts.name ? { sourceName: opts.name } : {}),
  };

  const developed = developSceneLinear(src.rgba, settings);
  const rect = { x: 0, y: 0, width: Math.min(doc.width, width), height: Math.min(doc.height, height) };
  const layer: RasterLayer = D.newRasterLayer(opts.name ?? `RAW (${format.toUpperCase()})`, rect, { width, height });
  layer.develop = settings;
  hydrateBeforeCanvas(layer.id, src);
  updatePreviewAndHighPrecision(layer.id, width, height, developed, settings);

  layerRecords.set(layer.id, { layerId: layer.id, width, height, settings });
  setDoc(sessionId, docId, (d) => D.insertLayer({ ...d, activeLayerId: layer.id }, layer, 'above'));
  emit();

  return {
    layer: layer.id,
    width,
    height,
    settings,
    view_transform_meta: VIEW_TRANSFORM_CATALOG[settings.viewTransform],
  };
}

/** Rebuilds a persisted developed layer (RAW, EXR, or Raster) from its immutable blobDb source. */
export async function restoreDevelopLayer(layer: RasterLayer): Promise<void> {
  if (!layer.develop) return;
  const settings = layer.develop;
  const liveAtStart = Object.values(useStore.getState().sessions).some((session) => session.docs.some((doc) => doc.layers.some((item) => item.id === layer.id)));
  if (settings.version !== 1) throw new Error('Unsupported develop settings version.');
  const src = await loadDecodedRawSource(settings.sourceHash, settings.sourceFormat);
  if (liveAtStart && !Object.values(useStore.getState().sessions).some((session) => session.docs.some((doc) => doc.layers.some((item) => item.id === layer.id && item.type === 'raster' && item.develop === settings)))) return;
  if (src.width !== layer.pxWidth || src.height !== layer.pxHeight) throw new Error('Develop source dimensions do not match the layer.');
  hydrateBeforeCanvas(layer.id, src);
  updatePreviewAndHighPrecision(layer.id, src.width, src.height, developSceneLinear(src.rgba, settings), settings);
  layerRecords.set(layer.id, { layerId: layer.id, width: src.width, height: src.height, settings });
  emit();
}

export function getDevelopLayerRecord(layerId: string): DevelopLayerRecord | undefined {
  return layerRecords.get(layerId);
}

export function inspectDevelopLayer(doc: DesignDoc, layerId: string) {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer) throw new Error(`No layer "${layerId}" in document "${doc.id}".`);
  const rec = layer.type === 'raster' && layer.develop
    ? { layerId, width: layer.pxWidth, height: layer.pxHeight, settings: layer.develop } : undefined;
  if (!rec) throw new Error(`Layer "${layerId}" is not a developed RAW/EXR layer.`);
  return {
    doc: doc.id,
    layer: layerId,
    name: layer.name,
    width: rec.width,
    height: rec.height,
    settings: rec.settings,
    view_transform_meta: VIEW_TRANSFORM_CATALOG[rec.settings.viewTransform],
  };
}

/** Enables non-destructive Develop on any regular RasterLayer, persisting untouched pixels in blobDb BEFORE developing. */
const pendingInitializations = new Map<string, Promise<ReturnType<typeof inspectDevelopLayer>>>();

export async function initRasterDevelop(sessionId: string, docId: string, layerId: string, opts: { settings?: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>; recordHistory?: boolean; overrideRgba?: Float32Array } = {}) {
  const key = `${sessionId}:${docId}:${layerId}`;
  const pending = pendingInitializations.get(key);
  if (pending) {
    await pending;
    return opts.settings && Object.keys(opts.settings).length ? updateDevelopSettings(sessionId, docId, layerId, opts.settings, { recordHistory: opts.recordHistory }) : inspectDevelopLayer(getDoc(sessionId, docId)!, layerId);
  }
  const task = initRasterDevelopOnce(sessionId, docId, layerId, opts);
  pendingInitializations.set(key, task);
  try { return await task; } finally { if (pendingInitializations.get(key) === task) pendingInitializations.delete(key); }
}

async function initRasterDevelopOnce(
  sessionId: string,
  docId: string,
  layerId: string,
  opts: {
    settings?: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>;
    recordHistory?: boolean;
    overrideRgba?: Float32Array;
  } = {},
) {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster') throw new Error(`Layer "${layerId}" is not a raster layer.`);
  if (layer.develop) return inspectDevelopLayer(doc, layerId);

  const initialRev = layer.rev;
  let width = layer.pxWidth;
  let height = layer.pxHeight;
  let rgba8: Uint8ClampedArray;
  if (opts.overrideRgba) {
    rgba8 = applyViewTransformRgba8(opts.overrideRgba, 'standard-srgb-v1');
  } else {
    const buf = getBuffer(layer.id);
    if (!buf) throw new Error(`Raster pixels for layer "${layerId}" are not loaded.`);
    width = buf.width;
    height = buf.height;
    const ctx = buf.getContext('2d', { willReadFrequently: true });
    const img = ctx?.getImageData(0, 0, width, height);
    if (!img) throw new Error(`Could not read raster pixels for layer "${layerId}".`);
    rgba8 = new Uint8ClampedArray(img.data);
  }

  const { sourceHash, decoded } = await storeImmutableRasterSource(width, height, rgba8);

  // Re-read live document after async persistence so concurrent edits are never overwritten.
  const liveDoc = getDoc(sessionId, docId);
  if (!liveDoc) throw new Error(`No document "${docId}".`);
  const liveLayer = liveDoc.layers.find((l) => l.id === layerId);
  if (!liveLayer || liveLayer.type !== 'raster') throw new Error(`Layer "${layerId}" is not a raster layer.`);
  if (liveLayer.develop) return inspectDevelopLayer(liveDoc, layerId);
  if (!opts.overrideRgba && liveLayer.rev !== initialRev) {
    throw new Error(`Layer "${layerId}" changed while initializing develop.`);
  }

  const settings: DevelopSettings = {
    ...DEFAULT_DEVELOP_SETTINGS,
    viewTransform: 'standard-srgb-v1',
    ...opts.settings,
    version: 1,
    sourceHash,
    sourceFormat: 'raster',
    sourceName: liveLayer.name,
  };
  if (opts.recordHistory !== false) record(liveDoc);
  hydrateBeforeCanvas(layerId, decoded);
  const developed = developSceneLinear(decoded.rgba, settings);
  updatePreviewAndHighPrecision(layerId, decoded.width, decoded.height, developed, settings);
  layerRecords.set(layerId, { layerId, width: decoded.width, height: decoded.height, settings });
  setDoc(sessionId, docId, (d) => {
    const cur = d.layers.find((l) => l.id === layerId);
    if (!cur || cur.type !== 'raster') return d;
    return D.updateLayer(d, layerId, { develop: settings, rev: cur.rev + 1 });
  });
  emit();
  return inspectDevelopLayer(getDoc(sessionId, docId)!, layerId);
}

/** Updates non-destructive develop settings from the immutable persisted source without ever mutating source bytes. */
export async function updateDevelopSettings(
  sessionId: string,
  docId: string,
  layerId: string,
  patch: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>,
  opts: { recordHistory?: boolean } = {},
) {
  for (const key of ['exposureEv', 'temperatureK', 'tint', 'highlights', 'shadows', 'contrast'] as const) {
    const v = patch[key];
    if (v !== undefined && !Number.isFinite(v)) throw new Error('Develop parameter must be finite.');
  }
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster' || !layer.develop) throw new Error(`Layer "${layerId}" is not a developed RAW/EXR layer.`);
  const src = await loadDecodedRawSource(layer.develop.sourceHash, layer.develop.sourceFormat);
  // Re-read live document state after await so concurrent edits are never overwritten.
  const liveDoc = getDoc(sessionId, docId);
  if (!liveDoc) throw new Error(`No document "${docId}".`);
  const liveLayer = liveDoc.layers.find((l) => l.id === layerId);
  if (!liveLayer || liveLayer.type !== 'raster' || !liveLayer.develop) {
    throw new Error(`Layer "${layerId}" is not a developed RAW/EXR layer.`);
  }
  const nextSettings: DevelopSettings = { ...liveLayer.develop, ...patch, version: 1 };
  if (opts.recordHistory) record(liveDoc);
  hydrateBeforeCanvas(layerId, src);
  const developed = developSceneLinear(src.rgba, nextSettings);
  updatePreviewAndHighPrecision(layerId, src.width, src.height, developed, nextSettings);
  layerRecords.set(layerId, { layerId, width: src.width, height: src.height, settings: nextSettings });
  setDoc(sessionId, docId, (d) => {
    const cur = d.layers.find((l) => l.id === layerId);
    if (!cur || cur.type !== 'raster') return d;
    return D.updateLayer(d, layerId, { develop: nextSettings, rev: cur.rev + 1 });
  });
  emit();
  return inspectDevelopLayer(getDoc(sessionId, docId)!, layerId);
}

/** Resets develop settings to neutral in a single Undo step. */
export async function resetDevelopLayer(sessionId: string, docId: string, layerId: string) {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster' || !layer.develop) throw new Error(`Layer "${layerId}" is not a developed layer.`);
  return updateDevelopSettings(
    sessionId,
    docId,
    layerId,
    {
      exposureEv: 0,
      temperatureK: 6500,
      tint: 0,
      highlights: 0,
      shadows: 0,
      contrast: 0,
      viewTransform: layer.develop.sourceFormat === 'raster' ? 'standard-srgb-v1' : DEFAULT_DEVELOP_SETTINGS.viewTransform,
    },
    { recordHistory: true },
  );
}

/** Local ($0) one-click Auto-Develop reversible in a single Undo step. */
export async function autoDevelopLayer(
  sessionId: string,
  docId: string,
  layerId: string,
  opts: { overrideRgba?: Float32Array } = {},
) {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster') throw new Error(`Layer "${layerId}" is not a raster layer.`);
  const hadDevelop = Boolean(layer.develop);
  const initialRev = layer.rev;
  if (!hadDevelop) {
    await initRasterDevelop(sessionId, docId, layerId, { recordHistory: false, overrideRgba: opts.overrideRgba });
  }
  const curDoc = getDoc(sessionId, docId);
  const curLayer = curDoc?.layers.find((l) => l.id === layerId);
  if (!curLayer || curLayer.type !== 'raster' || !curLayer.develop) {
    throw new Error(`Layer "${layerId}" could not initialize develop.`);
  }
  const src = await loadDecodedRawSource(curLayer.develop.sourceHash, curLayer.develop.sourceFormat);
  const liveDoc = getDoc(sessionId, docId);
  const liveLayer = liveDoc?.layers.find((l) => l.id === layerId);
  if (
    !liveDoc ||
    !liveLayer ||
    liveLayer.type !== 'raster' ||
    !liveLayer.develop ||
    liveLayer.develop.sourceHash !== curLayer.develop.sourceHash ||
    liveLayer.develop.sourceFormat !== curLayer.develop.sourceFormat
  ) {
    throw new Error(`Layer "${layerId}" is no longer available for auto develop.`);
  }
  const autoPatch = computeAutoDevelop(src.rgba);
  const nextSettings: DevelopSettings = { ...liveLayer.develop, ...autoPatch, version: 1 };
  const undoDoc = hadDevelop
    ? liveDoc
    : D.updateLayer(liveDoc, layerId, { develop: undefined, rev: initialRev });
  record(undoDoc);
  hydrateBeforeCanvas(layerId, src);
  const developed = developSceneLinear(src.rgba, nextSettings);
  updatePreviewAndHighPrecision(layerId, src.width, src.height, developed, nextSettings);
  layerRecords.set(layerId, { layerId, width: src.width, height: src.height, settings: nextSettings });
  setDoc(sessionId, docId, (d) => {
    const cur = d.layers.find((l) => l.id === layerId);
    if (!cur || cur.type !== 'raster') return d;
    return D.updateLayer(d, layerId, { develop: nextSettings, rev: cur.rev + 1 });
  });
  emit();
  return inspectDevelopLayer(getDoc(sessionId, docId)!, layerId);
}

/** Untouched original canvas for instant zero-mutation Before / After comparison in Stage (sync cache hit). */
export function getDevelopBeforeCanvas(layer: RasterLayer): HTMLCanvasElement | null {
  const exists = Object.values(useStore.getState().sessions).some((session) => session.docs.some((doc) => doc.layers.some((item) => item.id === layer.id)));
  if (!exists) return null;
  const cached = beforeCanvasMem.get(layer.id);
  if (cached) return cached;
  if (!layer.develop || typeof document === 'undefined') return null;
  const src = decodedMem.get(layer.develop.sourceHash);
  if (!src) return null;
  return hydrateBeforeCanvas(layer.id, src);
}

const inFlightBefore = new Map<string, Promise<HTMLCanvasElement | null>>();

/** Async hydration of the untouched original canvas from blobDb so Before / After works even after cold reload. */
export function ensureDevelopBeforeCanvas(layer: RasterLayer): Promise<HTMLCanvasElement | null> {
  const cached = getDevelopBeforeCanvas(layer);
  if (cached) return Promise.resolve(cached);
  if (!layer.develop) return Promise.resolve(null);
  const key = `${layer.id}:${layer.develop.sourceHash}`;
  const existing = inFlightBefore.get(key);
  if (existing) return existing;
  const { sourceHash, sourceFormat } = layer.develop;
  const pending = (async () => {
    try {
      const src = await loadDecodedRawSource(sourceHash, sourceFormat);
      const stillExists = Object.values(useStore.getState().sessions).some((session) => session.docs.some((doc) => doc.layers.some((item) => item.id === layer.id && item.type === 'raster' && item.develop?.sourceHash === sourceHash)));
      if (!stillExists) return null;
      const canvas = hydrateBeforeCanvas(layer.id, src);
      if (canvas) emit();
      return canvas;
    } finally {
      inFlightBefore.delete(key);
    }
  })();
  inFlightBefore.set(key, pending);
  return pending;
}

/** Re-syncs raster preview buffer when Undo/Redo changes or removes `layer.develop`. */
export function syncDevelopPreview(layer: RasterLayer): void {
  const rec = layerRecords.get(layer.id);
  if (!layer.develop) {
    const orig = beforeCanvasMem.get(layer.id);
    if (orig && rec) {
      setBuffer(layer.id, cloneCanvas(orig));
      layerRecords.delete(layer.id);
      deleteHighPrecisionBuffer(layer.id);
      emit();
    }
    return;
  }
  if (rec && rec.settings === layer.develop) return;
  const src = decodedMem.get(layer.develop.sourceHash);
  if (!src) {
    void restoreDevelopLayer(layer).catch(() => undefined);
    return;
  }
  updatePreviewAndHighPrecision(layer.id, src.width, src.height, developSceneLinear(src.rgba, layer.develop), layer.develop);
  layerRecords.set(layer.id, { layerId: layer.id, width: src.width, height: src.height, settings: layer.develop });
  emit();
}

export function subscribeDevelop(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getDevelopVersion(): number {
  return devVersion;
}

registerExportDevelopRestorer(async (doc) => {
  for (const layer of doc.layers) {
    if (layer.type === 'raster' && layer.visible && layer.develop) {
      const rec = layerRecords.get(layer.id);
      if (!rec || JSON.stringify(rec.settings) !== JSON.stringify(layer.develop)) {
        await restoreDevelopLayer(layer);
      }
    }
  }
});
