import { z } from 'zod';
import { docCommand, docOf, layerRef } from './commandKit';
import { inspectObjectPaint, listDocObjects, setObjectPaint } from './paintActions';
import { COLOR_MODELS, PAINT_SLOTS } from '../color/paintTypes';
import type { ProfileId } from '../color/types';

/* Per-object paint inspection and exact color updates (ADR 0030, T2). Auto-discovered by src/engine/commands/index.ts. */

const none = z.object({}).strict();
const idRef = z.string().trim().min(1).max(80);
const profileRef = z.string().trim().min(1).max(120);
const hexRef = z.string().refine((v) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v), 'Expected a hex color (#RGB or #RRGGBB).');

const colorValueSchema = z.object({
  model: z.enum(COLOR_MODELS),
  channels: z.array(z.number().finite()).min(3).max(4),
  profile: profileRef.optional(),
}).strict();

export const commands = [
  docCommand({
    id: 'designer.object.list',
    title: 'List paint objects',
    description: 'Lists every addressable text layer, text run, vector shape and gradient stop with stable IDs and managed color recipes.',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => listDocObjects(docOf(on)),
  }),
  docCommand({
    id: 'designer.paint.inspect',
    title: 'Inspect object paint',
    description: 'Reads exact color model, channels, profile, Lab and ICC-derived CMYK for a layer, text run, shape or gradient stop by ID.',
    args: z.object({
      layer: layerRef,
      slot: z.enum(PAINT_SLOTS),
      shape: idRef.optional(),
      run: idRef.optional(),
      stop_id: idRef.optional(),
      stop_index: z.number().int().min(0).max(64).optional(),
      destination_profile: profileRef.optional(),
    }).strict(),
    effect: 'read',
    undo: false,
    run: (on, args) => inspectObjectPaint(
      docOf(on),
      {
        layer: args.layer,
        slot: args.slot,
        ...(args.shape ? { shape: args.shape } : {}),
        ...(args.run ? { run: args.run } : {}),
        ...(args.stop_id ? { stop_id: args.stop_id } : {}),
        ...(args.stop_index !== undefined ? { stop_index: args.stop_index } : {}),
      },
      args.destination_profile as ProfileId | undefined,
    ),
  }),
  docCommand({
    id: 'designer.paint.set',
    title: 'Set object paint',
    description: 'Sets an exact ColorValue (RGB/HSL/Lab/CMYK + profile) or hex on a named text run, fill, stroke or gradient stop by ID.',
    args: z.object({
      layer: layerRef,
      slot: z.enum(PAINT_SLOTS),
      shape: idRef.optional(),
      run: idRef.optional(),
      stop_id: idRef.optional(),
      stop_index: z.number().int().min(0).max(64).optional(),
      color_value: colorValueSchema.optional(),
      hex: hexRef.optional(),
      opacity: z.number().min(0).max(1).optional(),
      run_range: z.object({ start: z.number().int().min(0), end: z.number().int().min(0) }).strict().optional(),
      destination_profile: profileRef.optional(),
    }).strict(),
    effect: 'write',
    run: (on, args) => setObjectPaint(
      on.session,
      on.doc,
      {
        layer: args.layer,
        slot: args.slot,
        ...(args.shape ? { shape: args.shape } : {}),
        ...(args.run ? { run: args.run } : {}),
        ...(args.stop_id ? { stop_id: args.stop_id } : {}),
        ...(args.stop_index !== undefined ? { stop_index: args.stop_index } : {}),
      },
      {
        ...(args.color_value ? {
          color_value: {
            model: args.color_value.model,
            channels: args.color_value.channels,
            ...(args.color_value.profile ? { profile: args.color_value.profile as ProfileId } : {}),
          },
        } : {}),
        ...(args.hex ? { hex: args.hex } : {}),
        ...(args.opacity !== undefined ? { opacity: args.opacity } : {}),
        ...(args.run_range ? { run_range: args.run_range } : {}),
        ...(args.destination_profile ? { destination_profile: args.destination_profile as ProfileId } : {}),
      },
    ),
  }),
];
