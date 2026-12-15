import { normalizeObjectTree } from './objectTreeNormalize';
import type { DesignDoc, VectorShape } from '../types';
import { toast, useStore } from '../../store/store';
import { getDoc } from './actions';
import { mutateDoc } from './docActions';
import { updateLayer } from './doc';
import { builderSetOf, clipGroupConflict, MASK_FREED, MASKS_LEFT_OUT } from './shapeBuilderSet';
import { tidyClips } from './clipGeometry';
import { objectPicks, onlyPick, setObjectPicks } from './objectSelection';
import { faces as planarFaces, flatten, mergeFaces } from './pathBoolean';
import type { Pt, Seg } from './pathNodes';
import { areaOf, booleanShapes, isFillable, outlineOf, restyle, type BoolOp } from './shapeBoolean';

/*
 * Applying booleans and the Shape Builder to the document. Both read the shapes picked in one vector layer (picks that
 * span several layers are refused (stacking is per layer), so the result always stays in the layer of the picks), replace them in one undo step and
 * leave the results picked. The builder follows Illustrator / vectorcraft (crates/engine/src/cmd/buildcmds/
 * shape_builder.rs; MIT OR Apache-2.0): faces are computed once per set of shapes, a gesture merges (or deletes) the
 * faces it touched, and every original keeps the faces that were not touched as its remaining part.
 */

/** The picked shapes of a vector layer you can edit, back to front; null when fewer than two shapes are picked. */
export function pickedShapes(doc: DesignDoc, pick: { layerId: string; ids: string[] } | null | undefined): { layerId: string; shapes: VectorShape[] } | null {
  const layer = pick && doc.layers.find((l) => l.id === pick.layerId);
  if (!pick || layer?.type !== 'vector' || layer.locked || !layer.visible) return null;
  const shapes = (layer.shapes as VectorShape[]).filter((s) => pick.ids.includes(s.id));
  return shapes.length >= 2 ? { layerId: layer.id, shapes } : null;
}

/** Why the picks cannot be combined: says what is wrong (locked or hidden layer, not vector, too few shapes). */
function refusal(doc: DesignDoc | undefined, picks: readonly { layerId: string; ids: string[] }[]): string {
  if (picks.length > 1) return 'Combining works inside one layer: pick shapes of a single layer.';
  const pick = picks[0];
  const layer = pick && doc?.layers.find((l) => l.id === pick.layerId);
  if (!layer) return 'Pick two or more shapes (Edit tool, Shift-click) in an unlocked vector layer.';
  if (layer.type !== 'vector') return 'Combining works on vector shapes only: this layer is not a vector layer.';
  if (layer.locked || !layer.visible) return `The layer is ${layer.locked ? 'locked' : 'hidden'}: unlock or show it to combine its shapes.`;
  return 'Pick two or more shapes (Edit tool, Shift-click) in an unlocked vector layer.';
}

/** Run a boolean operation on the picked shapes. Returns the message shown to the user when nothing was done. */
export function applyBoolean(sessionId: string, docId: string, op: BoolOp): string | null {
  const doc = getDoc(sessionId, docId);
  const all = doc && pickedShapes(doc, onlyPick(objectPicks(docId)));
  if (!all) { const why = refusal(doc, objectPicks(docId)); toast(why, 'info', 5000); return why; }
  // Clipping masks are never combined (MASKS_LEFT_OUT): they stay as they are.
  const got = { ...all, shapes: all.shapes.filter((s) => !s.isClip) }, masks = all.shapes.length - got.shapes.length;
  if (masks && got.shapes.length < 2) { toast(MASKS_LEFT_OUT, 'info', 5000); return MASKS_LEFT_OUT; }
  const mixed = clipGroupConflict(got.shapes);
  if (mixed) { toast(mixed, 'info', 5000); return mixed; }
  const out = booleanShapes(op, got.shapes);
  if (typeof out === 'string') { toast(out, 'info', 5000); return out; }
  // Ignored shapes (open paths with no fill) stay where they were.
  const freed = replaceAcross(sessionId, docId, got.layerId, new Map(got.shapes.map((s) => [s.id, got.layerId])), got.shapes.filter((s) => op === 'divide' || isFillable(s)), out.shapes, []);
  if (freed) toast(MASK_FREED, 'info', 5000);
  if (masks) toast(MASKS_LEFT_OUT, 'info', 5000);
  if (out.ignored) toast(`${out.ignored} open path${out.ignored === 1 ? '' : 's'} without fill ${out.ignored === 1 ? 'was' : 'were'} left out.`, 'info', 5000);
  return null;
}

// ------------------------------------------------------------------ Shape Builder

export interface BuilderModel {
  /** The fillable shapes the faces were computed from, back to front. */
  shapes: VectorShape[];
  /** Open paths without fill: they cut the faces they cross, like Divide. */
  cutters: Pt[][];
  /** null: too complex. */
  faces: Array<{ segs: Seg[]; sources: number[]; rings: Pt[][]; box: [number, number, number, number] }> | null;
}
let cached: { key: VectorShape[]; model: BuilderModel } | null = null;

/** The planar faces of the shapes (open unfilled paths cut them), computed once while the very same shape objects are picked. */
export function builderModel(picked: VectorShape[]): BuilderModel {
  if (cached && cached.key.length === picked.length && cached.key.every((s, i) => s === picked[i])) return cached.model;
  const shapes = picked.filter(isFillable);
  const cutters = picked.filter((s) => !isFillable(s)).flatMap((s) => flatten(outlineOf(s), 0.25).filter((q) => !q.closed).map((q) => q.points));
  const found = shapes.length >= 2 ? planarFaces(shapes.map(areaOf), cutters) : [];
  const model: BuilderModel = { shapes, cutters, faces: found && found.map((f) => {
    const rings = flatten(f.segs, 0.25).map((r) => r.points), xs = rings.flat().map((q) => q[0]), ys = rings.flat().map((q) => q[1]);
    return { ...f, rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number] };
  }) };
  cached = { key: [...picked], model };
  return model;
}

/** The face under a page point (even-odd over its outer contour and holes), or -1. */
export function faceAt(model: BuilderModel, p: Pt): number {
  return model.faces?.findIndex((f) => {
    if (p[0] < f.box[0] || p[0] > f.box[2] || p[1] < f.box[1] || p[1] > f.box[3]) return false;
    let inside = false;
    for (const ring of f.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }) ?? -1;
}

export type BuilderColor = 'top' | 'bottom' | 'current';

/**
 * Replace shapes across layers in one undo step: a result with an input's id stays in that input's layer and place; new
 * results go to the layer of the top-most input (at its place, in its group); inputs without a result disappear.
 * Returns how many masks were left clipping nothing and became normal shapes (MASK_FREED).
 */
function replaceAcross(sessionId: string, docId: string, topLayer: string, owner: Map<string, string>, inputs: VectorShape[], results: VectorShape[], alsoPicked: string[]): number {
  const gone = new Set(inputs.map((x) => x.id)), byId = new Map(results.map((r) => [r.id, r]));
  let freed = 0;
  mutateDoc(sessionId, docId, (d) => {
    let next = d;
    for (const lid of new Set(owner.values())) {
      const layer = next.layers.find((l) => l.id === lid);
      if (layer?.type !== 'vector') continue;
      const top = Math.max(...layer.shapes.map((x, i) => (gone.has(x.id) ? i : -1)));
      const fresh = lid === topLayer ? results.filter((r) => !gone.has(r.id)).map((r) => ({ ...r, groupId: layer.shapes[top]?.groupId })) : [];
      const shapes = layer.shapes.flatMap((x, i) => {
        const same = gone.has(x.id) ? byId.get(x.id) : x;
        return i === top ? [...(same ? [same] : []), ...fresh] : same ? [same] : [];
      });
      // A clip whose clipped shapes are gone is a plain shape again (tidyClips), so no orphan mask is left.
      const tidied = tidyClips(shapes);
      freed += tidied.filter((x, i) => shapes[i].isClip && !x.isClip).length;
      const tidy = normalizeObjectTree({ ...layer, shapes: tidied });
      next = updateLayer(next, lid, { shapes: tidy.shapes, objectGroups: tidy.objectGroups });
    }
    return next;
  });
  const byLayer = new Map<string, string[]>();
  for (const id of [...results.map((r) => r.id), ...alsoPicked]) {
    const lid = owner.get(id) ?? topLayer;
    const list = byLayer.get(lid);
    if (list) list.push(id);
    else byLayer.set(lid, [id]);
  }
  setObjectPicks(docId, [...byLayer].map(([layerId, ids]) => ({ layerId, ids })));
  return freed;
}

/**
 * One builder gesture on the shapes `ids` (any vector layers): `touched` faces are merged into one new shape or deleted. The
 * merged shape is styled by `color` (top-most / bottom-most shape covering the face where the drag began, or the current fill).
 * Each original keeps its untouched faces (restyled like itself) and disappears when none are left; originals the gesture
 * did not reach stay exactly as they were. The result goes to the layer of the top-most shape, one undo step. Shapes of
 * different clipping groups are refused (`report.why`).
 */
export function applyBuilder(sessionId: string, docId: string, ids: string[], touched: number[], mode: 'merge' | 'delete', start = -1, color: BuilderColor = 'top', report?: { why?: string; freed?: number }): boolean {
  const doc = getDoc(sessionId, docId), set = doc && builderSetOf(doc, ids);
  if (!set || !touched.length) return false;
  const model = builderModel(set.shapes);
  if (!model.faces) return false;
  const hit = new Set(touched.filter((i) => model.faces![i]));
  if (!hit.size) return false;
  // A merge that takes every face of one original and nothing else rebuilds that shape for no visible change: skip it.
  if (mode === 'merge') {
    const srcs = new Set([...hit].flatMap((k) => model.faces![k].sources));
    if (srcs.size === 1 && model.faces.every((f, k) => hit.has(k) || !f.sources.includes([...srcs][0]))) return false;
  }
  const kept = (i: number) => model.faces!.filter((f, k) => f.sources.includes(i) && !hit.has(k));
  const reached = (i: number) => model.faces!.some((f, k) => f.sources.includes(i) && hit.has(k));
  // The shapes the gesture reaches must share one clipping group (MIXED_CLIPS): else nothing changes and the reason comes back.
  const mixed = clipGroupConflict(model.shapes.filter((_, i) => reached(i)), set.owner);
  if (mixed) { if (report) report.why = mixed; return false; }
  const results: VectorShape[] = [];
  model.shapes.forEach((s, i) => {
    if (!reached(i)) { results.push(s); return; }
    const rest = kept(i);
    // An original whose remaining faces are only slivers (mergeFaces drops them) disappears.
    const segs = rest.length ? mergeFaces(rest.map((f) => f.segs)) : [];
    if (segs.length) results.push(restyle(s, segs, s.id));
  });
  if (mode === 'merge') {
    const lead = hit.has(start) ? start : [...hit][0];
    const segs = mergeFaces([...hit].map((i) => model.faces![i].segs));
    const src = model.faces[lead].sources;
    if (segs.length) {
      const made = restyle(model.shapes[color === 'bottom' ? Math.min(...src) : Math.max(...src)], segs);
      const ui = useStore.getState().ui, fill = ui.shape?.fill ?? ui.brush?.color;
      results.push(color === 'current' && fill ? { ...made, fill, fillGradient: undefined, fillToken: undefined } as VectorShape : made);
    }
  }
  // Picks that were not part of the faces (open paths cutting them) stay picked and untouched.
  const loose = set.shapes.filter((x) => !model.shapes.includes(x));
  const freed = replaceAcross(sessionId, docId, set.layerId, set.owner, model.shapes, results, loose.map((x) => x.id));
  if (report && freed) report.freed = freed;
  return true;
}
