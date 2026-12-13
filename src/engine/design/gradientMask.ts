import { createCanvas, ctx2d } from '../../lib/media';
import type { DesignDoc, FadeMask, Layer } from '../types';
import { touch, type Box } from './doc';
import { GCO } from './renderBlend';
import { layerPaintMargin, padBox } from './retainedPage';

export const FADE_MASK_PRESETS = {
  bottom: { x0: 0.5, y0: 0, x1: 0.5, y1: 1, fromOpacity: 1, toOpacity: 0 },
  top: { x0: 0.5, y0: 1, x1: 0.5, y1: 0, fromOpacity: 1, toOpacity: 0 },
  right: { x0: 0, y0: 0.5, x1: 1, y1: 0.5, fromOpacity: 1, toOpacity: 0 },
  left: { x0: 1, y0: 0.5, x1: 0, y1: 0.5, fromOpacity: 1, toOpacity: 0 },
} as const satisfies Record<string, FadeMask>;

export function setLayerFadeMask(doc: DesignDoc, layerId: string, fadeMask: FadeMask): DesignDoc {
  const layers = doc.layers.map((l) => (l.id === layerId ? { ...l, fadeMask } : l));
  return touch({ ...doc, layers });
}

export function clearLayerFadeMask(doc: DesignDoc, layerId: string): DesignDoc {
  const layers = doc.layers.map((l) => (l.id === layerId ? { ...l, fadeMask: undefined } : l));
  return touch({ ...doc, layers });
}

/**
 * Draw a layer through its linear opacity fadeMask using an offscreen canvas + destination-in gradient.
 * Expects `ctx` to have the world-to-canvas transform already applied.
 */
export function drawLayerWithFadeMask(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  rawBox: Box,
  draw: (c: CanvasRenderingContext2D) => void,
): void {
  const mask = layer.fadeMask;
  const box = padBox(rawBox, layerPaintMargin(layer)) ?? rawBox;
  if (!mask || box.w <= 0 || box.h <= 0) { draw(ctx); return; }
  const m = ctx.getTransform();
  const scale = Math.max(0.1, Math.min(4, Math.hypot(m.a, m.b) || 1));
  const w = Math.max(1, Math.ceil(box.w * scale));
  const h = Math.max(1, Math.ceil(box.h * scale));
  const off = createCanvas(w, h);
  const octx = ctx2d(off);
  octx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  draw(octx);
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.globalCompositeOperation = 'destination-in';
  const grad = octx.createLinearGradient(mask.x0 * w, mask.y0 * h, mask.x1 * w, mask.y1 * h);
  grad.addColorStop(0, `rgba(0,0,0,${Math.max(0, Math.min(1, mask.fromOpacity))})`);
  grad.addColorStop(1, `rgba(0,0,0,${Math.max(0, Math.min(1, mask.toOpacity))})`);
  octx.fillStyle = grad;
  octx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = GCO[layer.blend] ?? 'source-over';
  ctx.drawImage(off, box.x, box.y, box.w, box.h);
  ctx.restore();
}
