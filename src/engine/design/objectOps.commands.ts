import { z } from 'zod';
import { docCommand, docOf, hasTarget, layerRef } from './commandKit';
import { mutateDoc } from './actions';
import { groupPicks, ungroupPicked } from './objectGroups';
import { objectPicks, pickedCount, setObjectPicks, type ObjectPick } from './objectSelection';
import { clickPick } from './objectGroupTree';
import { restackLayers, restackPicks } from './stackOrder';
import { stackTarget } from './stackOrderActions';
import type { Availability, CommandContext } from '../commands/types';
import type { DesignDoc } from '../types';

/*
 * Picking, grouping and stacking objects as commands (ADR 0030 parity). `designer.object.pick` is the missing first step of every
 * command that acts on "the picked shapes" (clip, copy, paste properties, replace, save, group, stack): one run_commands can list,
 * pick and act. Group, Ungroup and Stack call the engines the object menu calls (objectGroups.ts, stackOrder.ts). Auto-discovered by commands/index.ts.
 */

const shapeId = z.string().min(1).max(80);
const pickArg = z.object({ layerId: layerRef, ids: z.array(shapeId).min(1).max(500) }).strict();
const none = z.object({}).strict();

/**
 * What the pick would be (the same filters as a click: hidden or locked layers and objects are refused, a group member opens its whole
 * outermost group, as clickPick does), or the reason it cannot be. There is no `deep` option: the UI enters a group only with a double click.
 */
function resolvePicks(doc: DesignDoc, picks: readonly ObjectPick[]): ObjectPick[] | string {
  const out: ObjectPick[] = [];
  for (const p of picks) {
    const layer = doc.layers.find((l) => l.id === p.layerId);
    if (!layer) return `No layer "${p.layerId}" in this document.`;
    if (!layer.visible) return `Layer "${p.layerId}" is hidden: show it first.`;
    if (layer.locked) return `Layer "${p.layerId}" is locked: unlock it first.`;
    const ids: string[] = [];
    for (const id of p.ids) {
      if (id === layer.id) { ids.push(id); continue; }
      if (layer.type === 'vector') {
        if (layer.shapes.some((s) => s.id === id)) {
          const group = clickPick(layer, id);
          if (!group.length) return `Object "${id}" is hidden or locked: it cannot be picked.`;
          ids.push(...group);
        } else if (layer.strokes?.some((s) => s.id === id)) ids.push(id);
        else return `No object "${id}" in layer "${p.layerId}".`;
      } else if (layer.type === 'raster' && layer.paintStrokes?.some((s) => s.id === id)) ids.push(id);
      else return `No object "${id}" in layer "${p.layerId}".`;
    }
    out.push({ layerId: layer.id, ids: [...new Set(ids)] });
  }
  return out;
}

/** The picked vector shapes live in unlocked vector layers (what group, ungroup and stack need). */
const vectorPicks = (doc: DesignDoc, picks: readonly ObjectPick[]) => picks.filter((p) => { const l = doc.layers.find((x) => x.id === p.layerId); return l?.type === 'vector' && p.ids.some((id) => l.shapes.some((s) => s.id === id)); });

function picked(ctx: CommandContext): Availability {
  const t = hasTarget(ctx);
  return t !== true ? t : objectPicks(ctx.on.doc ?? '').length ? true : 'Pick the shapes first (designer.object.pick).';
}

export const commands = [
  docCommand({
    id: 'designer.object.pick',
    title: 'Pick objects',
    description: 'Picks shapes (or strokes) so the commands that act on "the picked shapes" can run: clip, copy, paste_style, replace, save_asset, group, ungroup, restack. `picks` is [{layerId, ids}] (see designer.layer.list and designer.object.list for ids; vector shapes and Lineart strokes, paint strokes of a paint layer, or an id equal to the layer id for the whole layer). Same rules as a click: hidden or locked layers and objects are refused with the reason, and a member of an object group picks its whole outermost group (the result lists the ids really picked); `add: true` adds to the current pick, otherwise it replaces it; `picks: null` clears the pick. Not an undo step, and NOT rolled back if a later step of the sequence fails (the pick stays). Returns {picked: [{layerId, ids}]}.',
    args: z.object({ picks: z.array(pickArg).min(1).max(100).nullable(), add: z.boolean().optional() }).strict(),
    effect: 'write',
    undo: false,
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true || !args?.picks) return t;
      const r = resolvePicks(docOf(ctx.on), args.picks);
      return typeof r === 'string' ? r : true;
    },
    run: (on, args) => {
      const found = args.picks ? resolvePicks(docOf(on), args.picks) : null;
      if (typeof found === 'string') throw new Error(found);
      setObjectPicks(on.doc, found ? [...(args.add ? objectPicks(on.doc) : []), ...found] : null);
      return { picked: objectPicks(on.doc).map((p) => ({ layerId: p.layerId, ids: [...p.ids] })) };
    },
  }),
  docCommand({
    id: 'designer.object.group',
    title: 'Group objects',
    description: 'Groups the picked shapes (two or more, of one vector layer or several) into one object group. The group stays picked. One undo step. Returns {layerId, ids}.',
    args: none,
    effect: 'write',
    available: (ctx) => { const p = picked(ctx); return p !== true ? p : pickedCount(vectorPicks(docOf(ctx.on), objectPicks(ctx.on.doc ?? ''))) >= 2 ? true : 'Pick two or more vector shapes first.'; },
    run: (on) => {
      const done = groupPicks(on.session, on.doc, vectorPicks(docOf(on), objectPicks(on.doc)));
      if (!done) throw new Error('The picked shapes cannot be grouped.');
      if ('error' in done) throw new Error(done.error);
      setObjectPicks(on.doc, [{ layerId: done.layerId, ids: done.ids }]);
      return done;
    },
  }),
  docCommand({
    id: 'designer.object.ungroup',
    title: 'Ungroup objects',
    description: 'Takes apart the outermost object groups of the picked shapes (one level). One undo step. Returns {ungrouped}.',
    args: none,
    effect: 'write',
    available: (ctx) => { const p = picked(ctx); return p !== true ? p : vectorPicks(docOf(ctx.on), objectPicks(ctx.on.doc ?? '')).length ? true : 'Pick vector shapes first.'; },
    run: (on) => {
      const done = vectorPicks(docOf(on), objectPicks(on.doc)).map((p) => ungroupPicked(on.session, on.doc, p.layerId, p.ids)).some(Boolean);
      if (!done) throw new Error('The picked shapes are not in a group, or their layer is locked.');
      return { ungrouped: true };
    },
  }),
  docCommand({
    id: 'designer.object.restack',
    title: 'Arrange objects',
    description: 'Moves the picked objects in the stacking order: front (top), back (bottom), forward or backward one step. `target` "objects" reorders the picked shapes inside their layers; "layers" reorders the layers of the picks; omitted, it does what the Arrange menu does (objects, unless the Designer is in Layers selection mode). Locked layers never move. One undo step. Returns {op, target}.',
    args: z.object({ op: z.enum(['front', 'back', 'forward', 'backward']), target: z.enum(['objects', 'layers']).optional() }).strict(),
    effect: 'write',
    available: picked,
    run: (on, args) => {
      const doc = docOf(on), free = (id: string) => { const l = doc.layers.find((x) => x.id === id); return !!l && !l.locked; };
      const picks = objectPicks(on.doc).filter((p) => free(p.layerId));
      if (!picks.length) throw new Error('The picked objects are in locked layers: they cannot move.');
      const target = args.target ?? stackTarget(on.doc, doc.activeLayerId, doc.layers.map((l) => l.id))?.mode ?? 'objects';
      const next = target === 'layers' ? restackLayers(doc, picks.map((p) => p.layerId), args.op) : restackPicks(doc, picks, args.op);
      if (!next) throw new Error('Nothing moved: the picked objects are already there, or locked.');
      mutateDoc(on.session, on.doc, () => next);
      return { op: args.op, target };
    },
  }),
];
