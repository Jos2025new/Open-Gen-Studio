import { z } from 'zod';
import { docCommand } from './commandKit';
import { exportDocArtifact } from './exportArtifacts';
import { EXPORT_FORMATS } from './exportSettings';

/* Export-artifact retrieval command (ADR 0030, T8 base). Auto-discovered by src/engine/commands/index.ts. */

export const commands = [
  docCommand({
    id: 'designer.doc.export_artifact',
    title: 'Export document artifact',
    description: 'Exports the page and stages its bytes on the sandbox CLI bridge, returning an opaque export_id and SHA-256 for retrieval via `ogs fetch`.',
    args: z.object({ format: z.enum(EXPORT_FORMATS).optional() }).strict(),
    effect: 'write',
    undo: false,
    run: (on, args) => exportDocArtifact(on.session, on.doc, args.format),
  }),
];
