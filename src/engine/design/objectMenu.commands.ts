import { z } from 'zod';
import { docCommand, docOf, hasTarget } from './commandKit';
import { copyObjects, copyStyle, duplicateObjects, pasteObjects, pasteStyle, hasCopiedStyle, hasObjectClipboard } from './objectClipboard';
import { objectPicks } from './objectSelection';
import { replaceWithAsset, savePicksAsAsset } from './objectMenuActions';

/* The object menu (right-click on a picked shape) as commands (ADR 0030): copy and paste objects and properties, replace with a Library image, save as an asset. Auto-discovered by commands/index.ts. */

const none = z.object({}).strict();
const picked = (ctx: Parameters<typeof hasTarget>[0]) => {
  const t = hasTarget(ctx);
  return t !== true ? t : objectPicks(ctx.on.doc ?? '').length ? true : 'Pick the shapes first (designer.object.pick).';
};

export const commands = [
  docCommand({
    id: 'designer.object.copy',
    title: 'Copy object',
    description: 'Copies the picked shapes into the object clipboard. Returns {copied}.',
    args: none,
    effect: 'write',
    undo: false,
    available: picked,
    run: (on) => {
      if (copyObjects(on.session, on.doc) === null) throw new Error('Pick vector shapes to copy.');
      return { copied: true };
    },
  }),
  docCommand({
    id: 'designer.object.paste',
    title: 'Paste object',
    description: 'Pastes the copied shapes into the active vector layer: offset 12 px per paste, or at the same place with inPlace. Returns {shapes} (the new ids).',
    args: z.object({ inPlace: z.boolean().optional() }).strict(),
    effect: 'write',
    available: (ctx) => { const t = hasTarget(ctx); return t !== true ? t : hasObjectClipboard() ? true : 'Copy an object first.'; },
    run: (on, args) => {
      const shapes = pasteObjects(on.session, on.doc, { inPlace: args.inPlace });
      if (!shapes) throw new Error('Nothing copied to paste.');
      return { shapes };
    },
  }),
  docCommand({
    id: 'designer.object.duplicate',
    title: 'Duplicate object',
    description: 'Duplicates the picked shapes in their layers, 12 px off or repeating the last duplicate move. Returns {shapes} (the new ids, now picked).',
    args: none,
    effect: 'write',
    available: picked,
    run: (on) => {
      const shapes = duplicateObjects(on.session, on.doc);
      if (!shapes) throw new Error('No unlocked vector shape is picked.');
      return { shapes };
    },
  }),
  docCommand({
    id: 'designer.object.copy_style',
    title: 'Copy properties',
    description: 'Remembers the look of the first picked shape: fill, stroke, blur, dash.',
    args: none,
    effect: 'write',
    undo: false,
    available: picked,
    run: (on) => {
      if (!copyStyle(on.session, on.doc)) throw new Error('Pick a vector shape to copy its properties.');
      return { copied: true };
    },
  }),
  docCommand({
    id: 'designer.object.paste_style',
    title: 'Paste properties',
    description: 'Gives every picked shape or active text layer the copied look (all, or only its fill, stroke, effects, or text style), in one undo step. Returns {changed}.',
    args: z.object({ part: z.enum(['all', 'fill', 'stroke', 'effects', 'text']).optional() }).strict(),
    effect: 'write',
    available: (ctx) => { const t = picked(ctx); return t !== true ? t : hasCopiedStyle() ? true : 'Copy properties first.'; },
    run: (on, args) => {
      const changed = pasteStyle(on.session, on.doc, args.part);
      if (!changed) throw new Error('No unlocked vector shape is picked.');
      return { changed };
    },
  }),
  docCommand({
    id: 'designer.object.replace',
    title: 'Change object',
    description: 'Replaces the picked shapes with a Library image placed in their bounding box. Returns {layer}.',
    args: z.object({ asset: z.string().min(1).max(80) }).strict(),
    effect: 'write',
    available: picked,
    run: async (on, args) => {
      docOf(on);
      const layer = await replaceWithAsset(on.session, on.doc, args.asset);
      if (!layer) throw new Error('The object could not be replaced.');
      return { layer };
    },
  }),
  docCommand({
    id: 'designer.object.save_asset',
    title: 'Save object to Assets',
    description: 'Saves the picked shapes as a transparent image in the Library. Returns {asset}.',
    args: none,
    effect: 'write',
    undo: false,
    available: picked,
    run: async (on) => {
      const asset = await savePicksAsAsset(on.session, on.doc);
      if (!asset) throw new Error('The object could not be saved.');
      return { asset };
    },
  }),
];
