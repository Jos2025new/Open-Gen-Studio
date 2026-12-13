import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import { groupMembers, groupShapes } from './objectGroupTree';
import { toast } from '../../store/store';
import { getDoc, patchLayer } from './actions';
import { objectPicks, onlyPick, setObjectPick } from './objectSelection';
import { clipShapes, invertClips, releaseClips, type ClipMode } from './clipGeometry';

/* Making and releasing clipping masks on the current pick (the data and its pure edits: clipGeometry.ts). One undo step each. */

/** Release: dissolve only the groups made by the clips that were released (their members are exactly the clip and what it clipped). */
function ungroupClips(layer: VectorLayer, shapes: VectorShape[]): Partial<VectorLayer> {
  const released = layer.shapes.filter((s) => s.isClip && shapes.some((o) => o.id === s.id && !o.isClip)).map((s) => s.id);
  let next: VectorLayer = { ...layer, shapes };
  for (const id of released) {
    const clipped = new Set([id, ...layer.shapes.filter((s) => s.clipBy === id).map((s) => s.id)]);
    const g = (layer.objectGroups ?? []).find((o) => { const m = groupMembers(layer, o.id); return m.length === clipped.size && m.every((x) => clipped.has(x.id)); });
    if (!g) continue;
    const groups = (next.objectGroups ?? []).filter((o) => o.id !== g.id).map((o) => (o.parentId === g.id ? { ...o, parentId: g.parentId } : o));
    next = { ...next, shapes: next.shapes.map((x) => (x.groupId === g.id ? { ...x, groupId: g.parentId } : x)), objectGroups: groups.length ? groups : undefined };
  }
  return { shapes: next.shapes, objectGroups: next.objectGroups };
}

/** Why the pick cannot be edited (null: fine). */
export function clipRefusal(doc: DesignDoc | undefined, picks: ReturnType<typeof objectPicks>): string | null {
  const pick = onlyPick(picks), layer = pick && doc?.layers.find((l) => l.id === pick.layerId);
  if (!pick || !layer) return picks.length > 1 ? 'Clipping works inside one layer: pick shapes of a single layer.' : 'Pick the shapes to clip first.';
  if (layer.type !== 'vector') return 'Clipping works on vector shapes only.';
  if (layer.locked || !layer.visible) return `The layer is ${layer.locked ? 'locked' : 'hidden'}.`;
  return null;
}

/** Make, invert, or release a clipping mask on the current pick. Returns the reason when nothing was done. */
export function applyClipMask(sessionId: string, docId: string, mode: ClipMode | 'release' | 'invert'): string | null {
  const doc = getDoc(sessionId, docId), why = clipRefusal(doc, objectPicks(docId));
  const pick = onlyPick(objectPicks(docId)), layer = doc?.layers.find((l) => l.id === pick?.layerId);
  let out: { shapes: VectorShape[]; picked: string[] } | string = why ?? 'Pick the shapes to clip first.';
  if (!why && layer?.type === 'vector' && pick) {
    out = mode === 'release' ? releaseClips(layer, pick.ids) : mode === 'invert' ? invertClips(layer, pick.ids) : clipShapes(layer, pick.ids, mode);
  }
  if (typeof out === 'string') { if (typeof window !== 'undefined') toast(out, 'info', 5000); return out; }
  // The clip and what it clips travel as one object group (Inkscape/Illustrator): they pick and move together. Release undoes only that group.
  let patch: Partial<VectorLayer> = { shapes: out.shapes };
  if (mode === 'release' && layer?.type === 'vector') patch = ungroupClips(layer, out.shapes);
  else if (mode !== 'invert' && layer?.type === 'vector') {
    const clip = out.shapes.find((s) => s.isClip && !layer.shapes.find((o) => o.id === s.id)?.isClip);
    const g = clip && groupShapes({ ...layer, shapes: out.shapes }, [clip.id, ...out.picked], 'Clip group');
    if (g) patch = { shapes: g.layer.shapes, objectGroups: g.layer.objectGroups };
  }
  patchLayer(sessionId, docId, pick!.layerId, patch);
  setObjectPick(docId, { layerId: pick!.layerId, ids: out.picked });
  return null;
}
