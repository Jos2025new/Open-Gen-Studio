import { blobDb } from '../../lib/idb';
import { setDoc } from '../../store/store';
import type { DesignDoc, RasterLayer } from '../types';
import * as A from '../design/actions';
import * as D from '../design/doc';
import { setBuffer } from '../design/raster';
import { decodeExr } from './exrCodec';
import { setHighPrecisionBuffer } from './highPrecisionStore';
import { decodeDng } from './rawDecode';
import { TiledBuffer } from './tiledBuffer';
import { applyViewTransformRgba8, VIEW_TRANSFORM_CATALOG } from './viewTransform';
import {
  DEFAULT_DEVELOP_SETTINGS,
  type DevelopLayerRecord,
  type DevelopSettings,
  type DevelopSourceFormat,
} from './developTypes';

/* Non-destructive RAW / EXR development engine with SHA-256 immutable source storage in blobDb (`raw:<sha256>`) (T5). */

interface DecodedSource {
  width: number;
  height: number;
  rgba: Float32Array;
  format: DevelopSourceFormat;
}

const sourceMem = new Map<string, Uint8Array>();
const decodedMem = new Map<string, DecodedSource>();
const layerRecords = new Map<string, DevelopLayerRecord>();
const listeners = new Set<() => void>();
let devVersion = 0;

function emit() {
  devVersion++;
  for (const fn of listeners) fn();
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function detectFormat(bytes: Uint8Array, hint?: DevelopSourceFormat): DevelopSourceFormat {
  if (bytes.length >= 4 && bytes[0] === 0x76 && bytes[1] === 0x2f && bytes[2] === 0x31 && bytes[3] === 0x01) return 'exr';
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d))) return 'dng';
  return hint ?? 'raw';
}

function decodeSourceBytes(bytes: Uint8Array, format: DevelopSourceFormat): DecodedSource {
  if (format === 'exr') {
    const img = decodeExr(bytes);
    return { width: img.width, height: img.height, rgba: img.rgba, format: 'exr' };
  }
  const img = decodeDng(bytes);
  return { width: img.width, height: img.height, rgba: img.rgba, format };
}

/** Stores immutable RAW/EXR bytes by SHA-256 under `raw:<sha256>` in blobDb + memory cache. */
async function storeImmutableRawSource(
  bytes: Uint8Array,
  hint?: DevelopSourceFormat,
): Promise<{ sourceHash: string; format: DevelopSourceFormat; width: number; height: number }> {
  const format = detectFormat(bytes, hint);
  const decoded = decodeSourceBytes(bytes, format);
  const sourceHash = await sha256Hex(bytes);
  const key = `raw:${sourceHash}`;
  const copy = bytes.slice();
  const existing = await blobDb.get(key);
  const alreadySaved = existing && await sha256Hex(new Uint8Array(await existing.arrayBuffer())) === sourceHash;
  if (!alreadySaved) {
    await blobDb.set(key, new Blob([copy], { type: 'application/octet-stream' }));
    const saved = await blobDb.get(key);
    if (!saved || await sha256Hex(new Uint8Array(await saved.arrayBuffer())) !== sourceHash) {
      throw new Error('Could not persist the immutable RAW/EXR source.');
    }
  }
  sourceMem.set(sourceHash, copy);
  decodedMem.set(sourceHash, decoded);
  return { sourceHash, format, width: decoded.width, height: decoded.height };
}

async function loadDecodedRawSource(sourceHash: string, format: DevelopSourceFormat): Promise<DecodedSource> {
  const hit = decodedMem.get(sourceHash);
  if (hit) return hit;
  let bytes = sourceMem.get(sourceHash);
  if (!bytes) {
    const blob = await blobDb.get(`raw:${sourceHash}`);
    if (!blob) throw new Error(`Immutable RAW/EXR source "${sourceHash}" not found.`);
    bytes = new Uint8Array(await blob.arrayBuffer());
    if (await sha256Hex(bytes) !== sourceHash) throw new Error('Immutable RAW/EXR source hash mismatch.');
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
      tb.setPixel(x, y, linearRgba[idx], linearRgba[idx + 1], linearRgba[idx + 2], linearRgba[idx + 3]);
    }
  }
  setHighPrecisionBuffer(layerId, tb);

  if (typeof document !== 'undefined') {
    const rgba8 = applyViewTransformRgba8(linearRgba, settings.viewTransform);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const img = ctx.createImageData(width, height);
      img.data.set(rgba8);
      ctx.putImageData(img, 0, 0);
      setBuffer(layerId, canvas);
    }
  }
}

/** Imports a RAW/DNG/EXR into a document as a non-destructively developed raster layer linked to its immutable source. */
export async function importDevelopSource(
  sessionId: string,
  docId: string,
  bytes: Uint8Array,
  opts: {
    name?: string;
    format?: DevelopSourceFormat;
    settings?: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>;
  } = {},
): Promise<{ layer: string; width: number; height: number; settings: DevelopSettings; view_transform_meta: typeof VIEW_TRANSFORM_CATALOG[DevelopSettings['viewTransform']] }> {
  const doc = A.getDoc(sessionId, docId);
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

/** Rebuilds a persisted developed layer from its immutable source. */
export async function restoreDevelopLayer(layer: RasterLayer): Promise<void> {
  if (!layer.develop) return;
  const settings = layer.develop;
  if (settings.version !== 1) throw new Error('Unsupported RAW/EXR development settings version.');
  const src = await loadDecodedRawSource(settings.sourceHash, settings.sourceFormat);
  if (src.width !== layer.pxWidth || src.height !== layer.pxHeight) throw new Error('RAW/EXR source dimensions do not match the layer.');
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

/** Updates non-destructive develop settings from the immutable source without ever mutating source bytes. */
export async function updateDevelopSettings(
  sessionId: string,
  docId: string,
  layerId: string,
  patch: Partial<Omit<DevelopSettings, 'version' | 'sourceHash' | 'sourceFormat'>>,
) {
  const doc = A.getDoc(sessionId, docId);
  if (!doc) throw new Error(`No document "${docId}".`);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster' || !layer.develop) throw new Error(`Layer "${layerId}" is not a developed RAW/EXR layer.`);
  const rec = { layerId, width: layer.pxWidth, height: layer.pxHeight, settings: layer.develop };
  const nextSettings: DevelopSettings = { ...rec.settings, ...patch, version: 1 };
  const src = await loadDecodedRawSource(nextSettings.sourceHash, nextSettings.sourceFormat);
  const developed = developSceneLinear(src.rgba, nextSettings);
  updatePreviewAndHighPrecision(layerId, rec.width, rec.height, developed, nextSettings);
  layerRecords.set(layerId, { ...rec, settings: nextSettings });
  setDoc(sessionId, docId, (d) => D.updateLayer(d, layerId, { develop: nextSettings, rev: layer.rev + 1 }));
  emit();
  return inspectDevelopLayer(A.getDoc(sessionId, docId)!, layerId);
}

export function subscribeDevelop(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getDevelopVersion(): number {
  return devVersion;
}
