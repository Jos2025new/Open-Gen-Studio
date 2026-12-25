import type { DesignDoc, Layer } from '../types';
import { getDevelopLayerRecord, restoreDevelopLayer } from '../color/developEngine';
import { getHighPrecisionBuffer, tiledBufferFromRgba8 } from '../color/highPrecisionStore';
import { resolveDocColor } from '../color/profiles';
import { TiledBuffer } from '../color/tiledBuffer';
import { mixFx } from '../fx/canvas';
import { fxPlan } from '../fx/plan';
import { createCompositor, getGpuMode, resolveCompositorPreference } from '../gpu/createCompositor';
import { supportsWebGlLayer } from '../gpu/webglNormal';
import type { CompositorBackendKind, CompositorLayerInput } from '../gpu/backend';
import type { Box } from './doc';
import { drawDoc, drawLayer, layerBox } from './render';

export interface PrecisionComposition {
  rgba: Float32Array;
  width: number;
  height: number;
  backend: CompositorBackendKind;
}

export interface PrecisionRegion {
  box: Box;
  width: number;
  height: number;
  scale: number;
  offsetX?: number;
  offsetY?: number;
  mask?: HTMLCanvasElement;
  maskBox?: Box;
  clip?: (ctx: CanvasRenderingContext2D) => void;
  background?: string | null;
  signal?: AbortSignal;
  onNotice?: (msg: string) => void;
}

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function ensureLayerReady(layer: Layer): Promise<void> {
  if (layer.type === 'raster' && layer.develop) {
    const record = getDevelopLayerRecord(layer.id);
    if (!getHighPrecisionBuffer(layer.id) || JSON.stringify(record?.settings) !== JSON.stringify(layer.develop)) {
      await restoreDevelopLayer(layer);
    }
  }
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  if (typeof document === 'undefined') throw new Error('Canvas is required to render this document layer.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    canvas.width = canvas.height = 0;
    throw new Error('Canvas 2D is unavailable.');
  }
  return { canvas, ctx };
}

function setupRegionTransform(
  ctx: CanvasRenderingContext2D,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  clip?: (ctx: CanvasRenderingContext2D) => void,
): void {
  ctx.beginPath();
  ctx.rect(offsetX, offsetY, box.w * scale, box.h * scale);
  ctx.clip();
  ctx.setTransform(scale, 0, 0, scale, offsetX - box.x * scale, offsetY - box.y * scale);
  clip?.(ctx);
}

/** Rasterize ordinary layers (or background) using Designer's own drawing routines. */
function rasterize(
  doc: DesignDoc,
  width: number,
  height: number,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  clip: ((ctx: CanvasRenderingContext2D) => void) | undefined,
  layer?: Layer,
  background?: string | null,
): TiledBuffer {
  const { canvas, ctx } = makeCanvas(width, height);
  try {
    if (layer) {
      setupRegionTransform(ctx, box, scale, offsetX, offsetY, clip);
      drawLayer(ctx, layer, true);
    } else if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    const data = ctx.getImageData(0, 0, width, height).data;
    return tiledBufferFromRgba8(data, width, height, '32-bit-float', resolveDocColor(doc).workingProfile);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Rasterize a single layer with its clipped FX stack in 8-bit, preserving opacity/blend for float32 composition. */
function rasterizeClipFx(
  doc: DesignDoc,
  width: number,
  height: number,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  clip: ((ctx: CanvasRenderingContext2D) => void) | undefined,
  layer: Exclude<Layer, { type: 'fx' }>,
  fx: Extract<Layer, { type: 'fx' }>[],
): TiledBuffer {
  const { canvas, ctx } = makeCanvas(width, height);
  let current: HTMLCanvasElement = canvas;
  try {
    setupRegionTransform(ctx, box, scale, offsetX, offsetY, clip);
    drawLayer(ctx, layer, true);
    const lb = layerBox(layer);
    const fxRegion = lb
      ? { x: offsetX + (lb.x - box.x) * scale, y: offsetY + (lb.y - box.y) * scale, w: lb.w * scale, h: lb.h * scale }
      : undefined;
    for (const f of fx) {
      const next = mixFx(current, f, { scale, clip: true, region: fxRegion });
      if (next !== current && current !== canvas) current.width = current.height = 0;
      current = next;
    }
    const curCtx = current === canvas ? ctx : current.getContext('2d', { willReadFrequently: true });
    if (!curCtx) throw new Error('Canvas 2D is unavailable.');
    const data = curCtx.getImageData(0, 0, width, height).data;
    return tiledBufferFromRgba8(data, width, height, '32-bit-float', resolveDocColor(doc).workingProfile);
  } finally {
    if (current !== canvas) current.width = current.height = 0;
    canvas.width = canvas.height = 0;
  }
}

/** Rasterize everything up to a `below` FX layer via drawDoc so lower FX + blends flatten cleanly. */
function rasterizeBelowPrefix(
  doc: DesignDoc,
  upToFxId: string,
  width: number,
  height: number,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  clip: ((ctx: CanvasRenderingContext2D) => void) | undefined,
  background: string | null | undefined,
): TiledBuffer {
  const idx = doc.layers.findIndex((l) => l.id === upToFxId);
  const prefixLayers = idx >= 0 ? doc.layers.slice(0, idx + 1) : doc.layers;
  const prefixDoc: DesignDoc = {
    ...doc,
    background: background ?? null,
    pages: doc.pages?.map((p) => (p.id === doc.activePageId ? { ...p, background: background ?? null } : p)),
    layers: prefixLayers,
  };
  const { canvas, ctx } = makeCanvas(width, height);
  try {
    setupRegionTransform(ctx, box, scale, offsetX, offsetY, clip);
    drawDoc(ctx, prefixDoc, { origin: 'export', resolution: 'document', exportScale: scale, unclipped: true, viewport: box });
    const data = ctx.getImageData(0, 0, width, height).data;
    return tiledBufferFromRgba8(data, width, height, '32-bit-float', resolveDocColor(doc).workingProfile);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Map source samples into output coordinates, clamping to the layer's transformed bounding box and yielding per strip. */
async function placeRaster(
  width: number,
  height: number,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  layer: Extract<Layer, { type: 'raster' }>,
  source: TiledBuffer,
  signal?: AbortSignal,
): Promise<TiledBuffer> {
  const out = new TiledBuffer(width, height, '32-bit-float');
  const [a, b, c, d, e, f] = layer.transform ?? [1, 0, 0, 1, 0, 0];
  const det = a * d - b * c;
  if (!det || !layer.width || !layer.height) return out;

  const corners: Array<[number, number]> = [
    [layer.x, layer.y],
    [layer.x + layer.width, layer.y],
    [layer.x, layer.y + layer.height],
    [layer.x + layer.width, layer.y + layer.height],
  ];
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  for (const [lx, ly] of corners) {
    const wx = a * lx + c * ly + e;
    const wy = b * lx + d * ly + f;
    const ox = (wx - box.x) * scale + offsetX;
    const oy = (wy - box.y) * scale + offsetY;
    if (ox < xMin) xMin = ox;
    if (ox > xMax) xMax = ox;
    if (oy < yMin) yMin = oy;
    if (oy > yMax) yMax = oy;
  }
  const clipMinX = Math.max(0, Math.floor(offsetX));
  const clipMaxX = Math.min(width, Math.ceil(offsetX + box.w * scale));
  const clipMinY = Math.max(0, Math.floor(offsetY));
  const clipMaxY = Math.min(height, Math.ceil(offsetY + box.h * scale));
  const minX = Math.max(clipMinX, Math.floor(xMin) - 1);
  const maxX = Math.min(clipMaxX, Math.ceil(xMax) + 1);
  const minY = Math.max(clipMinY, Math.floor(yMin) - 1);
  const maxY = Math.min(clipMaxY, Math.ceil(yMax) + 1);
  if (minX >= maxX || minY >= maxY) return out;

  for (let y = minY; y < maxY; y++) {
    if (((y - minY) & 127) === 127) {
      signal?.throwIfAborted();
      await yieldFrame();
    }
    const py = box.y + (y + 0.5 - offsetY) / scale;
    for (let x = minX; x < maxX; x++) {
      const px = box.x + (x + 0.5 - offsetX) / scale;
      const dx = px - e, dy = py - f;
      const lx = (d * dx - c * dy) / det, ly = (-b * dx + a * dy) / det;
      const sx = Math.floor((lx - layer.x) * source.width / layer.width);
      const sy = Math.floor((ly - layer.y) * source.height / layer.height);
      if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue;
      const [r, g, bl, alpha] = source.getPixel(sx, sy);
      if (alpha || r || g || bl) out.setPixel(x, y, r, g, bl, alpha);
    }
  }
  return out;
}

function renderAlphaMask(
  doc: DesignDoc,
  width: number,
  height: number,
  box: Box,
  scale: number,
  offsetX: number,
  offsetY: number,
  mask: HTMLCanvasElement | undefined,
  maskBox: Box | undefined,
  clip: ((ctx: CanvasRenderingContext2D) => void) | undefined,
): Uint8ClampedArray | null {
  if (!mask && !clip) return null;
  const { canvas, ctx } = makeCanvas(width, height);
  try {
    ctx.setTransform(scale, 0, 0, scale, offsetX - box.x * scale, offsetY - box.y * scale);
    if (clip) clip(ctx);
    if (mask) {
      const mb = maskBox ?? { x: 0, y: 0, w: doc.width, h: doc.height };
      ctx.drawImage(mask, mb.x, mb.y, mb.w, mb.h);
    } else if (clip) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }
    return ctx.getImageData(0, 0, width, height).data;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

function backgroundLinearPixel(doc: DesignDoc, background: string): [number, number, number, number] {
  const { canvas, ctx } = makeCanvas(1, 1);
  try {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const tb = tiledBufferFromRgba8(data, 1, 1, '32-bit-float', resolveDocColor(doc).workingProfile);
    const [r, g, b, a] = tb.getPixel(0, 0);
    return a > 0 ? [r / a, g / a, b / a, a] : [0, 0, 0, 0];
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Compose the page or export region in linear premultiplied space; return straight-alpha float samples. */
export async function composePrecisionDocument(
  doc: DesignDoc,
  hideLayerId?: string,
  region?: PrecisionRegion,
): Promise<PrecisionComposition> {
  const signal = region?.signal;
  signal?.throwIfAborted();

  const width = region?.width ?? doc.width;
  const height = region?.height ?? doc.height;
  const scale = region?.scale ?? 1;
  const box = region?.box ?? { x: 0, y: 0, w: doc.width, h: doc.height };
  const offsetX = region?.offsetX ?? 0;
  const offsetY = region?.offsetY ?? 0;
  const bg = region?.background !== undefined ? region.background : doc.background;
  const deferBg = Boolean(region?.mask || region?.clip);

  const steps = fxPlan(doc.layers, hideLayerId);
  let lastBelowIdx = -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].t === 'below') { lastBelowIdx = i; break; }
  }
  const layers: CompositorLayerInput[] = [];
  let usedFxPass = false;

  if (lastBelowIdx >= 0) {
    const belowStep = steps[lastBelowIdx] as Extract<typeof steps[number], { t: 'below' }>;
    for (const l of doc.layers) {
      if (l.visible && l.opacity > 0 && l.id !== hideLayerId) await ensureLayerReady(l);
      if (l.id === belowStep.fx.id) break;
    }
    signal?.throwIfAborted();
    const buffer = rasterizeBelowPrefix(
      doc, belowStep.fx.id, width, height, box, scale, offsetX, offsetY, region?.clip, deferBg ? null : bg,
    );
    layers.push({ id: belowStep.fx.id, x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer });
    usedFxPass = true;
  } else if (bg && !deferBg) {
    layers.push({
      id: 'background',
      x: 0,
      y: 0,
      opacity: 1,
      blend: 'normal',
      visible: true,
      buffer: rasterize(doc, width, height, box, scale, offsetX, offsetY, undefined, undefined, bg),
    });
  }

  for (const step of steps.slice(lastBelowIdx + 1)) {
    signal?.throwIfAborted();
    if (step.t === 'below') continue;
    await ensureLayerReady(step.layer);
    signal?.throwIfAborted();
    if (step.t === 'clip') {
      usedFxPass = true;
      const buffer = rasterizeClipFx(doc, width, height, box, scale, offsetX, offsetY, region?.clip, step.layer, step.fx);
      layers.push({ id: step.layer.id, x: 0, y: 0, opacity: step.layer.opacity, blend: step.layer.blend, visible: true, buffer });
      continue;
    }
    const hp = step.layer.type === 'raster' ? getHighPrecisionBuffer(step.layer.id) : undefined;
    const buffer = hp && step.layer.type === 'raster'
      ? await placeRaster(width, height, box, scale, offsetX, offsetY, step.layer, hp, signal)
      : rasterize(doc, width, height, box, scale, offsetX, offsetY, region?.clip, step.layer);
    layers.push({ id: step.layer.id, x: 0, y: 0, opacity: step.layer.opacity, blend: step.layer.blend, visible: true, buffer });
  }

  if (usedFxPass) {
    region?.onNotice?.('FX layers were composited via an 8-bit raster pass; other layers kept full precision.');
  }

  signal?.throwIfAborted();
  const supportsGpu = layers.every((layer) => supportsWebGlLayer(layer));
  const { preferred, powerPreference } = resolveCompositorPreference(getGpuMode(), supportsGpu);
  let compositor = await createCompositor(preferred, { powerPreference });
  try {
    const options = { width, height, precision: '32-bit-float' as const };
    let buffer: TiledBuffer;
    try {
      buffer = await compositor.composite(layers, options);
    } catch (error) {
      if (compositor.kind === 'cpu-float') throw error;
      compositor.dispose();
      compositor = await createCompositor('cpu-float');
      buffer = await compositor.composite(layers, options);
    }
    const maskData = renderAlphaMask(doc, width, height, box, scale, offsetX, offsetY, region?.mask, region?.maskBox, region?.clip);
    const bgLin = deferBg && bg ? backgroundLinearPixel(doc, bg) : null;
    const rgba = new Float32Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      if ((y & 127) === 127) {
        signal?.throwIfAborted();
        await yieldFrame();
      }
      for (let x = 0; x < width; x++) {
        const [pr, pg, pb, pa] = buffer.getPixel(x, y);
        const i = (y * width + x) * 4;
        let r = pa > 0 ? pr / pa : 0;
        let g = pa > 0 ? pg / pa : 0;
        let b = pa > 0 ? pb / pa : 0;
        let a = maskData ? pa * (maskData[i + 3] / 255) : pa;
        if (bgLin && bgLin[3] > 0) {
          const outA = a + bgLin[3] * (1 - a);
          if (outA > 0) {
            const wFg = a / outA;
            const wBg = (bgLin[3] * (1 - a)) / outA;
            r = r * wFg + bgLin[0] * wBg;
            g = g * wFg + bgLin[1] * wBg;
            b = b * wFg + bgLin[2] * wBg;
          }
          a = outA;
        }
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = b;
        rgba[i + 3] = a;
      }
    }
    return { rgba, width, height, backend: compositor.kind };
  } finally {
    compositor.dispose();
  }
}
