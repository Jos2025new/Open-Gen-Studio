import type { Layer, Stroke, VectorShape } from '../types';
import { uid } from '../../lib/id';
import { setDoc } from '../../store/store';
import { getDoc } from './docActions';
import { record } from './history';
import { objectPicks, setObjectPicks } from './objectSelection';
import { pickable } from './objectGroupTree';
import { eraseStroke } from './strokeCut';
import { erasePath } from './vectorErase';
import { eraseArea } from './pathBoolean';
import { allClosed, outlineOf, restyle } from './shapeBoolean';
import { tidyClips } from './clipGeometry';
import type { Pt, Seg } from './pathNodes';

/*
 * Whiteboard vector eraser (used by the embedded Designer in Studio's board):
 * rubs out Lineart strokes (strokeCut.eraseStroke), outline shapes (vectorErase.erasePath),
 * and filled closed shapes (pathBoolean.eraseArea) across visible unlocked vector layers,
 * recording at most one Undo step per drag gesture.
 */

const hasFill = (s: VectorShape) => !!s.fillGradient || (!!s.fill && s.fill !== 'none' && s.fill !== 'transparent');

function isFilledClosed(s: VectorShape, segs: Seg[]): boolean {
  return hasFill(s) && allClosed(segs);
}

function samplesBetween(from: { x: number; y: number }, to: { x: number; y: number }, radius: number): Pt[] {
  const step = Math.max(1, radius * 0.35);
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const n = Math.max(1, Math.ceil(dist / step));
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    out.push([from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n]);
  }
  return out;
}

function pruneStalePicks(docId: string, layers: Layer[]): void {
  const picks = objectPicks(docId);
  if (!picks.length) return;
  const liveByLayer = new Map<string, Set<string>>();
  for (const l of layers) {
    if (l.type !== 'vector') continue;
    liveByLayer.set(l.id, new Set([...l.shapes.map((s) => s.id), ...(l.strokes ?? []).map((st) => st.id)]));
  }
  let changed = false;
  const next = picks
    .map((p) => {
      const live = liveByLayer.get(p.layerId);
      if (!live) return p;
      const ids = p.ids.filter((id) => live.has(id));
      if (ids.length !== p.ids.length) changed = true;
      return { ...p, ids };
    })
    .filter((p) => p.ids.length > 0);
  if (changed || next.length !== picks.length) setObjectPicks(docId, next);
}

/** Erase Lineart strokes and outline-only vector shapes touched between `from` and `to`. */
export function eraseVectorStep(
  sessionId: string,
  docId: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  radius: number,
  state: { recorded: boolean },
): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc || !(radius > 0)) return false;
  const centers = samplesBetween(from, to, radius);
  let anyChanged = false;
  const nextLayers = doc.layers.map((layer) => {
    if (layer.type !== 'vector' || !layer.visible || layer.locked) return layer;
    let layerChanged = false;

    let nextStrokes = layer.strokes;
    if (layer.strokes?.length) {
      let strokesChanged = false;
      const out: Stroke[] = [];
      for (const st of layer.strokes) {
        let pieces: Stroke[] = [st];
        let touched = false;
        for (const c of centers) {
          const next: Stroke[] = [];
          for (const piece of pieces) {
            const res = eraseStroke(piece, c, radius);
            if (!(res.length === 1 && res[0] === piece)) touched = true;
            next.push(...res);
          }
          pieces = next;
          if (!pieces.length) break;
        }
        if (touched) strokesChanged = true;
        out.push(...pieces);
      }
      if (strokesChanged) { nextStrokes = out; layerChanged = true; }
    }

    let nextShapes = layer.shapes;
    if (layer.shapes.length) {
      let shapesChanged = false;
      const out: VectorShape[] = [];
      for (const s of layer.shapes) {
        if (!pickable(layer, s)) { out.push(s); continue; }
        const segs = outlineOf(s);
        if (isFilledClosed(s, segs)) { out.push(s); continue; }
        let pieces: Seg[][] = [segs];
        let touched = false;
        for (const c of centers) {
          const next: Seg[][] = [];
          for (const p of pieces) {
            const res = erasePath(p, c, radius);
            if (!(res.length === 1 && res[0] === p)) touched = true;
            next.push(...res);
          }
          pieces = next.filter((p) => p.length >= 2);
          if (!pieces.length) break;
        }
        if (!touched) { out.push(s); continue; }
        shapesChanged = true;
        out.push(...pieces.map((p, i) => restyle(s, p, i === 0 ? s.id : uid('shp'))));
      }
      if (shapesChanged) { nextShapes = tidyClips(out); layerChanged = true; }
    }

    if (!layerChanged) return layer;
    anyChanged = true;
    return { ...layer, strokes: nextStrokes, shapes: nextShapes };
  });

  if (!anyChanged) return false;
  if (!state.recorded) { record(doc); state.recorded = true; }
  setDoc(sessionId, docId, (dd) => ({ ...dd, updatedAt: Date.now(), layers: nextLayers }));
  pruneStalePicks(docId, nextLayers);
  return true;
}

/** Erase filled closed vector shapes along the swept `trail`, sharing the gesture's single Undo step. */
export function eraseVectorAreas(
  sessionId: string,
  docId: string,
  trail: Pt[],
  radius: number,
  state: { recorded: boolean },
): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc || !trail.length || !(radius > 0)) return false;
  let anyChanged = false;
  const nextLayers = doc.layers.map((layer) => {
    if (layer.type !== 'vector' || !layer.visible || layer.locked || !layer.shapes.length) return layer;
    let shapesChanged = false;
    const out: VectorShape[] = [];
    for (const s of layer.shapes) {
      if (!pickable(layer, s)) { out.push(s); continue; }
      const segs = outlineOf(s);
      if (!isFilledClosed(s, segs)) { out.push(s); continue; }
      const res = eraseArea({ segs, fillRule: s.fillRule }, trail, radius);
      if (res.length === 1 && res[0] === segs) { out.push(s); continue; }
      shapesChanged = true;
      const pieces = res.filter((p) => p.length >= 2);
      out.push(...pieces.map((p, i) => restyle(s, p, i === 0 ? s.id : uid('shp'))));
    }
    if (!shapesChanged) return layer;
    anyChanged = true;
    return { ...layer, shapes: tidyClips(out) };
  });

  if (!anyChanged) return false;
  if (!state.recorded) { record(doc); state.recorded = true; }
  setDoc(sessionId, docId, (dd) => ({ ...dd, updatedAt: Date.now(), layers: nextLayers }));
  pruneStalePicks(docId, nextLayers);
  return true;
}
