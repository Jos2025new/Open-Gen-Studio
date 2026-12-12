import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import { toast } from '../../store/store';
import { getDoc, patchLayer } from './actions';
import { objectPicks, onlyPick, setObjectPick } from './objectSelection';
import { isFillable, outlineOf } from './shapeBoolean';
import { serializeSegs } from './pathNodes';

/*
 * Clipping masks for vector shapes (Illustrator's Make Clipping Mask, Inkscape's Object > Clip). Data: the clipped
 * shapes carry `clipBy` (the id of the clip shape) and the clip shape carries `isClip` so it is not painted itself.
 * Both fields are optional: documents without them render and export as before. The renderer (render.ts) clips by the
 * clip outline with a canvas clip path; the SVG export writes a <clipPath> (export.ts). One undo step each (patchLayer).
 */

export type ClipMode = 'below' | 'top';

/** The clip shape of a shape in these shapes, when it has a live one. */
export function clipOf(byId: ReadonlyMap<string, VectorShape>, s: VectorShape): VectorShape | undefined {
  const c = s.clipBy ? byId.get(s.clipBy) : undefined;
  return c?.isClip ? c : undefined;
}

const maps = new WeakMap<readonly VectorShape[], Map<string, VectorShape> | null>();
/** id -> shape of a layer's shapes, only when some shape is clipped (null otherwise, so plain layers pay nothing). */
export function clipLookup(shapes: readonly VectorShape[]): Map<string, VectorShape> | null {
  let m = maps.get(shapes);
  if (m === undefined) {
    m = shapes.some((s) => s.clipBy || s.isClip) ? new Map(shapes.map((s) => [s.id, s])) : null;
    maps.set(shapes, m);
  }
  return m;
}

/** The outline path data (page coordinates) and fill rule that clip a shape. */
export function clipPathOf(clip: VectorShape): { d: string; rule: 'evenodd' | 'nonzero' } {
  return { d: serializeSegs(outlineOf(clip)), rule: clip.fillRule === 'evenodd' ? 'evenodd' : 'nonzero' };
}

const paths = new WeakMap<VectorShape, { p: Path2D; rule: 'evenodd' | 'nonzero' }>();
/** Cut the canvas to the clip shape's outline (call between save() and restore()). */
export function applyClip(ctx: CanvasRenderingContext2D, clip: VectorShape): void {
  let c = paths.get(clip);
  if (!c) { const { d, rule } = clipPathOf(clip); c = { p: new Path2D(d), rule }; paths.set(clip, c); }
  ctx.clip(c.p, c.rule);
}

/** Pure: clip the shapes `ids` (see ClipMode); returns the new shapes, the ids to keep picked, or the reason it cannot be done. */
export function clipShapes(layer: VectorLayer, ids: readonly string[], mode: ClipMode): { shapes: VectorShape[]; picked: string[] } | string {
  const set = new Set(ids), idx = layer.shapes.map((s, i) => (set.has(s.id) ? i : -1)).filter((i) => i >= 0);
  if (mode === 'top' && idx.length < 2) return 'Pick two or more shapes: the top one clips the others.';
  if (!idx.length) return 'Pick the shapes to clip.';
  const at = mode === 'top' ? idx[idx.length - 1] : idx[0] - 1;
  const clip = layer.shapes[at];
  if (!clip) return 'There is no shape below the picked ones to clip with.';
  if (set.has(clip.id) && mode === 'below') return 'There is no shape below the picked ones to clip with.';
  if (!isFillable(clip)) return 'The clip shape must be a closed shape.';
  if (clip.clipBy || idx.some((i) => layer.shapes[i].isClip && layer.shapes[i] !== clip)) return 'A shape that already clips or is clipped cannot be a clip path: release it first.';
  const target = new Set(idx.map((i) => layer.shapes[i].id)); target.delete(clip.id);
  const shapes = layer.shapes.map((s) => (s.id === clip.id ? { ...s, isClip: true as const } : target.has(s.id) ? { ...s, clipBy: clip.id } : s));
  return { shapes, picked: [...target] };
}

/** Pure: release the clips touched by these ids (picked clipped shapes or picked clip shapes). */
export function releaseClips(layer: VectorLayer, ids: readonly string[]): { shapes: VectorShape[]; picked: string[] } | string {
  const set = new Set(ids), clips = new Set<string>();
  for (const s of layer.shapes) if (set.has(s.id)) { if (s.isClip) clips.add(s.id); if (s.clipBy) clips.add(s.clipBy); }
  if (!clips.size) return 'Nothing picked is clipped.';
  const strip = ({ clipBy: _a, isClip: _b, ...rest }: VectorShape): VectorShape => rest;
  const shapes = layer.shapes.map((s) => (s.isClip && clips.has(s.id)) || (s.clipBy && clips.has(s.clipBy)) ? strip(s) : s);
  return { shapes, picked: shapes.filter((s, i) => s !== layer.shapes[i]).map((s) => s.id) };
}

/** Why the pick cannot be edited (null: fine). */
export function clipRefusal(doc: DesignDoc | undefined, picks: ReturnType<typeof objectPicks>): string | null {
  const pick = onlyPick(picks), layer = pick && doc?.layers.find((l) => l.id === pick.layerId);
  if (!pick || !layer) return picks.length > 1 ? 'Clipping works inside one layer: pick shapes of a single layer.' : 'Pick the shapes to clip first.';
  if (layer.type !== 'vector') return 'Clipping works on vector shapes only.';
  if (layer.locked || !layer.visible) return `The layer is ${layer.locked ? 'locked' : 'hidden'}.`;
  return null;
}

/** Make or release a clipping mask on the current pick. Returns the reason when nothing was done. */
export function applyClipMask(sessionId: string, docId: string, mode: ClipMode | 'release'): string | null {
  const doc = getDoc(sessionId, docId), why = clipRefusal(doc, objectPicks(docId));
  const pick = onlyPick(objectPicks(docId)), layer = doc?.layers.find((l) => l.id === pick?.layerId);
  let out: { shapes: VectorShape[]; picked: string[] } | string = why ?? 'Pick the shapes to clip first.';
  if (!why && layer?.type === 'vector' && pick) out = mode === 'release' ? releaseClips(layer, pick.ids) : clipShapes(layer, pick.ids, mode);
  if (typeof out === 'string') { toast(out, 'info', 5000); return out; }
  patchLayer(sessionId, docId, pick!.layerId, { shapes: out.shapes });
  setObjectPick(docId, { layerId: pick!.layerId, ids: out.picked });
  return null;
}
