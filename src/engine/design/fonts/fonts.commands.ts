import { z } from 'zod';
import { addTextLayer } from '../actions';
import { docCommand, docOf, hasTarget } from '../commandKit';
import { activePageOf } from '../pages';
import { createDefaultFontProject, DEFAULT_FONT_PARAMS } from './glyphModel';
import { installParametricFontToOgs } from './fontExport';

export const commands = [
  docCommand({
    id: 'designer.font.create_parametric',
    title: 'Create parametric font',
    description: 'Generates a custom parametric OpenType (.otf) font from global axes (weight, width, slant, xHeight, contrast, roundness, serifSize, tracking, monospace), installs it in OGS, and optionally inserts a sample text layer. Returns {fontId, family, bytes, textLayerId?}.',
    args: z.object({
      familyName: z.string().trim().min(1).max(60),
      styleName: z.string().trim().min(1).max(32).optional(),
      weight: z.number().min(24).max(140).optional(),
      width: z.number().min(0.6).max(1.5).optional(),
      slant: z.number().min(-20).max(20).optional(),
      xHeight: z.number().min(0.75).max(1.25).optional(),
      contrast: z.number().min(0).max(0.75).optional(),
      roundness: z.number().min(0).max(1).optional(),
      serifSize: z.number().min(0).max(1).optional(),
      tracking: z.number().min(-60).max(140).optional(),
      monospace: z.boolean().optional(),
      opticalOvershoot: z.boolean().optional(),
      saveToLibrary: z.boolean().optional(),
      sampleText: z.string().max(200).optional(),
    }).strict(),
    effect: 'write',
    available: (ctx) => hasTarget(ctx),
    run: async (on, args) => {
      const project = createDefaultFontProject(args.familyName);
      if (args.styleName) project.styleName = args.styleName;
      project.params = {
        ...DEFAULT_FONT_PARAMS,
        ...(args.weight !== undefined ? { weight: args.weight } : {}),
        ...(args.width !== undefined ? { width: args.width } : {}),
        ...(args.slant !== undefined ? { slant: args.slant } : {}),
        ...(args.xHeight !== undefined ? { xHeight: args.xHeight } : {}),
        ...(args.contrast !== undefined ? { contrast: args.contrast } : {}),
        ...(args.roundness !== undefined ? { roundness: args.roundness } : {}),
        ...(args.serifSize !== undefined ? { serifSize: args.serifSize } : {}),
        ...(args.tracking !== undefined ? { tracking: args.tracking } : {}),
        ...(args.monospace !== undefined ? { monospace: args.monospace } : {}),
        ...(args.opticalOvershoot !== undefined ? { opticalOvershoot: args.opticalOvershoot } : {}),
      };
      const { font, bytes } = await installParametricFontToOgs(project, on.session, args.saveToLibrary ?? true);
      let textLayerId: string | undefined;
      if (args.sampleText?.trim()) {
        const page = activePageOf(docOf(on));
        const tid = addTextLayer(
          on.session,
          on.doc,
          args.sampleText.trim(),
          { x: Math.round(page.x + page.width * 0.1), y: Math.round(page.y + page.height * 0.4), width: Math.round(page.width * 0.8) },
          { fontFamily: font.family, fontSize: 56, fontWeight: 400, align: 'center' },
          `${font.family} Sample`,
        );
        if (tid) textLayerId = tid;
      }
      return { fontId: font.id, family: font.family, bytes: bytes.length, ...(textLayerId ? { textLayerId } : {}) };
    },
  }),
];
