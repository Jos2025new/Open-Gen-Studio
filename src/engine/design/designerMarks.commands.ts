import { z } from 'zod';
import type { Availability, CommandContext } from '../commands/types';
import { docCommand, docOf, hasTarget, layerRef } from './commandKit';
import { layerOfShapes, picksOf } from './commandPicks';
import { mutateDoc } from './docActions';
import { clearLayerFadeMask, FADE_MASK_PRESETS, setLayerFadeMask } from './gradientMask';
import { clearPlaceholder, markPlaceholder, type PlaceholderKind } from './placeholders';

/*
 * Template placeholders and layer fade masks as commands (ADR 0030 parity): the "Template placeholder" and "Fade mask" items of the object
 * menu. Same engine functions (placeholders.ts, gradientMask.ts), through mutateDoc: one undo step each. Auto-discovered by commands/index.ts.
 */

const shapeId = z.string().min(1).max(80);

function shapeThere(ctx: CommandContext, args?: { shape?: string }): Availability {
  const t = hasTarget(ctx);
  if (t !== true || !args?.shape) return t;
  const { missing } = picksOf(docOf(ctx.on), [args.shape]);
  return missing ? `No shape "${missing}" in a vector layer of this document.` : true;
}

function unlockedLayer(on: Parameters<typeof docOf>[0], id: string) {
  const layer = docOf(on).layers.find((l) => l.id === id);
  if (!layer) throw new Error(`No layer "${id}" in this document.`);
  if (layer.locked) throw new Error(`The layer "${layer.name}" is locked.`);
  return layer;
}

export const commands = [
  docCommand({
    id: 'designer.template.placeholder_set',
    title: 'Mark template placeholder',
    description: 'Marks a vector shape as a template placeholder: an "image" slot or a "text" slot (optional `label`, and `fit` cover or contain for images), as Object > Template placeholder. The shape stays as it is; the mark is data for templates. One undo step. Returns {shape, kind}.',
    args: z.object({
      shape: shapeId,
      kind: z.string().regex(/^(?:image|text)$/, 'Expected "image" or "text".').meta({ examples: ['image'] }),
      label: z.string().trim().max(80).optional(),
      fit: z.enum(['cover', 'contain']).optional(),
    }).strict(),
    effect: 'write',
    available: shapeThere,
    run: (on, args) => {
      const found = layerOfShapes(docOf(on), [args.shape]);
      if (typeof found === 'string') throw new Error(found);
      mutateDoc(on.session, on.doc, (d) => markPlaceholder(d, found.layer.id, args.shape, args.kind as PlaceholderKind, args.label, args.fit));
      return { shape: args.shape, kind: args.kind };
    },
  }),
  docCommand({
    id: 'designer.template.placeholder_clear',
    title: 'Clear template placeholder',
    description: 'Removes the placeholder mark from a vector shape (the shape is kept), as Object > Template placeholder > Clear placeholder. One undo step. Returns {shape}.',
    args: z.object({ shape: shapeId }).strict(),
    effect: 'write',
    available: shapeThere,
    run: (on, args) => {
      const found = layerOfShapes(docOf(on), [args.shape]);
      if (typeof found === 'string') throw new Error(found);
      if (!found.shapes[0].placeholder) throw new Error(`Shape "${args.shape}" is not a placeholder.`);
      mutateDoc(on.session, on.doc, (d) => clearPlaceholder(d, found.layer.id, args.shape));
      return { shape: args.shape };
    },
  }),
  docCommand({
    id: 'designer.fade_mask.set',
    title: 'Set fade mask',
    description: 'Fades a layer out toward one edge with a linear fade mask: "bottom", "top", "right" or "left" is where it becomes transparent, as Object > Fade mask. Replaces an earlier fade mask. The mask renders and exports (SVG, PDF) with the layer. One undo step. Returns {layer, direction}.',
    args: z.object({ layer: layerRef, direction: z.enum(['bottom', 'top', 'right', 'left']) }).strict(),
    effect: 'write',
    run: (on, args) => {
      unlockedLayer(on, args.layer);
      mutateDoc(on.session, on.doc, (d) => setLayerFadeMask(d, args.layer, FADE_MASK_PRESETS[args.direction]));
      return { layer: args.layer, direction: args.direction };
    },
  }),
  docCommand({
    id: 'designer.fade_mask.clear',
    title: 'Clear fade mask',
    description: 'Removes the fade mask of a layer, as Object > Fade mask > Clear fade mask. One undo step. Returns {layer}.',
    args: z.object({ layer: layerRef }).strict(),
    effect: 'write',
    run: (on, args) => {
      const layer = unlockedLayer(on, args.layer);
      if (!layer.fadeMask) throw new Error(`Layer "${layer.name}" has no fade mask.`);
      mutateDoc(on.session, on.doc, (d) => clearLayerFadeMask(d, args.layer));
      return { layer: args.layer };
    },
  }),
];
