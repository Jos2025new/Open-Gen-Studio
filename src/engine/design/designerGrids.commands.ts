import { z } from 'zod';
import type { Availability, CommandContext } from '../commands/types';
import { docCommand, docOf, hasTarget } from './commandKit';
import { picksOf } from './commandPicks';
import { shapeBox, touch, unionBox } from './doc';
import { mutateDoc } from './docActions';
import { GUIDES_LOCKED, guidesLocked } from './guides';
import { addLayoutGrid, guidesFromBox, removeLayoutGrid, setDocGrid, setGuideColor, type GuideEdges } from './layoutGrid';
import { clampGrid, GRID_MAX, GRID_MIN } from './snap';

/*
 * Layout grids (columns and rows), the document grid, the guide color and guides from an object, as commands (ADR 0030 parity): the
 * Guides & rulers card and the object menu's "Guides from selection". Same engine functions (layoutGrid.ts); one undo step each.
 * Lock guides stops the guide edits, as for the other guide commands. Auto-discovered by commands/index.ts.
 */

const gridId = z.string().min(1).max(80);
const color = z.string().trim().min(1).max(40);
const spec = {
  kind: z.enum(['columns', 'rows']),
  count: z.number().int().min(1).max(64),
  gutter: z.number().finite().min(0).max(10_000),
  margin: z.number().finite().min(0).max(10_000),
};
const LOCKED = `${GUIDES_LOCKED}: turn off Lock guides (Guides & rulers) first.`;
const mustUnlock = () => { if (guidesLocked()) throw new Error(LOCKED); };

const gridThere = (ctx: CommandContext, args?: { id?: string }): Availability => {
  const t = hasTarget(ctx);
  if (t !== true || !args?.id) return t;
  return docOf(ctx.on).layoutGrids?.some((g) => g.id === args.id) ? true : `No layout grid "${args.id}" (see designer.grid.layout_list).`;
};

export const commands = [
  docCommand({
    id: 'designer.grid.layout_list',
    title: 'List layout grids',
    description: 'Lists the layout grids (columns / rows) of the document: {id, kind, count, gutter, margin, color, visible}, and the document grid {size, visible, color} when set.',
    args: z.object({}).strict(),
    effect: 'read',
    undo: false,
    run: (on) => ({ layoutGrids: docOf(on).layoutGrids ?? [], grid: docOf(on).grid ?? null }),
  }),
  docCommand({
    id: 'designer.grid.layout_add',
    title: 'Add layout grid',
    description: 'Adds a layout grid on every page: `kind` columns or rows, `count` (1-64), `gutter` and `margin` in page px, optional `color` and `visible`, like "+ Columns" / "+ Rows". One undo step. Returns the grid {id, ...}.',
    args: z.object({ ...spec, color: color.optional(), visible: z.boolean().optional() }).strict(),
    effect: 'write',
    run: (on, args) => {
      let made: unknown;
      mutateDoc(on.session, on.doc, (d) => { const r = addLayoutGrid(d, args); made = r.grid; return r.doc; });
      return made;
    },
  }),
  docCommand({
    id: 'designer.grid.layout_update',
    title: 'Edit layout grid',
    description: 'Changes fields of a layout grid by id (`kind`, `count`, `gutter`, `margin`, `color`, `visible`); fields not given stay. One undo step. Returns the grid.',
    args: z.object({ id: gridId, kind: spec.kind.optional(), count: spec.count.optional(), gutter: spec.gutter.optional(), margin: spec.margin.optional(), color: color.optional(), visible: z.boolean().optional() }).strict(),
    effect: 'write',
    available: gridThere,
    run: (on, args) => {
      if (!docOf(on).layoutGrids?.some((g) => g.id === args.id)) throw new Error(`No layout grid "${args.id}".`);
      const { id, ...patch } = args;
      mutateDoc(on.session, on.doc, (d) => touch({ ...d, layoutGrids: (d.layoutGrids ?? []).map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
      return docOf(on).layoutGrids!.find((g) => g.id === id);
    },
  }),
  docCommand({
    id: 'designer.grid.layout_remove',
    title: 'Remove layout grid',
    description: 'Removes a layout grid by id, like its Remove button. One undo step. Returns {removed}.',
    args: z.object({ id: gridId }).strict(),
    effect: 'write',
    available: gridThere,
    run: (on, args) => {
      if (!docOf(on).layoutGrids?.some((g) => g.id === args.id)) throw new Error(`No layout grid "${args.id}".`);
      mutateDoc(on.session, on.doc, (d) => removeLayoutGrid(d, args.id));
      return { removed: args.id };
    },
  }),
  docCommand({
    id: 'designer.grid.doc_set',
    title: 'Document grid',
    description: `Sets the grid saved IN the document: \`size\` (${GRID_MIN}-${GRID_MAX} page px), \`visible\` and \`color\`; \`reset\` true removes it. It only supplies the spacing and the drawing: snapping to the grid stays the user's own toggle (designer.grid.set). One undo step. Returns {grid}.`,
    args: z.object({ size: z.number().finite().min(GRID_MIN).max(GRID_MAX).optional(), visible: z.boolean().optional(), color: color.optional(), reset: z.boolean().optional() }).strict(),
    effect: 'write',
    run: (on, args) => {
      const { reset, size, ...rest } = args;
      mutateDoc(on.session, on.doc, (d) => (reset ? touch({ ...d, grid: undefined }) : setDocGrid(d, { ...rest, ...(size !== undefined ? { size: clampGrid(size) } : {}) })));
      return { grid: docOf(on).grid ?? null };
    },
  }),
  docCommand({
    id: 'designer.guide.set_color',
    title: 'Guide color',
    description: 'Sets the color the ruler guides are drawn in (CSS color); omit `color` for the default. Respects Lock guides. One undo step. Returns {color}.',
    args: z.object({ color: color.optional() }).strict(),
    effect: 'write',
    available: (ctx) => { const t = hasTarget(ctx); return t !== true ? t : guidesLocked() ? LOCKED : true; },
    run: (on, args) => {
      mustUnlock();
      mutateDoc(on.session, on.doc, (d) => setGuideColor(d, args.color));
      return { color: docOf(on).guides?.color ?? null };
    },
  }),
  docCommand({
    id: 'designer.guide.from_object',
    title: 'Guides from object',
    description: 'Adds ruler guides on the edges (`edges`: left, right, top, bottom, centerX, centerY; default the four sides) of the box around the named vector shapes, skipping guides already there, like "Guides from selection". Respects Lock guides. One undo step. Returns {x, y} (all guides).',
    args: z.object({ shapes: z.array(z.string().min(1).max(80)).min(1).max(500), edges: z.array(z.enum(['left', 'right', 'top', 'bottom', 'centerX', 'centerY'])).min(1).max(6).optional() }).strict(),
    effect: 'write',
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true) return t;
      if (guidesLocked()) return LOCKED;
      const { missing } = args?.shapes ? picksOf(docOf(ctx.on), args.shapes) : {};
      return missing ? `No shape "${missing}" in a vector layer of this document.` : true;
    },
    run: (on, args) => {
      mustUnlock();
      const doc = docOf(on), { picks, missing } = picksOf(doc, args.shapes);
      if (missing) throw new Error(`No shape "${missing}" in a vector layer of this document.`);
      const boxes = picks.flatMap((p) => { const l = doc.layers.find((x) => x.id === p.layerId); return l?.type === 'vector' ? l.shapes.filter((s) => p.ids.includes(s.id)).map(shapeBox) : []; });
      const box = unionBox(boxes);
      if (!box) throw new Error('Those shapes have no box.');
      const edges: GuideEdges | undefined = args.edges ? Object.fromEntries(args.edges.map((e) => [e, true])) : undefined;
      mutateDoc(on.session, on.doc, (d) => guidesFromBox(d, box, edges));
      return { x: docOf(on).guides?.x ?? [], y: docOf(on).guides?.y ?? [] };
    },
  }),
];
