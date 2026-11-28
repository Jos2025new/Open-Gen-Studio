import { z } from 'zod';
import { docCommand, docOf } from './commandKit';
import { inspectProofView, setProofView } from '../color/proofStore';
import { RENDERING_INTENTS, type ProfileId } from '../color/types';

/* Soft-proof and gamut-warning view commands (ADR 0030, T3). Auto-discovered by src/engine/commands/index.ts. */

const none = z.object({}).strict();
const profileRef = z.string().trim().min(1).max(120);
const hexColor = z.string().refine((v) => /^#[0-9a-f]{6}$/i.test(v), 'Expected a #RRGGBB hex color.');

export const commands = [
  docCommand({
    id: 'designer.view.proof_get',
    title: 'Inspect soft-proof view',
    description: 'Returns soft-proof and gamut-warning view state for a document (display only; does not alter exports).',
    args: none,
    effect: 'read',
    undo: false,
    run: (on) => inspectProofView(docOf(on)),
  }),
  docCommand({
    id: 'designer.view.proof_set',
    title: 'Set soft-proof view',
    description: 'Toggles soft-proofing and gamut warning, or changes proof profile, rendering intent, BPC and alarm color.',
    args: z.object({
      enabled: z.boolean().optional(),
      gamut_warning: z.boolean().optional(),
      proof_profile: profileRef.optional(),
      intent: z.enum(RENDERING_INTENTS).optional(),
      bpc: z.boolean().optional(),
      alarm_color: hexColor.optional(),
    }).strict(),
    effect: 'write',
    undo: false,
    run: async (on, args) => {
      const doc = docOf(on);
      await setProofView(doc, {
        ...(args.enabled !== undefined ? { enabled: args.enabled } : {}),
        ...(args.gamut_warning !== undefined ? { gamutWarning: args.gamut_warning } : {}),
        ...(args.proof_profile !== undefined ? { proofProfile: args.proof_profile as ProfileId } : {}),
        ...(args.intent !== undefined ? { intent: args.intent } : {}),
        ...(args.bpc !== undefined ? { bpc: args.bpc } : {}),
        ...(args.alarm_color !== undefined ? { alarmColor: args.alarm_color } : {}),
      });
      return inspectProofView(doc);
    },
  }),
];
