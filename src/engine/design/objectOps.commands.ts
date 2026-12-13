import { z } from 'zod';
import { docCommand, docOf, hasTarget, layerRef } from './commandKit';
import { mutateDoc } from './actions';
import { groupPicks, ungroupPicked } from './objectGroups';
import { objectPicks, pickedCount, setObjectPicks, type ObjectPick } from './objectSelection';
import { restackPicks } from './stackOrder';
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

/** The reason when a pick names a layer or object that is not in the document (an id equal to the layer id picks the whole layer). */
function missingIn(doc: DesignDoc, picks: readonly ObjectPick[]): string | null {
  for (const p of picks) {
    const layer = doc.layers.find((l) => l.id === p.layerId);
    if (!layer) return `No layer "${p.layerId}" in this document.`;
    const known = new Set<string>([layer.id]);
    if (layer.type === 'vector') { for (const s of layer.shapes) known.add(s.id); for (const s of layer.strokes ?? []) known.add(s.id); }
    const bad = p.ids.find((id) => !known.has(id));
    if (bad) return `No object "${bad}" in layer "${p.layerId}".`;
  }
  return null;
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
    description: 'Picks shapes (or strokes) so the commands that act on "the picked shapes" can run: clip, copy, paste_style, replace, save_asset, group, ungroup, restack. `picks` is [{layerId, ids}] (see designer.layer.list and designer.object.list for ids; an id equal to the layer id picks the whole layer); `add: true` adds to the current pick, otherwise it replaces it; `picks: null` clears the pick. Not an undo step. Returns {picked: [{layerId, ids}]}.',
    args: z.object({ picks: z.array(pickArg).min(1).max(100).nullable(), add: z.boolean().optional() }).strict(),
    effect: 'write',
    undo: false,
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      return t !== true || !args?.picks ? t : missingIn(docOf(ctx.on), args.picks) ?? true;
    },
    run: (on, args) => {
      if (args.picks) { const why = missingIn(docOf(on), args.picks); if (why) throw new Error(why); }
      setObjectPicks(on.doc, args.picks ? [...(args.add ? objectPicks(on.doc) : []), ...args.picks] : null);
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
    description: 'Moves the picked objects in the stacking order: front (top), back (bottom), forward or backward one step. One undo step. Returns {op}.',
    args: z.object({ op: z.enum(['front', 'back', 'forward', 'backward']) }).strict(),
    effect: 'write',
    available: picked,
    run: (on, args) => {
      const next = restackPicks(docOf(on), objectPicks(on.doc), args.op);
      if (!next) throw new Error('Nothing moved: the picked objects are already there, or locked.');
      mutateDoc(on.session, on.doc, () => next);
      return { op: args.op };
    },
  }),
];
