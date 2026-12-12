import type { Layer, VectorLayer } from '../../engine/types';
import { drawLayer } from '../../engine/design/render';

/*
 * A layer thumbnail of a large vector layer is painted in slices of ~6 ms between frames, onto a scratch canvas that
 * replaces the shown one when complete: a 64 px preview of 10k objects took up to a second of one frame at release.
 * Only plain layers (no object groups, pixel mask or brush strokes) are sliced: their shapes paint one after another,
 * so drawing them in runs gives the same pixels. Anything else, or a small layer, is drawn at once.
 */
const SLICE_MS = 6, MIN_SHAPES = 400, RUN = 64;

export type ThumbPaint = { cancel: () => void };

function sliceable(l: Layer): l is VectorLayer {
  return l.type === 'vector' && l.shapes.length >= MIN_SHAPES && !l.pixelMask && !l.strokes?.length && !l.objectGroups?.length;
}

/** Paint `layer` (shown, full opacity, Normal) into `canvas` fitted to a docW×docH page; the newest call wins. */
export function paintThumb(canvas: HTMLCanvasElement, layer: Layer, docW: number, docH: number): ThumbPaint {
  const W = canvas.width, H = canvas.height, k = Math.min(W / docW, H / docH);
  const fit = (ctx: CanvasRenderingContext2D) => { ctx.setTransform(k, 0, 0, k, (W - docW * k) / 2, (H - docH * k) / 2); };
  const shown = { ...layer, visible: true, opacity: 1, blend: 'normal' } as Layer;
  if (!sliceable(shown)) {
    const ctx = canvas.getContext('2d');
    if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); fit(ctx); drawLayer(ctx, shown); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    return { cancel: () => {} };
  }
  const scratch = document.createElement('canvas');
  scratch.width = W; scratch.height = H;
  const sctx = scratch.getContext('2d')!;
  fit(sctx);
  let i = 0, timer: ReturnType<typeof setTimeout> | null = null;
  const step = () => {
    timer = null;
    const t0 = performance.now(), shapes = shown.shapes;
    // Runs of 64 shapes until the budget is spent: one drawLayer per run keeps its per-call cost negligible.
    while (i < shapes.length && performance.now() - t0 < SLICE_MS) {
      drawLayer(sctx, { ...shown, shapes: shapes.slice(i, i + RUN) });
      i += RUN;
    }
    if (i < shapes.length) { timer = setTimeout(step, 0); return; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.drawImage(scratch, 0, 0);
  };
  timer = setTimeout(step, 0);
  return { cancel: () => { if (timer) clearTimeout(timer); timer = null; } };
}
