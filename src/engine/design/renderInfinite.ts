import { createCanvas, ctx2d } from '../../lib/media';
import type { DesignDoc, Layer } from '../types';
import { GCO } from './renderBlend';
import { mixFx } from '../fx/canvas';
import { fxPlan } from '../fx/plan';
import type { Box } from './doc';
import { layerPaintMargin, padBox } from './retainedPage';
import { drawLayerWithFadeMask } from './gradientMask';
import { drawTiled } from './infiniteTiles';
import { pagesOf } from './pages';
import type { FxLayer } from '../fx/types';

const FX_MAX_PX = 16_000_000;

function fxPadOf(fxs: readonly FxLayer[]): number {
  let pad = 0;
  for (const fx of fxs) {
    for (const op of fx.ops) {
      if (op.enabled === false) continue;
      const p = op.params ?? {};
      const r = Number(p.amount ?? p.blur ?? p.radius ?? p.size ?? 0);
      const dx = Math.abs(Number(p.x ?? p.dx ?? 0));
      const dy = Math.abs(Number(p.y ?? p.dy ?? 0));
      if (Number.isFinite(r) && r > 0) pad = Math.max(pad, Math.ceil(r * 3) + Math.ceil(Math.max(dx, dy)));
    }
  }
  return pad;
}

function clipBoxToViewport(box: Box, vp: Box | undefined): Box | null {
  if (!vp) return box;
  const x0 = Math.max(box.x, vp.x), y0 = Math.max(box.y, vp.y);
  const x1 = Math.min(box.x + box.w, vp.x + vp.w), y1 = Math.min(box.y + box.h, vp.y + vp.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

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
    drawLayer: (c: CanvasRenderingContext2D, l: Layer, own?: boolean, opts?: { skipFx?: boolean; wireframe?: boolean }) => void;
    layerBox: (l: Layer) => Box | null;
  },
  opts: { hideLayerId?: string; viewport?: Box; tiles?: boolean; skipFx?: boolean; wireframe?: boolean } = {},
): void {
  const vp = opts.viewport;
  const visibleInVp = (l: Layer): boolean => {
    if (!vp) return true;
    const b = padBox(deps.layerBox(l), layerPaintMargin(l));
    return !b || boxesOverlap(b, vp);
  };

  if (opts.skipFx || opts.wireframe) {
    const drawOpts = { skipFx: opts.skipFx, wireframe: opts.wireframe };
    for (const l of doc.layers) {
      if (!l.visible || l.opacity <= 0 || l.type === 'fx' || l.id === opts.hideLayerId) continue;
      if (!visibleInVp(l)) continue;
      if (!opts.wireframe && l.fadeMask) {
        const b = deps.layerBox(l);
        if (b) { drawLayerWithFadeMask(ctx, l, b, (c) => deps.drawLayer(c, l, false, drawOpts)); continue; }
      }
      deps.drawLayer(ctx, l, false, drawOpts);
    }
    return;
  }

  const steps = fxPlan(doc.layers, opts.hideLayerId);

  const paintOne = (target: CanvasRenderingContext2D, l: Layer) => {
    if (l.fadeMask) {
      const b = deps.layerBox(l);
      if (b) { drawLayerWithFadeMask(target, l, b, (c) => deps.drawLayer(c, l)); return; }
    }
    deps.drawLayer(target, l);
  };

  if (steps.every((s) => s.t === 'draw')) {
    // Editor stage: retained tiles (pan and pointer moves reuse them); exports and previews draw directly.
    const shown = steps.flatMap((s) => (s.t === 'draw' && visibleInVp(s.layer) ? [s.layer] : []));
    if (opts.tiles && vp && drawTiled(ctx, doc.id, shown, paintOne, (l) => padBox(deps.layerBox(l), layerPaintMargin(l)), vp, opts.hideLayerId)) return;
    for (const s of steps) {
      if (visibleInVp(s.layer)) paintOne(ctx, s.layer);
    }
    return;
  }

  // Viewport composition for documents with FX: memory is O(viewport) capped by FX_MAX_PX regardless of page count or zoom.
  const m = ctx.getTransform();
  const scale = Math.max(0.05, Math.hypot(m.a, m.b) || 1);
  const rawW = Math.max(1, ctx.canvas?.width || Math.ceil((vp?.w ?? doc.width) * scale));
  const rawH = Math.max(1, ctx.canvas?.height || Math.ceil((vp?.h ?? doc.height) * scale));
  const accRatio = rawW * rawH > FX_MAX_PX ? Math.sqrt(FX_MAX_PX / (rawW * rawH)) : 1;
  const cw = Math.max(1, Math.round(rawW * accRatio));
  const ch = Math.max(1, Math.round(rawH * accRatio));
  let acc = createCanvas(cw, ch);
  const at = (c: HTMLCanvasElement) => {
    const x = ctx2d(c);
    x.setTransform(m.a * accRatio, m.b * accRatio, m.c * accRatio, m.d * accRatio, m.e * accRatio, m.f * accRatio);
    return x;
  };
  // When a 'below' FX exists, seed acc with each page's paper background so the filter operates on real paper instead of empty alpha.
  if (steps.some((s) => s.t === 'below')) {
    const ax = at(acc);
    for (const pg of pagesOf(doc)) {
      if (!pg.background) continue;
      if (vp && !boxesOverlap({ x: pg.x, y: pg.y, w: pg.width, h: pg.height }, vp)) continue;
      ax.fillStyle = pg.background;
      ax.fillRect(pg.x, pg.y, pg.width, pg.height);
    }
  }
  for (const s of steps) {
    if (s.t === 'draw') {
      if (visibleInVp(s.layer)) paintOne(at(acc), s.layer);
    } else if (s.t === 'below') {
      acc = mixFx(acc, s.fx, { scale: scale * accRatio, clip: false });
    } else {
      const margin = Math.max(layerPaintMargin(s.layer), fxPadOf(s.fx));
      const rawBox = deps.layerBox(s.layer);
      const paddedRaw = rawBox ? padBox(rawBox, margin) : null;
      const vpPad = vp ? (padBox(vp, margin) ?? undefined) : undefined;
      if (vpPad && paddedRaw && !boxesOverlap(paddedRaw, vpPad)) continue;
      const box = paddedRaw ? clipBoxToViewport(paddedRaw, vpPad) : null;
      if (!box) continue;
      const fxScale = Math.min(scale * accRatio, Math.sqrt(FX_MAX_PX / Math.max(1, box.w * box.h)));
      const ix = Math.floor(box.x * fxScale);
      const iy = Math.floor(box.y * fxScale);
      const iw = Math.max(1, Math.ceil((box.x + box.w) * fxScale) - ix);
      const ih = Math.max(1, Math.ceil((box.y + box.h) * fxScale) - iy);
      let own = createCanvas(iw, ih);
      const ox = ctx2d(own);
      ox.setTransform(fxScale, 0, 0, fxScale, -ix, -iy);
      deps.drawLayer(ox, s.layer, true);
      const region = { x: box.x * fxScale - ix, y: box.y * fxScale - iy, w: box.w * fxScale, h: box.h * fxScale };
      for (const fx of s.fx) own = mixFx(own, fx, { scale: fxScale, clip: true, region });
      const x = ctx2d(acc);
      x.save();
      x.setTransform(m.a * accRatio, m.b * accRatio, m.c * accRatio, m.d * accRatio, m.e * accRatio, m.f * accRatio);
      x.globalAlpha = s.layer.opacity;
      x.globalCompositeOperation = GCO[s.layer.blend] ?? 'source-over';
      x.drawImage(own, ix / fxScale, iy / fxScale, iw / fxScale, ih / fxScale);
      x.restore();
    }
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(acc, 0, 0, rawW, rawH);
  ctx.restore();
}
