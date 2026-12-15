import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import type { ObjectPick } from './objectSelection';

/*
 * Shared by the Designer command files that name shapes by id (ADR 0030 parity): the object picks those ids stand for, and the one
 * vector layer that holds them, so a command can set the same pick the interface leaves before it calls the engine function.
 */

/** The picks for shape ids of vector layers; the first id that is not there comes back as `missing`. */
export function picksOf(doc: DesignDoc, shapes: readonly string[]): { picks: ObjectPick[]; missing?: string } {
  const picks: ObjectPick[] = [];
  for (const l of doc.layers) {
    if (l.type !== 'vector') continue;
    const mine = l.shapes.filter((s) => shapes.includes(s.id)).map((s) => s.id);
    if (mine.length) picks.push({ layerId: l.id, ids: mine });
  }
  const found = new Set(picks.flatMap((p) => p.ids));
  return { picks, missing: shapes.find((id) => !found.has(id)) };
}

/** Why the picks cannot be edited (a locked or hidden layer or shape, as the interface refuses), or undefined. */
export function uneditablePicks(doc: DesignDoc, picks: readonly ObjectPick[]): string | undefined {
  for (const p of picks) {
    const l = doc.layers.find((x) => x.id === p.layerId);
    if (l?.locked) return `The layer "${l.name}" is locked.`;
    if (l && l.visible === false) return `The layer "${l.name}" is hidden.`;
    if (l?.type === 'vector') {
      for (const id of p.ids) {
        const s = l.shapes.find((sh) => sh.id === id);
        if (s?.locked) return `The shape "${s.name || s.id}" is locked.`;
        if (s?.hidden) return `The shape "${s.name || s.id}" is hidden.`;
      }
    }
  }
  return undefined;
}

/** The unlocked, visible vector layer holding every named shape, or the reason there is none. */
export function layerOfShapes(doc: DesignDoc, shapes: readonly string[]): { layer: VectorLayer; shapes: VectorShape[] } | string {
  const { picks, missing } = picksOf(doc, shapes);
  if (missing) return `No shape "${missing}" in a vector layer of this document.`;
  if (picks.length !== 1) return 'Name shapes of ONE vector layer.';
  const layer = doc.layers.find((l) => l.id === picks[0].layerId) as VectorLayer;
  const why = uneditablePicks(doc, picks);
  if (why) return why;
  return { layer, shapes: layer.shapes.filter((s) => shapes.includes(s.id)) };
}
