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
function paintSliced(canvas: HTMLCanvasElement, layers: Layer[], docW: number, docH: number, background: string | null | undefined, stretch: boolean, done?: () => void): SlicedPaint {
  const W = canvas.width, H = canvas.height, k = Math.min(W / docW, H / docH);
  const scratch = document.createElement('canvas');
  scratch.width = W; scratch.height = H;
  const sctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!sctx) return { cancel: () => {} };
  // A CPU canvas rasterizes each slice as it is drawn; a GPU one defers all of it to the final copy (measured:
  // 156 ms in one task for 10k shapes), which would undo the slicing.
  // A thumbnail fits the page inside its box; the Navigator's cache is the page stretched to its own size.
  if (stretch) sctx.setTransform(W / docW, 0, 0, H / docH, 0, 0);
  else sctx.setTransform(k, 0, 0, k, (W - docW * k) / 2, (H - docH * k) / 2);
  sctx.beginPath(); sctx.rect(0, 0, docW, docH); sctx.clip();
  if (background) { sctx.fillStyle = background; sctx.fillRect(0, 0, docW, docH); }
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

/** The whole document, as drawDoc draws it; FX documents draw at once. */
export function paintDocPreview(canvas: HTMLCanvasElement, doc: DesignDoc, done: () => void): SlicedPaint {
  const steps = fxPlan(doc.layers);
  // FX documents and small scenes draw at once with drawDoc, as they always did.
  if (!steps.every((s) => s.t === 'draw') || !steps.some((s) => sliceable(s.layer as Layer))) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return { cancel: () => {} };
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save(); ctx.scale(canvas.width / doc.width, canvas.height / doc.height); drawDoc(ctx, doc, {}); ctx.restore();
    done();
    return { cancel: () => {} };
  }
  return paintSliced(canvas, steps.map((s) => s.layer as Layer), doc.width, doc.height, doc.background, true, done);
}
