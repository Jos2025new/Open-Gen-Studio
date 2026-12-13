import { z } from 'zod';
import type { Availability, CommandContext } from '../commands/types';
import { docCommand, docOf, hasTarget, layerRef } from './commandKit';
import { picksOf } from './commandPicks';
import { mutateDoc } from './docActions';
import { addGlobalColor, bindSelectionGlobalColor, deleteGlobalColor, updateGlobalColor } from './globalColors';
import { objectPicks } from './objectSelection';

/*
 * Global (document) colors as commands (ADR 0030 parity): the Palettes panel's "Global colors" section. Same engine functions
 * (globalColors.ts); one undo step each. Auto-discovered by commands/index.ts.
 */

const hex = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, 'Expected a hex color (#RGB or #RRGGBB).').meta({ examples: ['#1e88e5'] });
const colorId = z.string().min(1).max(80);
const name = z.string().trim().min(1).max(60);

const colorThere = (ctx: CommandContext, args?: { color?: string }): Availability => {
  const t = hasTarget(ctx);
  if (t !== true || !args?.color) return t;
  return docOf(ctx.on).globalColors?.some((c) => c.id === args.color) ? true : `No global color "${args.color}" (see designer.global_color.list).`;
};
const mustHave = (on: Parameters<typeof docOf>[0], id: string) => {
  const gc = docOf(on).globalColors?.find((c) => c.id === id);
  if (!gc) throw new Error(`No global color "${id}" (see designer.global_color.list).`);
  return gc;
};

export const commands = [
  docCommand({
    id: 'designer.global_color.list',
    title: 'List global colors',
    description: 'Lists the global colors of the document ({id, name, value}). Editing one updates every shape, text and the background bound to it.',
    args: z.object({}).strict(),
    effect: 'read',
    undo: false,
    run: (on) => ({ colors: docOf(on).globalColors ?? [] }),
  }),
  docCommand({
    id: 'designer.global_color.create',
    title: 'Add global color',
    description: 'Adds a global color swatch to the document (`name`, hex `value`), like "+ Add global". Nothing is bound yet. One undo step. Returns {id, name, value}.',
    args: z.object({ name, value: hex }).strict(),
    effect: 'write',
    run: (on, args) => {
      let made: { id: string; name: string; value: string } | undefined;
      mutateDoc(on.session, on.doc, (d) => { const r = addGlobalColor(d, args.name, args.value); made = r.color; return r.doc; });
      return { id: made!.id, name: made!.name, value: made!.value };
    },
  }),
  docCommand({
    id: 'designer.global_color.update',
    title: 'Edit global color',
    description: 'Changes the value and/or name of a global color and propagates the new value live to every shape fill/stroke, text and the background bound to it. One undo step. Returns {id, name, value}.',
    args: z.object({ color: colorId, value: hex.optional(), name: name.optional() }).strict(),
    effect: 'write',
    available: colorThere,
    run: (on, args) => {
      const gc = mustHave(on, args.color);
      mutateDoc(on.session, on.doc, (d) => updateGlobalColor(d, args.color, args.value ?? gc.value, args.name));
      const now = mustHave(on, args.color);
      return { id: now.id, name: now.name, value: now.value };
    },
  }),
  docCommand({
    id: 'designer.global_color.delete',
    title: 'Delete global color',
    description: 'Deletes a global color: whatever was bound to it keeps its current color but is no longer linked. One undo step. Returns {deleted}.',
    args: z.object({ color: colorId }).strict(),
    effect: 'write',
    available: colorThere,
    run: (on, args) => {
      mustHave(on, args.color);
      mutateDoc(on.session, on.doc, (d) => deleteGlobalColor(d, args.color));
      return { deleted: args.color };
    },
  }),
  docCommand({
    id: 'designer.global_color.bind',
    title: 'Bind global color',
    description: 'Binds a global color to `shapes` (vector shape ids; default the picked objects) and/or text `layers` (text layer ids; default the active layer when nothing is picked): `parts` fill, stroke or both (default fill) for shapes; text layers always take their text color. The bound items take the color now and follow later edits. Locked or hidden layers are skipped, as in the Palettes panel. One undo step when anything changed. Returns {bound}: the objects that changed.',
    args: z.object({
      color: colorId,
      shapes: z.array(z.string().min(1).max(80)).min(1).max(500).optional(),
      layers: z.array(layerRef).min(1).max(200).optional(),
      parts: z.enum(['fill', 'stroke', 'both']).optional(),
    }).strict(),
    effect: 'write',
    available: colorThere,
    run: (on, args) => {
      mustHave(on, args.color);
      const doc = docOf(on), parts = args.parts ?? 'fill';
      const picks = args.shapes ? (() => { const f = picksOf(doc, args.shapes); if (f.missing) throw new Error(`No shape "${f.missing}" in a vector layer of this document.`); return f.picks; })()
        : args.layers ? [] : objectPicks(on.doc);
      const textIds = args.layers ?? (!picks.length && doc.activeLayerId ? [doc.activeLayerId] : []);
      for (const id of textIds) if (doc.layers.find((l) => l.id === id)?.type !== 'text') throw new Error(`Layer "${id}" is not a text layer: name vector shapes in \`shapes\`.`);
      if (!picks.length && !textIds.length) throw new Error('Nothing to bind: name `shapes` or text `layers`, or pick objects first.');
      // The UI's helper: locked and hidden layers are left alone; `bound` counts only the objects that changed.
      const textPicks = textIds.map((id) => ({ layerId: id, ids: [id] }));
      let next = doc;
      if (parts !== 'stroke') next = bindSelectionGlobalColor(next, picks, args.color, 'fill');
      if (parts !== 'fill') next = bindSelectionGlobalColor(next, picks, args.color, 'stroke');
      if (textPicks.length) next = bindSelectionGlobalColor(next, textPicks, args.color, 'text');
      const json = (d: typeof doc, layerId: string, id: string) => {
        const l = d.layers.find((x) => x.id === layerId);
        return JSON.stringify(l?.type === 'vector' ? l.shapes.find((sh) => sh.id === id) : l);
      };
      const bound = [...picks, ...textPicks].reduce((n, p) => n + p.ids.filter((id) => json(doc, p.layerId, id) !== json(next, p.layerId, id)).length, 0);
      if (bound) mutateDoc(on.session, on.doc, () => next);
      return { bound };
    },
  }),
];
