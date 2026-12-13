import { createCanvas, ctx2d } from '../../lib/media';
import type { DesignDoc, Layer } from '../types';
import { GCO } from './renderBlend';
import { mixFx } from '../fx/canvas';
import { fxPlan } from '../fx/plan';
import type { Box } from './doc';
import { layerPaintMargin, padBox } from './retainedPage';
import { drawLayerWithFadeMask } from './gradientMask';

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Viewport-based infinite canvas renderer (Spike B winner):
 * Draws layers without clipping to page 1, culling layers outside `viewport` when given.
 * When FX layers exist, composes only the visible viewport into a viewport-sized buffer at exact view scale.
 */
export function drawDocInfinite(
  ctx: CanvasRenderingContext2D,
  doc: DesignDoc,
  deps: {
    drawLayer: (c: CanvasRenderingContext2D, l: Layer, own?: boolean) => void;
    layerBox: (l: Layer) => Box | null;
  },
  opts: { hideLayerId?: string; viewport?: Box } = {},
): void {
  const steps = fxPlan(doc.layers, opts.hideLayerId);
  const vp = opts.viewport;
  const visibleInVp = (l: Layer): boolean => {
    if (!vp) return true;
    const b = padBox(deps.layerBox(l), layerPaintMargin(l));
    return !b || boxesOverlap(b, vp);
  };

  const paintOne = (target: CanvasRenderingContext2D, l: Layer) => {
    if (l.fadeMask) {
      const b = deps.layerBox(l);
      if (b) { drawLayerWithFadeMask(target, l, b, (c) => deps.drawLayer(c, l)); return; }
    }
    deps.drawLayer(target, l);
  };

  if (steps.every((s) => s.t === 'draw')) {
    for (const s of steps) {
      if (visibleInVp(s.layer)) paintOne(ctx, s.layer);
    }
    return;
  }

  // Viewport composition for documents with FX: memory is O(viewport) regardless of page count or zoom.
  const m = ctx.getTransform();
  const scale = Math.max(0.05, Math.hypot(m.a, m.b) || 1);
  const cw = Math.max(1, ctx.canvas?.width || Math.ceil((vp?.w ?? doc.width) * scale));
  const ch = Math.max(1, ctx.canvas?.height || Math.ceil((vp?.h ?? doc.height) * scale));
  let acc = createCanvas(cw, ch);
  const at = (c: HTMLCanvasElement) => {
    const x = ctx2d(c);
    x.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    return x;
  };
  for (const s of steps) {
    if (s.t === 'draw') {
      if (visibleInVp(s.layer)) deps.drawLayer(at(acc), s.layer);
    } else if (s.t === 'below') {
      acc = mixFx(acc, s.fx, { scale, clip: false });
    } else {
      if (!visibleInVp(s.layer)) continue;
      const box = deps.layerBox(s.layer);
      if (!box) continue;
      const ix = Math.floor(box.x * scale);
      const iy = Math.floor(box.y * scale);
      const iw = Math.max(1, Math.ceil((box.x + box.w) * scale) - ix);
      const ih = Math.max(1, Math.ceil((box.y + box.h) * scale) - iy);
      let own = createCanvas(iw, ih);
      const ox = ctx2d(own);
      ox.setTransform(scale, 0, 0, scale, -ix, -iy);
      deps.drawLayer(ox, s.layer, true);
      const region = { x: box.x * scale - ix, y: box.y * scale - iy, w: box.w * scale, h: box.h * scale };
      for (const fx of s.fx) own = mixFx(own, fx, { scale, clip: true, region });
      const x = ctx2d(acc);
      x.save();
      x.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
      x.globalAlpha = s.layer.opacity;
      x.globalCompositeOperation = GCO[s.layer.blend] ?? 'source-over';
      x.drawImage(own, ix / scale, iy / scale, iw / scale, ih / scale);
      x.restore();
    }
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(acc, 0, 0);
  ctx.restore();
}
