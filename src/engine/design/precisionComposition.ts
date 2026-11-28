import type { DesignDoc, Layer } from '../types';
import { getDevelopLayerRecord, restoreDevelopLayer } from '../color/developEngine';
import { getHighPrecisionBuffer, tiledBufferFromRgba8 } from '../color/highPrecisionStore';
import { resolveDocColor } from '../color/profiles';
import { TiledBuffer } from '../color/tiledBuffer';
import { createCompositor } from '../gpu/createCompositor';
import type { CompositorBackendKind, CompositorLayerInput } from '../gpu/backend';
import { drawLayer } from './render';

export interface PrecisionComposition {
  rgba: Float32Array;
  width: number;
  height: number;
  backend: CompositorBackendKind;
}

/** Rasterize ordinary layers using Designer's own drawing routines. */
function rasterize(doc: DesignDoc, layer?: Layer): TiledBuffer {
  if (typeof document === 'undefined') throw new Error('Canvas is required to render this document layer.');
  const canvas = document.createElement('canvas');
  canvas.width = doc.width; canvas.height = doc.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is unavailable.');
  if (layer) drawLayer(ctx, layer, true);
  else if (doc.background) { ctx.fillStyle = doc.background; ctx.fillRect(0, 0, doc.width, doc.height); }
  return tiledBufferFromRgba8(ctx.getImageData(0, 0, doc.width, doc.height).data, doc.width, doc.height, '32-bit-float', resolveDocColor(doc).workingProfile);
}

/** Map source samples into document coordinates, including the layer affine transform. */
function placeRaster(doc: DesignDoc, layer: Extract<Layer, { type: 'raster' }>, source: TiledBuffer): TiledBuffer {
  const out = new TiledBuffer(doc.width, doc.height, '32-bit-float');
  const [a, b, c, d, e, f] = layer.transform ?? [1, 0, 0, 1, 0, 0];
  const det = a * d - b * c;
  if (!det || !layer.width || !layer.height) return out;
  for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) {
    const dx = x + 0.5 - e, dy = y + 0.5 - f;
    const px = (d * dx - c * dy) / det, py = (-b * dx + a * dy) / det;
    const sx = Math.floor((px - layer.x) * source.width / layer.width);
    const sy = Math.floor((py - layer.y) * source.height / layer.height);
    if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue;
    const [r, g, bl, alpha] = source.getPixel(sx, sy);
    if (alpha || r || g || bl) out.setPixel(x, y, r, g, bl, alpha);
  }
  return out;
}

/** Compose the whole page in linear premultiplied space; return straight-alpha float samples. */
export async function composePrecisionDocument(doc: DesignDoc, hideLayerId?: string): Promise<PrecisionComposition> {
  const layers: CompositorLayerInput[] = [];
  if (doc.background) layers.push({ id: 'background', x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer: rasterize(doc) });
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0 || layer.id === hideLayerId) continue;
    if (layer.type === 'fx') throw new Error('High-precision composition does not yet support FX layers.');
    if (layer.type === 'raster' && layer.develop) {
      const record = getDevelopLayerRecord(layer.id);
      if (!getHighPrecisionBuffer(layer.id) || JSON.stringify(record?.settings) !== JSON.stringify(layer.develop)) {
        await restoreDevelopLayer(layer);
      }
    }
    const hp = layer.type === 'raster' ? getHighPrecisionBuffer(layer.id) : undefined;
    const buffer = hp && layer.type === 'raster' ? placeRaster(doc, layer, hp) : rasterize(doc, layer);
    layers.push({ id: layer.id, x: 0, y: 0, opacity: layer.opacity, blend: layer.blend, visible: true, buffer });
  }
  const supportsGpu = layers.every(layer => layer.blend === 'normal' && !layer.fx);
  let compositor = await createCompositor(supportsGpu ? 'webgl2' : 'cpu-float');
  try {
    const options = { width: doc.width, height: doc.height, precision: '32-bit-float' as const };
    let buffer: TiledBuffer;
    try { buffer = await compositor.composite(layers, options); }
    catch (error) {
      if (compositor.kind === 'cpu-float') throw error;
      compositor.dispose();
      compositor = await createCompositor('cpu-float');
      buffer = await compositor.composite(layers, options);
    }
    const rgba = new Float32Array(doc.width * doc.height * 4);
    for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) {
      const [r, g, b, a] = buffer.getPixel(x, y), i = (y * doc.width + x) * 4;
      if (a > 0) { rgba[i] = r / a; rgba[i + 1] = g / a; rgba[i + 2] = b / a; }
      rgba[i + 3] = a;
    }
    return { rgba, width: doc.width, height: doc.height, backend: compositor.kind };
  } finally { compositor.dispose(); }
}
