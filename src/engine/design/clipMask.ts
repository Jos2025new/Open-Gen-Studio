import type { DesignDoc, VectorShape } from '../types';
import { toast } from '../../store/store';
import { getDoc, patchLayer } from './actions';
import { objectPicks, onlyPick, setObjectPick } from './objectSelection';
import { clipShapes, releaseClips, type ClipMode } from './clipGeometry';

/* Making and releasing clipping masks on the current pick (the data and its pure edits: clipGeometry.ts). One undo step each. */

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
