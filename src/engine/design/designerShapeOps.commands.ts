import { z } from 'zod';
import type { Availability, CommandContext } from '../commands/types';
import type { VectorShape } from '../types';
import { patchLayer } from './actions';
import { applyClipMask } from './clipMask';
import { tidyClips } from './clipGeometry';
import { layerOfShapes, picksOf, uneditablePicks } from './commandPicks';
import { docCommand, docOf, hasTarget } from './commandKit';
import { createLiveBoolean, expandLiveBoolean, releaseLiveBoolean, setLiveBooleanOp, type LiveBoolOp } from './liveBoolean';
import { setObjectPicks } from './objectSelection';
import { divideObjectsBelow, isFillable } from './shapeBoolean';

/*
 * The Object menu's Boolean and Clipping items the agent was missing, as commands (ADR 0030 parity): invert a clipping mask, divide the objects
 * below a shape, and the live (non-destructive) booleans: create, switch op, expand, release. Same engine functions as ObjectContextMenu
 * (clipMask.ts, shapeBoolean.ts, liveBoolean.ts); each sets the same object pick the menu leaves. Auto-discovered by commands/index.ts.
 */

const shapeId = z.string().min(1).max(80);
const OPS = ['union', 'subtract', 'intersect', 'exclude'] as const;
const op = z.enum(OPS);

function shapesThere(ctx: CommandContext, args?: { shapes?: readonly string[]; shape?: string }): Availability {
  const t = hasTarget(ctx);
  if (t !== true) return t;
  const named = args?.shapes ?? (args?.shape ? [args.shape] : []);
  if (!named.length) return true;
  const { missing } = picksOf(docOf(ctx.on), named);
  return missing ? `No shape "${missing}" in a vector layer of this document.` : true;
}

/** The one shape a live-boolean call names, its layer and its layer's shapes; throws the reason it cannot be edited. */
function liveShape(on: Parameters<typeof docOf>[0], id: string) {
  const found = layerOfShapes(docOf(on), [id]);
  if (typeof found === 'string') throw new Error(found);
  const shape = found.shapes[0];
  if (!shape.liveBoolean) throw new Error(`Shape "${id}" is not a live boolean.`);
  return { layer: found.layer, shape };
}

export const commands = [
  docCommand({
    id: 'designer.shape.invert_clip',
    title: 'Invert clipping mask',
    description: 'Inverts the clipping mask of the named shapes (a clip shape or a shape it clips; ONE vector layer): what was visible is hidden and the reverse, as Object > Clipping > Invert clipping. Side effect: the shapes become the picked objects. One undo step. Returns {picked}.',
    args: z.object({ shapes: z.array(shapeId).min(1).max(500) }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const doc = docOf(on), { picks, missing } = picksOf(doc, args.shapes);
      if (missing) throw new Error(`No shape "${missing}" in a vector layer of this document.`);
      const why0 = uneditablePicks(doc, picks);
      if (why0) throw new Error(why0);
      if (!picks.some((p) => doc.layers.find((l) => l.id === p.layerId && l.type === 'vector' && l.shapes.some((s) => p.ids.includes(s.id) && (s.clipBy || s.isClip))))) {
        throw new Error('None of those shapes is clipped or a clipping mask.');
      }
      setObjectPicks(on.doc, picks);
      const why = applyClipMask(on.session, on.doc, 'invert');
      if (why) throw new Error(why);
      return { picked: picks.flatMap((p) => p.ids) };
    },
  }),
  docCommand({
    id: 'designer.shape.divide_below',
    title: 'Divide objects below',
    description: 'Uses ONE closed shape as a cutter: every fillable shape below it in the same vector layer is split along its outline into the part inside and the part outside, as Object > Boolean > Divide objects below. Side effect: the new pieces become the picked objects. One undo step. Returns {picked}.',
    args: z.object({ shape: shapeId }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const found = layerOfShapes(docOf(on), [args.shape]);
      if (typeof found === 'string') throw new Error(found);
      if (!isFillable(found.shapes[0])) throw new Error('The top shape must be a closed fillable shape.');
      const res = divideObjectsBelow(found.layer.shapes, args.shape);
      if (typeof res === 'string') throw new Error(res);
      patchLayer(on.session, on.doc, found.layer.id, { shapes: tidyClips(res.shapes) });
      setObjectPicks(on.doc, [{ layerId: found.layer.id, ids: res.createdIds }]);
      return { picked: res.createdIds };
    },
  }),
  docCommand({
    id: 'designer.shape.live_create',
    title: 'Live boolean',
    description: 'Combines two or more fillable shapes of ONE vector layer into a live boolean: the outline of `op` (union, subtract, intersect, exclude) that keeps its source shapes and can be switched, expanded or released later. The result replaces the sources at the first one\'s place in the stack. Side effect: the result becomes the picked object. One undo step. Returns {shape} (its id).',
    args: z.object({ shapes: z.array(shapeId).min(2).max(500), op }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const found = layerOfShapes(docOf(on), args.shapes);
      if (typeof found === 'string') throw new Error(found);
      if (found.shapes.filter(isFillable).length < 2) throw new Error('Name two or more closed fillable shapes.');
      const res = createLiveBoolean(args.op as LiveBoolOp, found.shapes);
      if (typeof res === 'string') throw new Error(res);
      const set = new Set(args.shapes), idx = found.layer.shapes.findIndex((s) => set.has(s.id));
      const next = found.layer.shapes.filter((s) => !set.has(s.id));
      next.splice(Math.max(0, idx), 0, res);
      patchLayer(on.session, on.doc, found.layer.id, { shapes: tidyClips(next) });
      setObjectPicks(on.doc, [{ layerId: found.layer.id, ids: [res.id] }]);
      return { shape: res.id };
    },
  }),
  docCommand({
    id: 'designer.shape.live_set_op',
    title: 'Switch live boolean',
    description: 'Changes the operation of a live boolean (union, subtract, intersect, exclude) and recomputes its outline from the same sources. One undo step. Returns {shape, op}.',
    args: z.object({ shape: shapeId, op }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const { layer, shape } = liveShape(on, args.shape);
      const res = setLiveBooleanOp(shape, args.op as LiveBoolOp);
      if (typeof res === 'string') throw new Error(res);
      patchLayer(on.session, on.doc, layer.id, { shapes: layer.shapes.map((s) => (s.id === shape.id ? res : s)) });
      return { shape: shape.id, op: args.op };
    },
  }),
  docCommand({
    id: 'designer.shape.live_expand',
    title: 'Expand live boolean',
    description: 'Bakes a live boolean into a plain path: its current outline stays, the sources and the live link are dropped. One undo step. Returns {shape}.',
    args: z.object({ shape: shapeId }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const { layer, shape } = liveShape(on, args.shape);
      patchLayer(on.session, on.doc, layer.id, { shapes: layer.shapes.map((s) => (s.id === shape.id ? expandLiveBoolean(s) : s)) });
      return { shape: shape.id };
    },
  }),
  docCommand({
    id: 'designer.shape.live_release',
    title: 'Release live boolean',
    description: 'Replaces a live boolean with its original source shapes, at their current geometry. Side effect: the released shapes become the picked objects. One undo step. Returns {picked} (the source shape ids).',
    args: z.object({ shape: shapeId }).strict(),
    effect: 'write',
    available: shapesThere,
    run: (on, args) => {
      const { layer, shape } = liveShape(on, args.shape);
      const idx = layer.shapes.findIndex((s) => s.id === shape.id);
      const released: VectorShape[] = releaseLiveBoolean(shape);
      const next = [...layer.shapes];
      next.splice(idx, 1, ...released);
      patchLayer(on.session, on.doc, layer.id, { shapes: next });
      const ids = released.map((s) => s.id);
      setObjectPicks(on.doc, [{ layerId: layer.id, ids }]);
      return { picked: ids };
    },
  }),
];
