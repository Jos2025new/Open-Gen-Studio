import { splitVectorSelection } from './vectorSelection';
import { useSyncExternalStore } from 'react';
import type { DesignDoc, RasterLayer } from '../types';
import { createCanvas, ctx2d } from '../../lib/media';
import { setDoc, toast } from '../../store/store';
import { activeLayer, insertLayer, newRasterLayer } from './doc';
import { isProtectedImage } from './rules';
import { getBuffer, setBuffer, getRasterSurface } from './raster';
import { drawDoc, drawLayer } from './render';
import { floodMask } from './fill';
import { invert } from './matrix';
import { record } from './history';
import { pixelsNotReady } from './rasterMissing';
import { activePageOf, pageAtPoint, pagesBounds } from './pages';

/*
 * Pixel selection of a design (rectangle or lasso): a polygon in page coordinates, optionally inverted. It lives in
 * memory per document (not saved, like the layer pick) and clips what the pixel operations touch.
 */

export interface PixelSelection {
  /** Polygon in page coordinates (a rectangle is four points). Empty for a mask selection. */
  points: Array<[number, number]>;
  /** Everything on the page except the polygon. */
  inverted?: boolean;
  /**
   * A pixel mask instead of a polygon (the magic wand, or selections added to / subtracted from): page-sized, alpha =
   * selected. `box` is its bounds and `edge` its outline, both computed once.
   */
  mask?: HTMLCanvasElement;
  box?: { x: number; y: number; w: number; h: number } | null;
  edge?: HTMLCanvasElement;
  /** World position of the mask's (and the edge's) pixel (0, 0); absent = (0, 0), page 1 of a legacy document. */
  at?: { x: number; y: number };
}

type Frame = { x: number; y: number; w: number; h: number };
/**
 * The frame selection masks are drawn in: every page, in whole pixels. A legacy document (page 1 at (0,0)) gets
 * 0,0,W×H, as before; pages elsewhere (a moved page 1, pages 2+) are inside it, so a selection there has pixels.
 */
export function selectionFrame(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>): Frame {
  const b = pagesBounds(doc), x = Math.floor(b.x), y = Math.floor(b.y);
  return { x, y, w: Math.max(1, Math.ceil(b.x + b.w) - x), h: Math.max(1, Math.ceil(b.y + b.h) - y) };
}
/** World position of selectionMask(doc, sel)'s pixel (0, 0). */
export function maskAt(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, sel: PixelSelection): { x: number; y: number } {
  if (sel.mask) return sel.at ?? { x: 0, y: 0 };
  const f = selectionFrame(doc);
  return { x: f.x, y: f.y };
}

export type SelectCombine = 'replace' | 'add' | 'subtract' | 'intersect';

const byDoc = new Map<string, PixelSelection>();
const listeners = new Set<() => void>();
let version = 0;
const notify = () => {
  version += 1;
  listeners.forEach((l) => l());
};

export function getSelection(docId: string): PixelSelection | null {
  return byDoc.get(docId) ?? null;
}

export function setSelection(docId: string, sel: PixelSelection | null): void {
  if (sel && !sel.mask && sel.points.length < 3) sel = null;
  if (sel) byDoc.set(docId, sel);
  else if (!byDoc.delete(docId)) return;
  notify();
}

/** Re-render when any selection changes. */
export function useSelectionVersion(): number {
  return useSyncExternalStore((fn) => (listeners.add(fn), () => listeners.delete(fn)), () => version);
}

/** Select the whole active page (page 1 of a legacy document). */
export function selectAll(doc: DesignDoc): void {
  const p = activePageOf(doc);
  setSelection(doc.id, { points: [[p.x, p.y], [p.x + p.width, p.y], [p.x + p.width, p.y + p.height], [p.x, p.y + p.height]] });
}

export function invertSelection(doc: DesignDoc): void {
  const sel = getSelection(doc.id);
  if (!sel) return selectAll(doc);
  if (sel.mask) {
    const out = createCanvas(sel.mask.width, sel.mask.height);
    const c = ctx2d(out);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, out.width, out.height);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(sel.mask, 0, 0);
    return setSelection(doc.id, maskSelection(out, sel.at));
  }
  setSelection(doc.id, { ...sel, inverted: !sel.inverted });
}

/**
 * Grow (px > 0) or shrink (px < 0) the selection by that many pixels, as Photoshop's Select > Modify. A square
 * neighbourhood, done with the mask drawn shifted (2·px + 1 draws per axis, on the GPU); shrinking grows the outside.
 */
export function growSelection(doc: DesignDoc, px: number): void {
  const sel = getSelection(doc.id);
  if (!sel || !Math.round(Math.abs(px))) return;
  setSelection(doc.id, maskSelection(growMask(selectionMask(doc, sel), px), maskAt(doc, sel)));
}

/** A mask `px` wider on every side (narrower when negative). */
function growMask(mask: HTMLCanvasElement, px: number): HTMLCanvasElement {
  const r = Math.round(Math.abs(px));
  if (!r) return mask;
  const flip = (src: HTMLCanvasElement) => {
    const out = createCanvas(src.width, src.height), c = ctx2d(out);
    c.fillStyle = '#fff';
    c.fillRect(0, 0, out.width, out.height);
    c.globalCompositeOperation = 'destination-out';
    c.drawImage(src, 0, 0);
    return out;
  };
  const spread = (src: HTMLCanvasElement, dx: number, dy: number) => {
    const out = createCanvas(src.width, src.height), c = ctx2d(out);
    for (let k = -r; k <= r; k++) c.drawImage(src, k * dx, k * dy);
    return out;
  };
  const grown = (m: HTMLCanvasElement) => spread(spread(m, 1, 0), 0, 1);
  return px > 0 ? grown(mask) : flip(grown(flip(mask)));
}

const masks = new WeakMap<PixelSelection, { key: string; canvas: HTMLCanvasElement }>();
/**
 * The selection as a mask (alpha = selected), whatever its kind; its pixel (0, 0) is at maskAt(doc, sel). A polygon
 * is drawn in selectionFrame (every page). Cached per selection and frame.
 */
export function selectionMask(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, sel: PixelSelection): HTMLCanvasElement {
  if (sel.mask) return sel.mask;
  const f = selectionFrame(doc), key = `${f.x},${f.y},${f.w},${f.h}`;
  const hit = masks.get(sel);
  if (hit?.key === key) return hit.canvas;
  const out = createCanvas(f.w, f.h);
  const c = ctx2d(out);
  if (f.x || f.y) c.translate(-f.x, -f.y);
  selectionPath(c, doc, sel);
  c.fillStyle = '#fff';
  c.fill('evenodd');
  masks.set(sel, { key, canvas: out });
  return out;
}

/** The current selection in a raster layer's own pixels (for painting), or null when nothing is selected. */
export function selectionClipFor(doc: DesignDoc, layer: RasterLayer): HTMLCanvasElement | null {
  const sel = getSelection(doc.id);
  if (!sel) return null;
  const out = createCanvas(layer.pxWidth, layer.pxHeight);
  const c = ctx2d(out);
  c.setTransform(layer.pxWidth / layer.width, 0, 0, layer.pxHeight / layer.height, (-layer.x * layer.pxWidth) / layer.width, (-layer.y * layer.pxHeight) / layer.height);
  if (layer.transform) c.transform(...invert(layer.transform));
  const at = maskAt(doc, sel);
  c.drawImage(selectionMask(doc, sel), at.x, at.y);
  return out;
}

/** A mask selection with its bounds and outline (pixels selected next to unselected ones, drawn as dashes). */
export function maskSelection(mask: HTMLCanvasElement, at?: { x: number; y: number }): PixelSelection | null {
  const w = mask.width, h = mask.height;
  const a = ctx2d(mask).getImageData(0, 0, w, h).data;
  const on = (i: number) => a[i * 4 + 3] > 127;
  const edge = createCanvas(w, h);
  const ec = ctx2d(edge);
  const img = ec.createImageData(w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!on(i)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !on(i - 1) || !on(i + 1) || !on(i - w) || !on(i + w)) {
      const v = ((x + y) >> 2) & 1 ? 255 : 0;
      const p = i * 4;
      img.data[p] = v; img.data[p + 1] = v; img.data[p + 2] = v; img.data[p + 3] = 255;
    }
  }
  if (x1 < 0) return null;
  ec.putImageData(img, 0, 0);
  const ox = at?.x ?? 0, oy = at?.y ?? 0;
  return { points: [], mask, box: { x: x0 + ox, y: y0 + oy, w: x1 - x0 + 1, h: y1 - y0 + 1 }, edge, ...(ox || oy ? { at: { x: ox, y: oy } } : {}) };
}

/** `next` combined with the current selection: replaced, added to it, cut out of it, or kept only where both overlap. */
export function combineSelection(doc: DesignDoc, next: PixelSelection | null, mode: SelectCombine): void {
  const cur = getSelection(doc.id);
  if (mode === 'replace' || !cur) return setSelection(doc.id, mode === 'subtract' ? cur : next);
  if (!next) return mode === 'intersect' ? setSelection(doc.id, null) : undefined;
  // Both drawn in the frame of every page, each at its own position.
  const f = selectionFrame(doc), out = createCanvas(f.w, f.h), a = maskAt(doc, cur), b = maskAt(doc, next);
  const c = ctx2d(out);
  c.drawImage(selectionMask(doc, cur), a.x - f.x, a.y - f.y);
  c.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'intersect' ? 'destination-in' : 'destination-out';
  c.drawImage(selectionMask(doc, next), b.x - f.x, b.y - f.y);
  setSelection(doc.id, maskSelection(out, { x: f.x, y: f.y }));
}

export interface WandOptions { threshold?: number; expand?: number; smooth?: number; sample?: 'layer' | 'all' }
/**
 * Magic wand: the area of similar color around (x, y), like the bucket's tolerance, grown or shrunk by `expand` and smoothed, sampled
 * from the active layer alone or from everything visible. Returns the selection, or why not.
 */
export function wandSelection(doc: DesignDoc, x: number, y: number, o: WandOptions): PixelSelection | null | string {
  // The page under the click: a legacy document's page 1 at (0,0) samples exactly as before.
  const page = pageAtPoint(doc, x, y);
  if (!page) return null;
  const px = Math.round(page.x), py = Math.round(page.y), w = Math.round(page.width), h = Math.round(page.height), moved = px !== 0 || py !== 0;
  x = Math.floor(x) - px; y = Math.floor(y) - py;
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const only = o.sample === 'layer' ? activeLayer(doc) : null;
  if (o.sample === 'layer' && !only) return 'Select a layer first, or sample all layers.';
  const layers = only ? [only] : doc.layers;
  const missing = layers.filter((l) => l.visible && l.type === 'raster' && !getRasterSurface(l.id));
  if (missing.length) return pixelsNotReady(missing.map((l) => l.id));
  const sample = createCanvas(w, h);
  const sc = ctx2d(sample);
  if (moved) sc.translate(-px, -py);
  if (only) drawLayer(sc, { ...only, visible: true });
  else drawDoc(sc, doc, moved ? { origin: 'selection', unclipped: true, viewport: { x: px, y: py, w, h } } : { origin: 'selection' });
  const region = floodMask(sc.getImageData(0, 0, w, h).data, w, h, x, y, Math.max(0, Math.min(255, o.threshold ?? 24)), 0);
  const picked = createCanvas(w, h);
  const pc = ctx2d(picked);
  const img = pc.createImageData(w, h);
  for (let i = 0; i < region.length; i++) if (region[i]) { const p = i * 4; img.data[p] = img.data[p + 1] = img.data[p + 2] = img.data[p + 3] = 255; }
  pc.putImageData(img, 0, 0);
  const mask = growMask(picked, Math.max(-50, Math.min(50, o.expand ?? 0)));
  const mc = ctx2d(mask);
  const smooth = Math.max(0, Math.min(4, o.smooth ?? 0));
  if (smooth > 0) {
    const hard = createCanvas(w, h);
    ctx2d(hard).drawImage(mask, 0, 0);
    mc.clearRect(0, 0, w, h);
    mc.filter = `blur(${smooth}px)`;
    mc.drawImage(hard, 0, 0);
    mc.filter = 'none';
  }
  return maskSelection(mask, moved ? { x: px, y: py } : undefined);
}

/** Rectangle from two corners, as a polygon. */
export function rectPoints(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

/** The selected area as a path in page coordinates on `ctx` (call fill/clip with 'evenodd'). */
export function selectionPath(ctx: CanvasRenderingContext2D, doc: Pick<DesignDoc, 'width' | 'height'>, sel: PixelSelection): void {
  ctx.beginPath();
  if (sel.inverted) ctx.rect(-1e5, -1e5, 2e5 + doc.width, 2e5 + doc.height);
  sel.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/** Bounding box of the selected area, clamped to the pages (all of them when inverted; page 1 of a legacy doc). */
export function selectionBox(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, sel: PixelSelection): { x: number; y: number; w: number; h: number } | null {
  if (sel.mask) return sel.box ?? null;
  const f = selectionFrame(doc);
  if (sel.inverted) return f;
  const xs = sel.points.map((p) => p[0]), ys = sel.points.map((p) => p[1]);
  const x = Math.max(f.x, Math.floor(Math.min(...xs))), y = Math.max(f.y, Math.floor(Math.min(...ys)));
  const x1 = Math.min(f.x + f.w, Math.ceil(Math.max(...xs))), y1 = Math.min(f.y + f.h, Math.ceil(Math.max(...ys)));
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

/** The active layer if pixel operations can change it; otherwise why not. */
export function editableRaster(doc: DesignDoc): RasterLayer | string {
  const l = activeLayer(doc);
  if (!l || l.type !== 'raster') return 'Select a raster layer.';
  if (l.locked) return `"${l.name}" is locked.`;
  if (!l.visible) return `"${l.name}" is hidden.`;
  if (isProtectedImage(l)) return `"${l.name}" is a placed image. Turn on "Allow painting" in Properties to change its pixels.`;
  if (!getRasterSurface(l.id)) return pixelsNotReady([l.id]);
  return l;
}

/** The layer's pixels drawn on a canvas the size of the selection's mask (at maskAt), clipped to the selection. */
function selectedPixels(doc: DesignDoc, layer: RasterLayer, sel: PixelSelection): HTMLCanvasElement {
  const mask = selectionMask(doc, sel), at = maskAt(doc, sel);
  const out = createCanvas(mask.width, mask.height);
  const ctx = ctx2d(out);
  if (at.x || at.y) ctx.translate(-at.x, -at.y);
  if (layer.transform) ctx.transform(...layer.transform);
  ctx.drawImage(getBuffer(layer.id)!, layer.x, layer.y, layer.width, layer.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  return out;
}

/**
 * Erase the selected pixels of the active raster layer. The layer is flattened (its editable strokes become pixels),
 * as rotating it does. One undo step. Returns an error message, or null.
 */
export function clearSelected(sessionId: string, doc: DesignDoc): string | null {
  const sel = getSelection(doc.id);
  if (!sel) return 'Nothing is selected.';
  const layer = editableRaster(doc);
  if (typeof layer === 'string') return layer;
  const buf = getBuffer(layer.id)!;
  const out = createCanvas(buf.width, buf.height);
  const ctx = ctx2d(out);
  ctx.drawImage(buf, 0, 0);
  // Page coordinates → this layer's pixels.
  ctx.setTransform(buf.width / layer.width, 0, 0, buf.height / layer.height, (-layer.x * buf.width) / layer.width, (-layer.y * buf.height) / layer.height);
  // A rotated image: page coordinates go back through its transform first.
  if (layer.transform) ctx.transform(...invert(layer.transform));
  ctx.globalCompositeOperation = 'destination-out';
  const at = maskAt(doc, sel);
  ctx.drawImage(selectionMask(doc, sel), at.x, at.y);
  record(doc);
  setBuffer(layer.id, out);
  setDoc(sessionId, doc.id, (d) => ({ ...d, updatedAt: Date.now(), layers: d.layers.map((l) => (l.id === layer.id && l.type === 'raster' ? { ...l, paintBaseId: undefined, paintStrokes: undefined, rev: l.rev + 1 } : l)) }));
  // Its strokes could be moved one by one; now they are pixels. Say so, and how to get them back.
  if (layer.paintStrokes?.length) toast(`Pixels erased. The strokes of "${layer.name}" are now part of the image and can no longer be moved one by one. Ctrl+Z undoes it.`, 'info', 6500);
  return null;
}

/** A new raster layer above the active one, from a canvas whose pixel (0, 0) is at world `at` (1 px = 1 unit). */
function addPixelLayer(sessionId: string, doc: DesignDoc, name: string, canvas: HTMLCanvasElement, at: { x: number; y: number }, opacity = 1): void {
  const layer = { ...newRasterLayer(name, { x: at.x, y: at.y, width: canvas.width, height: canvas.height }, { width: canvas.width, height: canvas.height }), opacity };
  record(doc);
  setBuffer(layer.id, canvas);
  setDoc(sessionId, doc.id, (d) => insertLayer(d, layer, 'above'));
}

/** Copy the selected region above the active layer (Ctrl+J); vectors retain their geometry. */
export function selectionToLayer(sessionId: string, doc: DesignDoc): string | null {
  const sel = getSelection(doc.id);
  if (!sel) return 'Nothing is selected.';
  const l = activeLayer(doc);
  if (l?.type === 'vector') {
    const split = splitVectorSelection(doc, l, false);
    if (!split) return pixelsNotReady([l.pixelMask?.id]);
    record(doc);
    setDoc(sessionId, doc.id, d => insertLayer(d, split.lifted, 'above'));
    return null;
  }
  if (!l || l.type !== 'raster') return 'Select a raster layer.';
  if (!getRasterSurface(l.id)) return pixelsNotReady([l.id]);
  addPixelLayer(sessionId, doc, `${l.name} · selection`, selectedPixels(doc, l, sel), maskAt(doc, sel));
  return null;
}

/** Fill the selection with a color, on a new layer (like the bucket: the artwork below is untouched). */
export function fillSelection(sessionId: string, doc: DesignDoc, color: string, opacity: number): string | null {
  const sel = getSelection(doc.id);
  if (!sel) return 'Nothing is selected.';
  const mask = selectionMask(doc, sel), out = createCanvas(mask.width, mask.height);
  const ctx = ctx2d(out);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  addPixelLayer(sessionId, doc, 'Fill', out, maskAt(doc, sel), opacity);
  return null;
}

/** The selected pixels of the active raster layer, cropped to the selection box (for the clipboard). */
export function selectedCrop(doc: DesignDoc): HTMLCanvasElement | string {
  const sel = getSelection(doc.id);
  if (!sel) return 'Nothing is selected.';
  const l = activeLayer(doc);
  if (!l || l.type !== 'raster') return 'Select a raster layer.';
  if (!getRasterSurface(l.id)) return pixelsNotReady([l.id]);
  const box = selectionBox(doc, sel);
  if (!box) return 'The selection is outside the page.';
  const page = selectedPixels(doc, l, sel), at = maskAt(doc, sel);
  const out = createCanvas(box.w, box.h);
  ctx2d(out).drawImage(page, box.x - at.x, box.y - at.y, box.w, box.h, 0, 0, box.w, box.h);
  return out;
}
