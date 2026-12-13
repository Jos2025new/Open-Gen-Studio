import { z } from 'zod';
import { docCommand, docOf, hasTarget } from './commandKit';
import { sessionDocs } from './docActions';
import { cutDocument, knifeCut } from './knifeCut';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { builderModel, applyBuilder, faceAt, applyBoolean } from './shapeBuilder';
import { builderSetOf, MASKS_LEFT_OUT, pickedMasks } from './shapeBuilderSet';
import { BOOL_OPS } from './shapeBoolean';
import type { DesignDoc } from '../types';
import type { Availability, CommandContext } from '../commands/types';

/*
 * The Designer's shape tools as commands (ADR 0030 parity): path booleans, the Shape Builder, and the Knife on shapes and on the
 * document. They take shape ids and page points instead of a pick and a drag, set the same object picks the interface leaves, and
 * call the same engine functions (shapeBuilder.ts, knifeCut.ts). Auto-discovered by commands/index.ts.
 */

const shapeId = z.string().min(1).max(80);
const point = z.object({ x: z.number().finite(), y: z.number().finite() }).strict();
const xy = (ps: readonly { x: number; y: number }[]): [number, number][] => ps.map((p) => [p.x, p.y]);
const ids = z.array(shapeId).min(2).max(500);

/** The picks for shape ids of vector layers; the first id that is not there comes back as `missing`. */
function picksOf(doc: DesignDoc, shapes: readonly string[]): { picks: ObjectPick[]; missing?: string } {
  const picks: ObjectPick[] = [];
  for (const l of doc.layers) {
    if (l.type !== 'vector') continue;
    const mine = l.shapes.filter((s) => shapes.includes(s.id)).map((s) => s.id);
    if (mine.length) picks.push({ layerId: l.id, ids: mine });
  }
  const found = new Set(picks.flatMap((p) => p.ids));
  return { picks, missing: shapes.find((id) => !found.has(id)) };
}

/** The document exists and every named shape is in one of its vector layers. */
function shapesAvailable(ctx: CommandContext, args?: { shapes?: readonly string[] }): Availability {
  const t = hasTarget(ctx);
  if (t !== true) return t;
  if (!args?.shapes?.length) return true;
  const { missing } = picksOf(docOf(ctx.on), args.shapes);
  return missing ? `No shape "${missing}" in a vector layer of this document.` : true;
}

export const commands = [
  docCommand({
    id: 'designer.shape.boolean',
    title: 'Combine shapes',
    description: `Combines shapes of ONE vector layer: ${BOOL_OPS.map((o) => `${o.op} (${o.tip})`).join('; ')}. Side effect: the result becomes the picked shapes (the global pick is replaced), so clip/copy/group commands that follow act on it. The results replace the inputs. Returns {picked} (ids of the resulting shapes).`,
    args: z.object({ shapes: ids, op: z.enum(BOOL_OPS.map((o) => o.op) as [string, ...string[]]) }).strict(),
    effect: 'write',
    available: shapesAvailable,
    run: (on, args) => {
      const doc = docOf(on), { picks, missing } = picksOf(doc, args.shapes);
      if (missing) throw new Error(`No shape "${missing}" in a vector layer of this document.`);
      setObjectPicks(on.doc, picks);
      const why = applyBoolean(on.session, on.doc, args.op as Parameters<typeof applyBoolean>[2]);
      if (why) throw new Error(why);
      return { picked: objectPicks(on.doc).flatMap((p) => p.ids), ...(pickedMasks(doc, picks) ? { skipped: MASKS_LEFT_OUT } : {}) };
    },
  }),
  docCommand({
    id: 'designer.shape.build',
    title: 'Shape Builder',
    description: 'Shape Builder on the given shapes (any vector layers): the overlapping regions are the faces. "merge" joins the regions under the given page points {x, y} into one new shape (colored by `color`: top or bottom shape under the first point, or current fill); "delete" removes them. Untouched parts of each shape stay. Side effect: the result becomes the picked shapes. Returns {faces} (regions touched) and {picked}.',
    args: z.object({
      shapes: ids,
      points: z.array(point).min(1).max(100),
      mode: z.enum(['merge', 'delete']),
      color: z.enum(['top', 'bottom', 'current']).optional(),
    }).strict(),
    effect: 'write',
    available: shapesAvailable,
    run: (on, args) => {
      const doc = docOf(on), set = builderSetOf(doc, args.shapes), masks = pickedMasks(doc, picksOf(doc, args.shapes).picks);
      if (!set || set.shapes.length < 2) throw new Error(masks ? MASKS_LEFT_OUT : 'Name two or more shapes in unlocked, visible vector layers.');
      const model = builderModel(set.shapes);
      if (!model.faces) throw new Error('These shapes are too complex for the Shape Builder.');
      const touched = [...new Set(xy(args.points).map((p) => faceAt(model, p)).filter((i) => i >= 0))];
      if (!touched.length) throw new Error('None of the points is inside a region of the shapes.');
      const report: { why?: string } = {};
      if (!applyBuilder(on.session, on.doc, set.ids, touched, args.mode, touched[0], args.color ?? 'top', report)) throw new Error(report.why ?? 'Nothing changed: merging a whole single shape, or nothing under the points.');
      return { faces: touched.length, picked: objectPicks(on.doc).flatMap((p) => p.ids), ...(masks ? { skipped: MASKS_LEFT_OUT } : {}) };
    },
  }),
  docCommand({
    id: 'designer.knife.cut_shapes',
    title: 'Knife: cut shapes',
    description: 'Cuts vector shapes along a polyline of page points {x, y} (at least 2). Cuts the given `shapes`, or every shape of the active vector layer when none are named. Side effect: the cut pieces become the picked shapes (the global pick is replaced; the given shapes are picked before cutting). Returns {cut} (shapes cut) and {picked}. Clipping masks are never cut ({skipped} says so); pieces of a clipped shape stay clipped.',
    args: z.object({ line: z.array(point).min(2).max(200), shapes: z.array(shapeId).min(1).max(500).optional() }).strict(),
    effect: 'write',
    available: shapesAvailable,
    run: (on, args) => {
      const doc = docOf(on), { picks, missing } = args.shapes ? picksOf(doc, args.shapes) : { picks: [], missing: undefined };
      if (missing) throw new Error(`No shape "${missing}" in a vector layer of this document.`);
      setObjectPicks(on.doc, picks);
      const report: { skipped?: string } = {}, cut = knifeCut(on.session, on.doc, xy(args.line), report);
      if (!cut) throw new Error(report.skipped ?? 'The line does not cross any shape that can be cut.');
      return { cut, picked: objectPicks(on.doc).flatMap((p) => p.ids), ...report };
    },
  }),
  docCommand({
    id: 'designer.knife.cut_document',
    title: 'Knife: cut document',
    description: 'Splits the document along a vertical (axis "x") or horizontal (axis "y") line at `at` page px into two NEW documents (left/right or top/bottom). The original is not changed. Returns {docs} (the two new ids).',
    args: z.object({ axis: z.enum(['x', 'y']), at: z.number().finite() }).strict(),
    effect: 'write',
    undo: false,
    available: (ctx, args) => {
      const t = hasTarget(ctx);
      if (t !== true || args?.at === undefined) return t;
      const doc = docOf(ctx.on), size = (args.axis ?? 'x') === 'x' ? doc.width : doc.height, k = Math.round(args.at);
      return k >= 1 && k <= size - 1 ? true : 'The line must cross the page to split it.';
    },
    run: async (on, args) => {
      const before = new Set(sessionDocs(on.session).map((d) => d.id));
      const why = await cutDocument(on.session, on.doc, args.axis, args.at);
      if (why) throw new Error(why);
      return { docs: sessionDocs(on.session).map((d) => d.id).filter((id) => !before.has(id)) };
    },
  }),
];
