import { z } from 'zod';
import { docCommand, docOf, layerRef } from './commandKit';
import {
  autoDevelopLayer,
  importDevelopSource,
  initRasterDevelop,
  inspectDevelopLayer,
  resetDevelopLayer,
  updateDevelopSettings,
} from '../color/developEngine';
import { RAW_IMPORT_FORMATS, VIEW_TRANSFORMS } from '../color/developTypes';
import { decodeBase64 } from '../color/profiles';
import { readDevelopUpload } from './developUpload';

/* Non-destructive RAW/EXR/Photo development commands (ADR 0030, T5). Auto-discovered by src/engine/commands/index.ts. */

function resolveMutableLayer(on: { session: string; doc: string }, layer?: string): string {
  const doc = docOf(on);
  const id = layer ?? doc.activeLayerId;
  if (!id) throw new Error('No active layer in this document.');
  const target = doc.layers.find((l) => l.id === id);
  if (target?.locked) throw new Error(`"${target.name}" is locked. Unlock it first.`);
  return id;
}

export const commands = [
  docCommand({
    id: 'designer.develop.import_raw',
    title: 'Import RAW or EXR',
    description: 'Stores immutable RAW/DNG/EXR source by SHA-256 and creates a non-destructively developed 32-bit float layer.',
    args: z.object({
      base64: z.string().min(16).max(20_000_000).optional(),
      upload_id: z.string().regex(/^upl_[A-Za-z0-9_-]{8,64}$/).optional(),
      name: z.string().trim().min(1).max(80).optional(),
      format: z.enum(RAW_IMPORT_FORMATS).optional(),
      exposure_ev: z.number().min(-5).max(5).optional(),
      temperature_k: z.number().min(2000).max(12000).optional(),
      tint: z.number().min(-100).max(100).optional(),
      highlights: z.number().min(-100).max(100).optional(),
      shadows: z.number().min(-100).max(100).optional(),
      contrast: z.number().min(-100).max(100).optional(),
      view_transform: z.enum(VIEW_TRANSFORMS).optional(),
    }).strict(),
    effect: 'write',
    run: async (on, args) => {
      if (Boolean(args.base64) === Boolean(args.upload_id)) {
        throw new Error('Supply exactly one of base64 or upload_id.');
      }
      return importDevelopSource(on.session, on.doc, args.upload_id ? await readDevelopUpload(args.upload_id) : decodeBase64(args.base64!), {
        ...(args.name ? { name: args.name } : {}),
        ...(args.format ? { format: args.format } : {}),
        settings: {
          ...(args.exposure_ev !== undefined ? { exposureEv: args.exposure_ev } : {}),
          ...(args.temperature_k !== undefined ? { temperatureK: args.temperature_k } : {}),
          ...(args.tint !== undefined ? { tint: args.tint } : {}),
          ...(args.highlights !== undefined ? { highlights: args.highlights } : {}),
          ...(args.shadows !== undefined ? { shadows: args.shadows } : {}),
          ...(args.contrast !== undefined ? { contrast: args.contrast } : {}),
          ...(args.view_transform !== undefined ? { viewTransform: args.view_transform } : {}),
        },
      });
    },
  }),
  docCommand({
    id: 'designer.develop.enable',
    title: 'Enable Photo Develop on raster layer',
    description: 'Persists the original pixels of a raster layer and enables non-destructive Photo Develop in one Undo step.',
    args: z.object({ layer: layerRef.optional() }).strict(),
    effect: 'write',
    run: (on, args) => initRasterDevelop(on.session, on.doc, resolveMutableLayer(on, args.layer), { recordHistory: true }),
  }),
  docCommand({
    id: 'designer.develop.auto',
    title: 'Auto-Develop photo layer',
    description: 'Runs local ($0) one-click Auto-Develop on a raster layer, reversible in a single Undo step.',
    args: z.object({ layer: layerRef.optional() }).strict(),
    effect: 'write',
    run: (on, args) => autoDevelopLayer(on.session, on.doc, resolveMutableLayer(on, args.layer)),
  }),
  docCommand({
    id: 'designer.develop.reset',
    title: 'Reset develop adjustments',
    description: 'Resets exposure, white balance, highlights, shadows, contrast, and view transform to neutral in one Undo step.',
    args: z.object({ layer: layerRef.optional() }).strict(),
    effect: 'write',
    run: (on, args) => resetDevelopLayer(on.session, on.doc, resolveMutableLayer(on, args.layer)),
  }),
  docCommand({
    id: 'designer.develop.inspect',
    title: 'Inspect RAW/EXR develop settings',
    description: 'Reads the versioned development settings, immutable sourceHash, and view transform of a RAW/EXR layer.',
    args: z.object({ layer: layerRef }).strict(),
    effect: 'read',
    undo: false,
    run: (on, args) => inspectDevelopLayer(docOf(on), args.layer),
  }),
  docCommand({
    id: 'designer.develop.set',
    title: 'Update RAW/EXR develop settings',
    description: 'Non-destructively updates exposure (EV), white balance, highlights, shadows, contrast, or view transform (Standard/AgX/ACES).',
    args: z.object({
      layer: layerRef,
      exposure_ev: z.number().min(-5).max(5).optional(),
      temperature_k: z.number().min(2000).max(12000).optional(),
      tint: z.number().min(-100).max(100).optional(),
      highlights: z.number().min(-100).max(100).optional(),
      shadows: z.number().min(-100).max(100).optional(),
      contrast: z.number().min(-100).max(100).optional(),
      view_transform: z.enum(VIEW_TRANSFORMS).optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => updateDevelopSettings(on.session, on.doc, resolveMutableLayer(on, args.layer), {
      ...(args.exposure_ev !== undefined ? { exposureEv: args.exposure_ev } : {}),
      ...(args.temperature_k !== undefined ? { temperatureK: args.temperature_k } : {}),
      ...(args.tint !== undefined ? { tint: args.tint } : {}),
      ...(args.highlights !== undefined ? { highlights: args.highlights } : {}),
      ...(args.shadows !== undefined ? { shadows: args.shadows } : {}),
      ...(args.contrast !== undefined ? { contrast: args.contrast } : {}),
      ...(args.view_transform !== undefined ? { viewTransform: args.view_transform } : {}),
    }, { recordHistory: true }),
  }),
];
