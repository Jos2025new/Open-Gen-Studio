import type { DesignDoc, Layer } from '../types';
import { getDoc, mutateDoc, rebasePaintLayer } from './actions';
import { shapeBox, translateLayer, unionBox, type Box } from './doc';
import { rasterPaintedBox } from './rasterBounds';
import { bufferVersion, rasterBufferIds, rasterVersion } from './raster';
import { blurRegion, strokeReach } from './shapeLook';
import { layerBox } from './render';
import { shownLayer } from './objectGroupTree';
import { setSelection } from './pixelSelection';
import { activePageOf, hasMultiplePages } from './pages';
import { resizePage } from './pageOps';
import { solidPageFills, extendSolidPageFills } from './solidPageFill';

/* Page size of a design: set it with an anchor, or trim it to what is drawn. Layers keep their pixels; they move so
   the anchored part of the page stays where it was. One undo step. */

export type Anchor = `${'top' | 'middle' | 'bottom'}-${'left' | 'center' | 'right'}`;
export const ANCHORS: Anchor[] = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
export const MAX_SIDE = 8192;

/** Where the old page lands inside the new one for an anchor. */
export function anchorOffset(from: { width: number; height: number }, to: { width: number; height: number }, anchor: Anchor): { dx: number; dy: number } {
  const [v, h] = anchor.split('-');
  const fx = h === 'left' ? 0 : h === 'center' ? 0.5 : 1;
  const fy = v === 'top' ? 0 : v === 'middle' ? 0.5 : 1;
  return { dx: Math.round((to.width - from.width) * fx), dy: Math.round((to.height - from.height) * fy) };
}

function resizeBy(sessionId: string, docId: string, width: number, height: number, dx: number, dy: number, opts: { record?: boolean } = {}): void {
  const before = getDoc(sessionId, docId);
  if (!before) return;
  const fills = solidPageFills(before);
  mutateDoc(sessionId, docId, (d: DesignDoc) => ({ ...d, width, height, updatedAt: Date.now(), layers: d.layers.map((l) => translateLayer(l, dx, dy)), ...(d.board ? { board: { ...d.board, x: d.board.x + dx, y: d.board.y + dy } } : {}) }), opts);
  // A pixel selection was drawn on the old page: it no longer matches.
  setSelection(docId, null);
  // Page-sized paint layers follow the new page, so the brush reaches all of it.
  const doc = getDoc(sessionId, docId);
  for (const l of doc?.layers ?? []) if (l.type === 'raster' && !l.sourceAssetId && !l.develop) rebasePaintLayer(sessionId, docId, l.id);
  extendSolidPageFills(sessionId, docId, fills);
}

/** Set the page size; an error message if the size is not valid. */
export function resizeCanvas(sessionId: string, docId: string, width: number, height: number, anchor: Anchor, opts: { record?: boolean } = {}): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return 'No design.';
  const w = Math.round(width), h = Math.round(height);
  if (!(w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE)) return `Width and height go from 1 to ${MAX_SIDE} px.`;
  if (hasMultiplePages(doc)) {
    const ap = activePageOf(doc);
    if (w === ap.width && h === ap.height) return null;
    const { dx, dy } = anchorOffset(ap, { width: w, height: h }, anchor);
    mutateDoc(sessionId, docId, (d) => resizePage(d, ap.id, w, h, ap.x - dx, ap.y - dy), opts);
    setSelection(docId, null);
    return null;
  }
  if (w === doc.width && h === doc.height) return null;
  const { dx, dy } = anchorOffset(doc, { width: w, height: h }, anchor);
  resizeBy(sessionId, docId, w, h, dx, dy, opts);
  return null;
}

/**
 * What a layer paints, for trimming: an empty paint layer adds nothing (not its whole page), and a shape counts its
 * stroke and blur, not only its geometry. Other uses of layerBox (handles, hit tests) are left as they are.
 */
function paintedBox(l: Layer): Box | null {
  if (l.type === 'raster' && !l.sourceAssetId && rasterPaintedBox(l) === null) return null;
  const b = layerBox(l);
  if (!b || l.type !== 'vector' || l.pixelMask) return b;
  return unionBox([b, ...shownLayer(l).shapes.map((s) => (strokeReach(s) > 0 || (s.blur ?? 0) > 0 ? blurRegion(s) : shapeBox(s)))]);
}

export type TrimMeasurement =
  | { ok: true; x: number; y: number; width: number; height: number; changed: boolean }
  | { ok: false; error: string };

/** Measure the tight integer bounding box of all visible layers without mutating the document. */
export function measureTrimBox(doc: DesignDoc): TrimMeasurement {
  const box = unionBox(doc.layers.filter((l) => l.visible).map(paintedBox).filter((b): b is Box => Boolean(b)));
  if (!box || box.w < 1 || box.h < 1) return { ok: false, error: 'Nothing is drawn to trim to.' };
  const x = Math.floor(box.x), y = Math.floor(box.y);
  const width = Math.ceil(box.x + box.w) - x, height = Math.ceil(box.y + box.h) - y;
  if (width > MAX_SIDE || height > MAX_SIDE) {
    return { ok: false, error: `The content needs ${width} × ${height} px; the page goes up to ${MAX_SIDE} px a side. Nothing changed.` };
  }
  const changed = !(x === 0 && y === 0 && width === doc.width && height === doc.height);
  return { ok: true, x, y, width, height, changed };
}

/** Snapshot token of every raster backing buffer in `doc` so cached trim bounds cannot outlive raster edits. */
export function trimRasterKey(doc: DesignDoc): string {
  const ids = rasterBufferIds(doc.layers);
  return `${rasterVersion()}:${ids.map((id) => `${id}@${bufferVersion(id)}`).join(',')}`;
}

/** The page shrinks (or grows) to the box of every visible layer; never cut: past MAX_SIDE it refuses. */
export function trimToContent(
  sessionId: string,
  docId: string,
  precomputed?: { doc: DesignDoc; rasterKey?: string; box: Extract<TrimMeasurement, { ok: true }> },
): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return 'No design.';
  if (hasMultiplePages(doc)) return 'Use Fit page to content on multi-page documents.';
  const m = precomputed && precomputed.doc === doc && precomputed.rasterKey === trimRasterKey(doc)
    ? precomputed.box
    : measureTrimBox(doc);
  if (!m.ok) return m.error;
  if (!m.changed) return null;
  resizeBy(sessionId, docId, m.width, m.height, -m.x, -m.y);
  return null;
}

/** Interactive document crop: trims the page to `rect` (doc coords) in a single Undo step. */
export function cropCanvas(
  sessionId: string,
  docId: string,
  rect: { x: number; y: number; width: number; height: number },
  opts: { record?: boolean } = {},
): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return 'No design.';
  if (hasMultiplePages(doc)) return 'Crop canvas is only available on single-page documents; resize or edit individual pages instead.';
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || rect.x >= doc.width || rect.y >= doc.height || rect.x + rect.width <= 0 || rect.y + rect.height <= 0) return 'Crop does not intersect the canvas.';
  const x = Math.max(0, Math.min(doc.width - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(doc.height - 1, Math.round(rect.y)));
  const right = Math.min(doc.width, Math.round(rect.x + rect.width));
  const bottom = Math.min(doc.height, Math.round(rect.y + rect.height));
  const w = Math.max(1, Math.min(MAX_SIDE, right - x));
  const h = Math.max(1, Math.min(MAX_SIDE, bottom - y));
  if (x === 0 && y === 0 && w === doc.width && h === doc.height) return null;
  resizeBy(sessionId, docId, w, h, -x, -y, opts);
  return null;
}
