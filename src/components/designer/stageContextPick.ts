import type { DesignDoc } from '../../engine/types';
import { objectsUnder } from '../../engine/design/objectBelow';
import { objectPicks, pickObject, isPicked } from '../../engine/design/objectSelection';

/**
 * Right-click on the stage: is there a vector shape under the pointer? One already picked keeps the whole pick (so a
 * multi-pick stays); an unpicked one becomes the pick first (Figma, Illustrator). True = show the object menu.
 */
export function pickUnderPointer(doc: DesignDoc, p: { x: number; y: number }): boolean {
  const top = objectsUnder(doc, p.x, p.y).find((u) => doc.layers.find((l) => l.id === u.layerId)?.type === 'vector' && u.id !== u.layerId);
  if (!top) return false;
  if (!isPicked(objectPicks(doc.id), top.layerId, top.id)) pickObject(doc.id, top.layerId, top.id, false);
  return true;
}
