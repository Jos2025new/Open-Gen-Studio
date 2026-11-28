import { z } from 'zod';
import type { ProfileId } from '../color/types';
import { docCommand } from './commandKit';
import { ALL_ARTIFACT_FORMATS, exportDocArtifact } from './exportArtifacts';

/* Export-artifact retrieval command (ADR 0030, T6 + T8). Auto-discovered by src/engine/commands/index.ts. */

export const commands = [
  docCommand({
    id: 'designer.doc.export_artifact',
    title: 'Export document artifact',
    description: 'Exports the page (standard or high-precision PNG16/TIFF16/CMYK/EXR/lossless AVIF) and stages its bytes on the sandbox bridge for `ogs fetch`.',
    args: z.object({
      format: z.enum(ALL_ARTIFACT_FORMATS).optional(),
      profile_policy: z.enum(['preserve', 'convert']).optional(),
      destination_profile: z.string().trim().min(1).max(120).optional(),
      embed_profile: z.boolean().optional(),
      render_mode: z.enum(['master', 'rendered']).optional(),
    }).strict(),
    effect: 'write',
    undo: false,
    run: (on, args) => exportDocArtifact(on.session, on.doc, args.format, {
      ...(args.profile_policy ? { profilePolicy: args.profile_policy } : {}),
      ...(args.destination_profile ? { destinationProfile: args.destination_profile as ProfileId } : {}),
      ...(args.embed_profile !== undefined ? { embedProfile: args.embed_profile } : {}),
      ...(args.render_mode ? { renderMode: args.render_mode } : {}),
    }),
  }),
];
