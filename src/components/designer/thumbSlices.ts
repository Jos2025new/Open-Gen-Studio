import type { DesignDoc, Layer, VectorLayer } from '../../engine/types';
import { drawDoc, drawLayer } from '../../engine/design/render';
import { fxPlan } from '../../engine/fx/plan';

/*
 * Previews of large vector layers (layer thumbnails, the Navigator) are painted in slices of ~6 ms between frames,
 * onto a scratch canvas copied to the shown one when complete: a 64-220 px preview of 10k objects took up to a
 * second of one frame at release. Only plain layers (no object groups, pixel mask or brush strokes, full opacity,
 * Normal) are sliced: their shapes paint one after another, so drawing them in runs gives the same pixels. Other
 * layers draw whole in one slice; a document with FX layers draws at once (drawDoc).
 */
const SLICE_MS = 6, MIN_SHAPES = 400, RUN = 64;

export type SlicedPaint = { cancel: () => void };

function sliceable(l: Layer): l is VectorLayer {
  return l.type === 'vector' && l.visible && l.opacity === 1 && l.blend === 'normal' && l.shapes.length >= MIN_SHAPES
    && !l.pixelMask && !l.strokes?.length && !l.objectGroups?.length;
}

/** Paint `layers` over `background` into `canvas`, fitted to a docW×docH page, then call `done`; the newest call wins. */
function paintSliced(canvas: HTMLCanvasElement, layers: Layer[], docW: number, docH: number, background: string | null | undefined, stretch: boolean, done?: () => void, ox = 0, oy = 0): SlicedPaint {
  const W = canvas.width, H = canvas.height, k = Math.min(W / docW, H / docH);
  const scratch = document.createElement('canvas');
  scratch.width = W; scratch.height = H;
  const sctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!sctx) return { cancel: () => {} };
  // A CPU canvas rasterizes each slice as it is drawn; a GPU one defers all of it to the final copy (measured:
  // 156 ms in one task for 10k shapes), which would undo the slicing.
  // A thumbnail fits the page inside its box; the Navigator's cache is the page stretched to its own size.
  // (ox, oy) is the frame's world origin: the Navigator of a document with pages shows all of them.
  if (stretch) sctx.setTransform(W / docW, 0, 0, H / docH, (-ox * W) / docW, (-oy * H) / docH);
  else sctx.setTransform(k, 0, 0, k, (W - docW * k) / 2 - ox * k, (H - docH * k) / 2 - oy * k);
  sctx.beginPath(); sctx.rect(ox, oy, docW, docH); sctx.clip();
  if (background) { sctx.fillStyle = background; sctx.fillRect(ox, oy, docW, docH); }
  let li = 0, si = 0, timer: ReturnType<typeof setTimeout> | null = null;
  const step = () => {
    timer = null;
    const t0 = performance.now();
    while (li < layers.length && performance.now() - t0 < SLICE_MS) {
      const l = layers[li];
      if (!sliceable(l)) { drawLayer(sctx, l); li++; continue; }
      // Runs of 64 shapes until the budget is spent: one drawLayer per run keeps its per-call cost negligible.
      drawLayer(sctx, { ...l, shapes: l.shapes.slice(si, si + RUN) });
      si += RUN;
      if (si >= l.shapes.length) { li++; si = 0; }
    }
    if (li < layers.length) { timer = setTimeout(step, 0); return; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.drawImage(scratch, 0, 0);
    done?.();
  };
  timer = setTimeout(step, 0);
  return { cancel: () => { if (timer) clearTimeout(timer); timer = null; } };
}

/** A layer thumbnail: the layer shown, at full opacity and Normal. */
export function paintThumb(canvas: HTMLCanvasElement, layer: Layer, docW: number, docH: number): SlicedPaint {
  const shown = { ...layer, visible: true, opacity: 1, blend: 'normal' } as Layer;
  // A small layer draws at once, as it always did.
  if (!sliceable(shown)) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { cancel: () => {} };
    const W = canvas.width, H = canvas.height, k = Math.min(W / docW, H / docH);
    ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.translate((W - docW * k) / 2, (H - docH * k) / 2); ctx.scale(k, k); drawLayer(ctx, shown); ctx.restore();
    return { cancel: () => {} };
  }
  return paintSliced(canvas, [{ ...layer, visible: true, opacity: 1, blend: 'normal' } as Layer], docW, docH, null, false);
}

/**
 * The whole document, as drawDoc draws it; FX documents draw at once. With a `frame` other than page 1 at (0,0)
 * (a document with pages, or a moved page 1) the frame is painted, layers only and unclipped (the Navigator draws
 * the page papers under it); without one, page 1 with its background, as it always was.
 */
export function paintDocPreview(canvas: HTMLCanvasElement, doc: DesignDoc, done: () => void, frame?: { x: number; y: number; w: number; h: number }): SlicedPaint {
  const f = frame ?? { x: 0, y: 0, w: doc.width, h: doc.height };
  const legacy = f.x === 0 && f.y === 0 && f.w === doc.width && f.h === doc.height;
  const steps = fxPlan(doc.layers);
  // FX documents and small scenes draw at once with drawDoc, as they always did.
  if (!steps.every((s) => s.t === 'draw') || !steps.some((s) => sliceable(s.layer as Layer))) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { cancel: () => {} };
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save(); ctx.scale(canvas.width / f.w, canvas.height / f.h); ctx.translate(-f.x, -f.y);
    drawDoc(ctx, doc, legacy ? {} : { unclipped: true, viewport: f }); ctx.restore();
    done();
    return { cancel: () => {} };
  }
  return paintSliced(canvas, steps.map((s) => s.layer as Layer), f.w, f.h, legacy ? doc.background : null, true, done, f.x, f.y);
}
