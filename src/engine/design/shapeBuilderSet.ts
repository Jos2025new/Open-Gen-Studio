import type { DesignDoc, VectorShape } from '../types';
import { shapeBox } from './doc';
import { activePageOf, hasMultiplePages, pageBox } from './pages';
import { objectAt } from './objectOps';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { marqueeFind } from './marqueePick';

/*
 * Which shapes the Shape Builder works on (extends the object pick of objectSelection.ts; the faces and the apply step live in shapeBuilder.ts).
 * The set is the picked shapes of every visible, unlocked vector layer (picks may span layers); with nothing picked it is
 * every shape of the active vector layer. Clipping masks are always left out. Back to front: layer order, then shape order. Result layer = the top-most layer in it.
 */
export interface BuilderSet { layerId: string; ids: string[]; shapes: VectorShape[]; owner: Map<string, string>; explicit: boolean }

const editable = (l: DesignDoc['layers'][number]) => l.type === 'vector' && l.visible && !l.locked;

/** Why a picked clipping mask was not cut or combined (the knife, the Shape Builder and the booleans leave masks alone). */
export const MASKS_LEFT_OUT = 'Clipping masks are left out: use Release clipping to edit the mask itself.';
/** Told when an operation consumed every shape a mask clipped (tidyClips made it a visible normal shape; undo brings it back). */
export const MASK_FREED = 'The clipping mask has no shapes left: it is a normal shape again.';
/** Why shapes of different clipping groups are not combined (the result could clip only like one of them). */
export const MIXED_CLIPS = "Shapes in different clipping groups can't be combined: release the clipping first.";
/** MIXED_CLIPS when these shapes do not all share one clipBy (none counts as one) or, when clipped, one layer; else null. */
export function clipGroupConflict(shapes: readonly VectorShape[], owner?: ReadonlyMap<string, string>): string | null {
  const clips = new Set(shapes.map((s) => s.clipBy ?? ''));
  if (clips.size > 1) return MIXED_CLIPS;
  return [...clips][0] && owner && new Set(shapes.map((s) => owner.get(s.id))).size > 1 ? MIXED_CLIPS : null;
}
/** How many picked shapes are clipping masks (they are never targets). */
export function pickedMasks(doc: DesignDoc, picks: readonly ObjectPick[]): number {
  let n = 0;
  for (const p of picks) {
    const l = doc.layers.find((x) => x.id === p.layerId);
    if (l?.type === 'vector') for (const s of l.shapes) if (s.isClip && p.ids.includes(s.id)) n++;
  }
  return n;
}

/** The shapes the builder acts on for these picks (null when no editable vector layer has any). Pass `crossLayerFallback = true` (Shape Builder) to include all editable vector shapes on the active page/doc when nothing is picked and the active layer has < 2 shapes. */
export function builderSet(doc: DesignDoc, picks: readonly ObjectPick[], crossLayerFallback = false): BuilderSet | null {
  const explicit = picks.some((p) => p.ids.length);
  const active = doc.layers.find((l) => l.id === doc.activeLayerId);
  const pb = hasMultiplePages(doc) ? pageBox(activePageOf(doc)) : null;
  const onActivePage = (s: VectorShape): boolean => {
    if (!pb) return true;
    const b = shapeBox(s);
    return b.x < pb.x + pb.w && b.x + b.w > pb.x && b.y < pb.y + pb.h && b.y + b.h > pb.y;
  };
  const collect = (allEditable: boolean, pageOnly: boolean): BuilderSet | null => {
    const shapes: VectorShape[] = [], owner = new Map<string, string>();
    let layerId = '';
    for (const l of doc.layers) {
      if (l.type !== 'vector' || !editable(l)) continue;
      const ids = explicit
        ? picks.find((p) => p.layerId === l.id)?.ids
        : (allEditable || active?.id === l.id) ? l.shapes.map((s) => s.id) : undefined;
      const want = ids && new Set(ids);
      // Clipping masks are never targets, picked or not (MASKS_LEFT_OUT).
      const mine = want ? (l.shapes as VectorShape[]).filter((s) => want.has(s.id) && !s.isClip && (!pageOnly || onActivePage(s))) : [];
      if (!mine.length) continue;
      layerId = l.id;
      for (const s of mine) { shapes.push(s); owner.set(s.id, l.id); }
    }
    return shapes.length ? { layerId, ids: shapes.map((s) => s.id), shapes, owner, explicit } : null;
  };
  if (!crossLayerFallback || explicit) return collect(false, false);
  if (pb) {
    const activeOnPage = collect(false, true);
    if (activeOnPage && activeOnPage.shapes.length >= 2) return activeOnPage;
    return collect(true, true);
  }
  const primary = collect(false, false);
  if (primary && primary.shapes.length >= 2) return primary;
  return collect(true, false);
}

/** The set for given ids (the ones a gesture started with), wherever they live now. */
export function builderSetOf(doc: DesignDoc, ids: readonly string[]): BuilderSet | null {
  const picks: ObjectPick[] = doc.layers.filter((l) => l.type === 'vector').map((l) => ({ layerId: l.id, ids: (l.shapes as VectorShape[]).filter((s) => ids.includes(s.id)).map((s) => s.id) })).filter((p) => p.ids.length);
  return picks.length ? builderSet(doc, picks) : null;
}

const seedPicks = (set: BuilderSet): ObjectPick[] => [...new Set(set.owner.values())].map((layerId) => ({ layerId, ids: set.ids.filter((id) => set.owner.get(id) === layerId) }));

/** Shift-click inside the tool: add the shape under the point to the picks (or take it out when it already is picked). True when a shape was there. */
export function toggleBuilderPick(doc: DesignDoc, x: number, y: number, seed?: BuilderSet | null): boolean {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (l.type !== 'vector' || !editable(l)) continue;
    const id = objectAt(l, x, y);
    if (!id || !l.shapes.some((s) => s.id === id)) continue;
    // Nothing picked yet: the shapes the builder was using (the active layer's) become the picks first, so adding one extends them.
    const cur = seed && !seed.explicit ? seedPicks(seed) : objectPicks(doc.id), mine = cur.find((p) => p.layerId === l.id);
    if (mine?.ids.includes(id)) setObjectPicks(doc.id, cur.map((p) => (p.layerId === l.id ? { layerId: l.id, ids: p.ids.filter((k) => k !== id) } : p)));
    else setObjectPicks(doc.id, mine ? cur.map((p) => (p.layerId === l.id ? { layerId: l.id, ids: [...p.ids, id] } : p)) : [...cur, { layerId: l.id, ids: [id] }]);
    return true;
  }
  return false;
}

/** A marquee on empty space: the shapes it touches become the picks (added to them with Shift). */
export function marqueeBuilderPick(doc: DesignDoc, a: [number, number], b: [number, number], add: boolean): void {
  const found = marqueeFind(doc, a[0], a[1], b[0], b[1]);
  const picks: ObjectPick[] = [...found.objects].filter(([lid]) => doc.layers.find((l) => l.id === lid && l.type === 'vector' && editable(l))).map(([layerId, ids]) => ({ layerId, ids }));
  setObjectPicks(doc.id, add ? [...objectPicks(doc.id), ...picks] : picks);
}
