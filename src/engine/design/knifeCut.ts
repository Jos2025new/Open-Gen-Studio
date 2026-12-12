import type { DesignDoc, VectorShape } from '../types';
import { uid } from '../../lib/id';
import { toast, useStore } from '../../store/store';
import { cloneLayer, updateLayer } from './doc';
import { addDoc, getDoc, mutateDoc } from './docActions';
import { cropCanvas } from './canvasSize';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { cutPathAcross } from './pathCut';
import { knifeArea } from './pathBoolean';
import type { Pt, Seg } from './pathNodes';
import { copyBuffer, ensureBuffers } from './raster';
import { outlineOf, restyle } from './shapeBoolean';

/*
 * The Knife tool (components/designer/Knife.tsx): a line dragged across the page cuts the objects it crosses. It reuses the
 * engines of the node editor's Cut mode (pathBoolean.knifeArea for filled areas, pathCut.cutPathAcross for outlines) but
 * separates the pieces into shapes of their own and cuts many shapes in one undo step. Targets: the picked shapes (any
 * vector layers) or, with nothing picked, every shape of the active vector layer. «Cut the document» (knifeMode.ts) splits the page instead.
 */
const hasFill = (s: VectorShape) => !!s.fillGradient || (!!s.fill && s.fill !== 'none' && s.fill !== 'transparent');
const allClosed = (segs: Seg[]) => { const subs: Seg[][] = []; for (const g of segs) { if (g.c === 'M' || !subs.length) subs.push([]); subs[subs.length - 1].push(g); } return subs.length > 0 && subs.every((sp) => sp.length > 2 && sp[sp.length - 1].c === 'Z'); };

/** The pieces `line` makes of a shape (the first keeps the id), or null when it does not cross it. */
function knifePieces(s: VectorShape, line: Pt[], gap = 0): VectorShape[] | null {
  const segs = outlineOf(s);
  let pieces: Seg[][];
  if (hasFill(s) && allClosed(segs)) {
    const out = knifeArea({ segs, fillRule: s.fillRule }, line, { gap });
    if (out.length === 1 && out[0] === segs) return null;
    pieces = out;
  } else {
    // An outline: cut along each stretch of the line in turn (the caps of a thick stroke reach past the cut, so they come out too).
    const caps = gap > 0 && s.stroke && (s.cap ?? 'round') !== 'butt' ? s.strokeWidth : 0;
    pieces = [segs];
    let changed = false;
    for (let i = 1; i < line.length; i++) pieces = pieces.flatMap((p) => { const r = cutPathAcross(p, line[i - 1], line[i], gap > 0 ? gap + caps : 0); if (!(r.length === 1 && r[0] === p)) changed = true; return r; });
    if (!changed) return null;
  }
  pieces = pieces.filter((p) => p.length >= 2);
  return pieces.length ? pieces.map((p, i) => restyle(s, p, i === 0 ? s.id : uid('shp'))) : null;
}

/** Cut every target shape the line crosses, in one undo step; the pieces end up picked. Returns how many shapes were cut. */
export function knifeCut(sessionId: string, docId: string, line: Pt[]): number {
  const doc = getDoc(sessionId, docId);
  if (!doc || line.length < 2) return 0;
  const picks = objectPicks(docId), explicit = picks.some((p) => p.ids.length), gap = useStore.getState().ui.cutGap ?? 0;
  const layers = new Map<string, VectorShape[]>(), now: ObjectPick[] = [];
  let cut = 0;
  for (const l of doc.layers) {
    if (l.type !== 'vector' || !l.visible || l.locked) continue;
    const ids = explicit ? picks.find((p) => p.layerId === l.id)?.ids : l.id === doc.activeLayerId ? l.shapes.filter((s) => !s.isClip).map((s) => s.id) : undefined;
    if (!ids?.length) continue;
    const picked: string[] = [];
    let changed = false;
    const shapes = (l.shapes as VectorShape[]).flatMap((s) => {
      if (!ids.includes(s.id)) return [s];
      const pieces = knifePieces(s, line, gap);
      if (!pieces) { if (explicit) picked.push(s.id); return [s]; }
      changed = true; cut++; picked.push(...pieces.map((q) => q.id));
      return pieces;
    });
    if (changed) { layers.set(l.id, shapes); now.push({ layerId: l.id, ids: picked }); }
  }
  if (!cut) return 0;
  mutateDoc(sessionId, docId, (d) => [...layers].reduce((acc, [id, shapes]) => updateLayer(acc, id, { shapes }), d));
  setObjectPicks(docId, now);
  return cut;
}

// ------------------------------------------------------------------ cut the document

/** A copy of a document: new ids for it and its layers, raster pixels (and paint bases) copied, no Library link. Loads unloaded pixels first. */
export async function copyOf(doc: DesignDoc, name: string): Promise<DesignDoc> {
  await ensureBuffers(doc.layers);
  const layers = doc.layers.map((l) => {
    const c = cloneLayer(l), keep = { ...c, name: l.name } as typeof c;
    if (l.type === 'raster' && keep.type === 'raster') {
      copyBuffer(l.id, c.id);
      if (l.paintBaseId) { keep.paintBaseId = uid('rbase'); copyBuffer(l.paintBaseId, keep.paintBaseId); }
    }
    if (l.type === 'vector' && l.pixelMask && c.type === 'vector' && c.pixelMask) {
      copyBuffer(l.pixelMask.id, c.pixelMask.id);
      if (l.pixelMask.paintBaseId) { c.pixelMask.paintBaseId = uid('rbase'); copyBuffer(l.pixelMask.paintBaseId, c.pixelMask.paintBaseId); }
    }
    return keep;
  });
  const active = doc.layers.findIndex((l) => l.id === doc.activeLayerId), now = Date.now();
  return { ...doc, id: uid('doc'), name, layers, activeLayerId: layers[active]?.id ?? null, library: undefined, board: undefined, lastExport: undefined, createdAt: now, updatedAt: now };
}

/**
 * Split a document along a vertical (`axis` 'x') or horizontal ('y') line at `at` page px: two new documents (left and
 * right, or top and bottom) made by cropping copies, so the original stays as it is. Returns the reason when it cannot.
 */
export async function cutDocument(sessionId: string, docId: string, axis: 'x' | 'y', at: number): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  if (!doc) return 'No design.';
  const size = axis === 'x' ? doc.width : doc.height, k = Math.round(at);
  if (!(k >= 1 && k <= size - 1)) return 'The line must cross the page to split it.';
  const parts = axis === 'x'
    ? [['left', { x: 0, y: 0, width: k, height: doc.height }], ['right', { x: k, y: 0, width: size - k, height: doc.height }]] as const
    : [['top', { x: 0, y: 0, width: doc.width, height: k }], ['bottom', { x: 0, y: k, width: doc.width, height: size - k }]] as const;
  for (const [label, rect] of parts) {
    const copy = await copyOf(doc, `${doc.name} (${label})`);
    addDoc(sessionId, copy);
    const err = cropCanvas(sessionId, copy.id, rect, { record: false });
    if (err) return err;
  }
  return null;
}

/** The line of a document cut: straight up/down or across (within ~10°), else a reason. */
export function documentCutLine(line: Pt[]): { axis: 'x' | 'y'; at: number } | string {
  const a = line[0], b = line[line.length - 1];
  if (!a || !b) return 'Drag a straight vertical or horizontal line across the page.';
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
  if (Math.max(dx, dy) < 4) return 'Drag a straight vertical or horizontal line across the page.';
  if (dy >= dx * 5.6) return { axis: 'x', at: (a[0] + b[0]) / 2 };
  if (dx >= dy * 5.6) return { axis: 'y', at: (a[1] + b[1]) / 2 };
  return 'To cut the document the line must be vertical or horizontal (hold Shift for a straight line).';
}

/** Run the document cut for a dragged line and tell the user when it cannot be done. */
export async function knifeCutDocument(sessionId: string, docId: string, line: Pt[]): Promise<boolean> {
  const how = documentCutLine(line);
  const why = typeof how === 'string' ? how : await cutDocument(sessionId, docId, how.axis, how.at);
  if (why) toast(why, 'info', 5000);
  return !why;
}
