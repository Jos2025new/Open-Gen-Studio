import { z } from 'zod';
import { defineCommand } from '../commands/types';
import type { Availability, CommandContext } from '../commands/types';
import { useStore } from '../../store/store';
import { docCommand, docOf, hasTarget } from './commandKit';
import {
  allPalettes, applyPaletteToDocument, BUILTIN_PALETTES, extractFromDocument, extractFromLayer, paletteToGpl, removePalette, savePalette, updatePalette, userPalettes,
} from './palettes';
import { objectPicks } from './objectSelection';
import { applyPaletteToAsset, extractFromAsset } from './palettesAsset';

/*
 * The Designer's colour palettes as commands (ADR 0030 parity): list, save, update (edit / rename), export, remove, extract colours from a
 * document, a layer or a Library image, and apply a palette to a document, a layer, the picked objects, or a COPY of a Library image. Same engine
 * functions as the Colour popover and the Document menu (palettes.ts, palettesAsset.ts). Auto-discovered by commands/index.ts.
 */

const hex = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, 'Expected a hex color (#RGB or #RRGGBB).').meta({ examples: ['#1e88e5'] });
const colors = z.array(hex).min(1).max(32);
const paletteId = z.string().min(1).max(80);
const count = z.number().int().min(2).max(32).optional();
const none = z.object({}).strict();
const layerRef = z.string().min(1).max(80);

/** The palette an apply call names: by id (built-in or saved) or as a list of colours. */
function colorsOf(args: { palette_id?: string; colors?: string[] }): string[] {
  if (args.colors?.length) return args.colors;
  const p = args.palette_id ? allPalettes().find((x) => x.id === args.palette_id) : undefined;
  if (!p) throw new Error(args.palette_id ? `No palette "${args.palette_id}".` : 'Give palette_id or colors.');
  return p.colors;
}

const paletteGiven = (args?: { palette_id?: string; colors?: string[] }): Availability =>
  args?.palette_id && !args.colors?.length && !allPalettes().some((p) => p.id === args.palette_id) ? `No palette "${args.palette_id}".` : true;

const applySchema = { palette_id: paletteId.optional(), colors: colors.optional() };
const assetThere = (ctx: CommandContext, args?: { asset?: string }): Availability => {
  void ctx;
  return args?.asset && !useStore.getState().assets[args.asset] ? `No asset "${args.asset}".` : true;
};

export const commands = [
  defineCommand({
    id: 'designer.palette.list',
    title: 'List palettes',
    description: 'Lists the built-in and saved colour palettes (saved ones are Library entries); the colour popover shows all of them. Returns {palettes: [{id, name, colors, builtin}]}.',
    args: none,
    effect: 'read',
    needs: [],
    run: () => ({
      palettes: allPalettes().map((p) => ({ id: p.id, name: p.name, colors: p.colors, builtin: BUILTIN_PALETTES.some((b) => b.id === p.id) })),
    }),
  }),
  defineCommand({
    id: 'designer.palette.save',
    title: 'Save palette',
    description: 'Saves a named palette of hex colours (up to 32) to the Library. Returns {id}.',
    args: z.object({ name: z.string().trim().min(1).max(60), colors }).strict(),
    effect: 'write',
    needs: [],
    run: async (_ctx, args) => {
      const p = await savePalette(args.name, args.colors);
      if (!p) throw new Error('The palette needs a name and at least one valid colour.');
      return { id: p.id };
    },
  }),
  defineCommand({
    id: 'designer.palette.update',
    title: 'Edit palette',
    description: 'Overwrites a SAVED palette (a new Library version): its name and/or its colours, in order (duplicates dropped). What the Color panel\'s Edit and Rename do. Returns {id, name, colors}.',
    args: z.object({ palette_id: paletteId, name: z.string().trim().min(1).max(60).optional(), colors: colors.optional() }).strict(),
    effect: 'write',
    needs: [],
    available: (_ctx, args) => (!args?.palette_id || userPalettes().some((p) => p.id === args.palette_id) ? true : BUILTIN_PALETTES.some((p) => p.id === args.palette_id) ? 'Built-in palettes cannot be edited.' : `No palette "${args.palette_id}".`),
    run: async (_ctx, args) => {
      const cur = userPalettes().find((p) => p.id === args.palette_id);
      if (!cur) throw new Error(BUILTIN_PALETTES.some((p) => p.id === args.palette_id) ? 'Built-in palettes cannot be edited.' : `No palette "${args.palette_id}".`);
      const p = await updatePalette(cur.id, args.name ?? cur.name, args.colors ?? cur.colors);
      if (!p) throw new Error('The palette needs a name and at least one valid colour.');
      return p;
    },
  }),
  defineCommand({
    id: 'designer.palette.export',
    title: 'Export palette',
    description: 'A palette (built-in or saved) as the text of a GIMP/Inkscape/Krita .gpl file, as the Color panel\'s Export downloads it. Returns {filename, gpl}.',
    args: z.object({ palette_id: paletteId }).strict(),
    effect: 'read',
    needs: [],
    available: (_ctx, args) => (!args?.palette_id || allPalettes().some((p) => p.id === args.palette_id) ? true : `No palette "${args.palette_id}".`),
    run: (_ctx, args) => {
      const p = allPalettes().find((x) => x.id === args.palette_id);
      if (!p) throw new Error(`No palette "${args.palette_id}".`);
      return { filename: `${p.name.replace(/[^\w.-]+/g, '_') || 'palette'}.gpl`, gpl: paletteToGpl(p) };
    },
  }),
  defineCommand({
    id: 'designer.palette.remove',
    title: 'Remove palette',
    description: 'Deletes a SAVED palette from the Library (the built-in ones cannot be removed). Returns {removed}.',
    args: z.object({ palette_id: paletteId }).strict(),
    effect: 'write',
    needs: [],
    available: (_ctx, args) => {
      if (!args?.palette_id) return true;
      if (BUILTIN_PALETTES.some((p) => p.id === args.palette_id)) return 'Built-in palettes cannot be removed.';
      return allPalettes().some((p) => p.id === args.palette_id) ? true : `No palette "${args.palette_id}".`;
    },
    run: async (_ctx, args) => {
      if (BUILTIN_PALETTES.some((p) => p.id === args.palette_id)) throw new Error('Built-in palettes cannot be removed.');
      if (!allPalettes().some((p) => p.id === args.palette_id)) throw new Error(`No palette "${args.palette_id}".`);
      await removePalette(args.palette_id);
      return { removed: args.palette_id };
    },
  }),
  docCommand({
    id: 'designer.palette.extract',
    title: 'Extract palette',
    description: 'Reads the main colours of the document (vector, text and stroke colours plus raster pixels) or of one raster `layer`. Does not save it: pass the result to designer.palette.save. Returns {colors}.',
    args: z.object({ layer: layerRef.optional(), count }).strict(),
    effect: 'read',
    undo: false,
    run: (on, args) => {
      docOf(on);
      const found = args.layer ? extractFromLayer(on.session, on.doc, args.layer, args.count) : extractFromDocument(on.session, on.doc, args.count);
      return { colors: found };
    },
  }),
  defineCommand({
    id: 'designer.palette.extract_asset',
    title: 'Extract palette from image',
    description: 'Reads the main colours of a Library image. Does not save it: pass the result to designer.palette.save. Returns {colors}.',
    args: z.object({ asset: z.string().min(1).max(80), count }).strict(),
    effect: 'read',
    needs: [],
    available: assetThere,
    run: async (_ctx, args) => ({ colors: await extractFromAsset(args.asset, args.count) }),
  }),
  docCommand({
    id: 'designer.palette.apply',
    title: 'Apply palette',
    description: 'Recolours to the nearest colours of a palette: target "document" (default: every vector, text and stroke colour and raster layer, or only the given `layers`), "layer" (the active layer) or "selection" (the picked shapes, strokes and texts; no pixels). Name the palette with palette_id or give colors. One undo step. Returns {changed}.',
    args: z.object({ ...applySchema, target: z.enum(['document', 'layer', 'selection']).optional(), layers: z.array(layerRef).min(1).max(200).optional() }).strict(),
    effect: 'write',
    available: (ctx, args) => { const t = hasTarget(ctx, args); return t !== true ? t : paletteGiven(args); },
    run: (on, args) => {
      const doc = docOf(on);
      const layers = args.target === 'layer' ? [doc.activeLayerId ?? ''] : args.layers;
      const picks = args.target === 'selection' ? objectPicks(on.doc) : undefined;
      if (picks && !picks.length) throw new Error('Nothing is selected: pick shapes with the Edit tool first.');
      const changed = applyPaletteToDocument(on.session, on.doc, colorsOf(args), layers, picks);
      if (!changed) throw new Error('Nothing changed: the document already uses only those colours.');
      return { changed };
    },
  }),
  defineCommand({
    id: 'designer.palette.apply_asset',
    title: 'Apply palette to image copy',
    description: 'Adds a recoloured COPY of a Library image using a palette (the original is untouched). Name the palette with palette_id or give colors. Returns {asset} (the copy id).',
    args: z.object({ asset: z.string().min(1).max(80), ...applySchema }).strict(),
    effect: 'write',
    needs: [],
    available: (ctx, args) => { const t = assetThere(ctx, args); return t !== true ? t : paletteGiven(args); },
    run: async (_ctx, args) => {
      const asset = await applyPaletteToAsset(args.asset, colorsOf(args));
      if (!asset) throw new Error('The recoloured copy could not be made (the image may already use only those colours).');
      return { asset };
    },
  }),
];
