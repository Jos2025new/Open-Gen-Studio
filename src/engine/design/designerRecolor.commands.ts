import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { docCommand, docOf, layerRef } from './commandKit';
import { allPalettes, savePalette } from './palettes';
import { applyColorMapToDocument, parsePaletteText, previewRecolorMap } from './paletteRecolor';
import { objectPicks } from './objectSelection';

/*
 * Palette import and document recolor as commands (ADR 0030 parity): what the Palettes panel's "Import…" and "Recolor…" do. Same engine
 * functions (paletteRecolor.ts: parsePaletteText, previewRecolorMap, applyColorMapToDocument; palettes.ts: savePalette).
 * Auto-discovered by commands/index.ts.
 */

const hex = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i, 'Expected a hex color (#RGB or #RRGGBB).').meta({ examples: ['#1e88e5'] });
const paletteArgs = { palette_id: z.string().min(1).max(80).optional(), colors: z.array(hex).min(1).max(64).optional() };
const scope = z.enum(['document', 'layers', 'selection']);
const scopeArgs = { scope: scope.optional(), layers: z.array(layerRef).min(1).max(200).optional() };

function paletteOf(args: { palette_id?: string; colors?: string[] }): string[] {
  if (args.colors?.length) return args.colors;
  const p = args.palette_id ? allPalettes().find((x) => x.id === args.palette_id) : undefined;
  if (!p) throw new Error(args.palette_id ? `No palette "${args.palette_id}".` : 'Give palette_id or colors.');
  return p.colors;
}

/** Layer ids and picks a scope stands for: the whole document, the named layers, or the picked objects. */
function scopeOf(docId: string, args: { scope?: string; layers?: string[] }, hasLayer: (id: string) => boolean) {
  const kind = args.scope ?? (args.layers?.length ? 'layers' : 'document');
  if (kind === 'layers') {
    const missing = (args.layers ?? []).find((id) => !hasLayer(id));
    if (!args.layers?.length) throw new Error('Name the layers to recolor in `layers`.');
    if (missing) throw new Error(`No layer "${missing}" in this document.`);
    return { layerIds: args.layers, picks: undefined };
  }
  if (kind === 'selection') {
    const picks = objectPicks(docId);
    if (!picks.length) throw new Error('Pick objects on the canvas first (designer.object.pick).');
    return { layerIds: undefined, picks };
  }
  return { layerIds: undefined, picks: undefined };
}

export const commands = [
  defineCommand({
    id: 'designer.palette.import',
    title: 'Import palette',
    description: 'Reads the TEXT of a palette file (`format`: gpl GIMP palette, json, txt, css or hex/Lospec) and, unless `save` is false, saves it to the Library like the Palettes panel\'s Import… then Save. Returns {name, colors} (the parsed hex list) and {id} when saved.',
    args: z.object({
      content: z.string().min(1).max(200_000),
      format: z.enum(['gpl', 'json', 'txt', 'css', 'hex']),
      name: z.string().trim().min(1).max(60).optional(),
      save: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    needs: [],
    run: async (_ctx, args) => {
      const parsed = parsePaletteText(args.content, `${args.name ?? 'Imported palette'}.${args.format}`);
      if (!parsed.colors.length) throw new Error('No colors found in that palette text.');
      const name = args.name ?? parsed.name;
      if (args.save === false) return { name, colors: parsed.colors };
      const saved = await savePalette(name, parsed.colors.slice(0, 32));
      if (!saved) throw new Error('The palette needs a name and at least one valid colour.');
      return { name, colors: parsed.colors, id: saved.id };
    },
  }),
  docCommand({
    id: 'designer.palette.recolor_preview',
    title: 'Preview recolor',
    description: 'Shows how the colors of the document ("document", background included), of named `layers`, or of the picked objects ("selection") map to the nearest color of a palette (`palette_id` or `colors`). Changes nothing. Returns {map: [{from, to, count}]}; edit `to` and pass the rows to designer.palette.recolor.',
    args: z.object({ ...paletteArgs, ...scopeArgs }).strict(),
    effect: 'read',
    undo: false,
    run: (on, args) => {
      const doc = docOf(on), s = scopeOf(on.doc, args, (id) => doc.layers.some((l) => l.id === id));
      return { map: previewRecolorMap(doc, paletteOf(args), s.layerIds, s.picks) };
    },
  }),
  docCommand({
    id: 'designer.palette.recolor',
    title: 'Recolor',
    description: 'Recolors unlocked, visible layers: the whole document ("document"), named `layers`, or the picked objects ("selection"). Give `map` ([{from, to}] hex pairs, e.g. from recolor_preview) or a palette (`palette_id` or `colors`) to map every color to its nearest. One undo step. Returns {changed} (colors replaced; 0 changes nothing).',
    args: z.object({ ...paletteArgs, ...scopeArgs, map: z.array(z.object({ from: hex, to: hex }).strict()).min(1).max(500).optional() }).strict(),
    effect: 'write',
    run: (on, args) => {
      const doc = docOf(on), s = scopeOf(on.doc, args, (id) => doc.layers.some((l) => l.id === id));
      const map = args.map ?? previewRecolorMap(doc, paletteOf(args), s.layerIds, s.picks);
      return { changed: applyColorMapToDocument(on.session, on.doc, map, s.layerIds, s.picks) };
    },
  }),
];
