import { z } from 'zod';
import type { Availability, CommandContext } from '../commands/types';
import { docCommand, docOf, hasTarget } from './commandKit';
import { picksOf } from './commandPicks';
import { exportDownloadFile } from './exportJob';
import { stageRawExportArtifact } from './exportArtifacts';
import { objectPicks } from './objectSelection';
import { activePageOf, pagesOf } from './pages';
import { buildObjectsExportDoc, exportAllPages, exportSinglePage, type PageExportFile } from './pagesExport';

/*
 * Pages export as a command (ADR 0030 parity): the same engine functions as the Export panel's "Pages & Objects" section
 * (pagesExport.ts: exportSinglePage, exportAllPages, buildObjectsExportDoc), with the bytes staged on the sandbox bridge like
 * designer.doc.export_artifact. Auto-discovered by commands/index.ts.
 */

const shapeId = z.string().min(1).max(80);

function exportAvailable(ctx: CommandContext, args?: { target?: string; pageId?: string; shapes?: string[] }): Availability {
  const t = hasTarget(ctx);
  if (t !== true) return t;
  const doc = docOf(ctx.on);
  if (args?.pageId && !pagesOf(doc).some((p) => p.id === args.pageId)) return `No page with id "${args.pageId}".`;
  if (args?.target === 'selection' && !objectPicks(doc.id).length) return 'Pick objects on the canvas first (designer.object.pick).';
  if (args?.target === 'object') {
    if (!args.shapes?.length) return 'Name the shapes to export in `shapes`.';
    const { missing } = picksOf(doc, args.shapes);
    if (missing) return `No shape "${missing}" in a vector layer of this document.`;
  }
  return true;
}

export const commands = [
  docCommand({
    id: 'designer.page.export',
    title: 'Export pages',
    description: 'Exports one page (target "page", default the active page, or `pageId`), every page ("all": one file each, zipped when more than one), the picked objects ("selection") or named shapes ("object", `shapes`) ignoring page bounds, with or without the background, as png, jpg, webp or svg at `scale` (default 1). Side effect: stages the file on the linked sandbox CLI bridge (fails when no CLI is linked); the document does not change. Returns {export_id, filename, mime, bytes, sha256}.',
    args: z.object({
      target: z.enum(['page', 'all', 'selection', 'object']).optional(),
      pageId: z.string().min(1).max(80).optional(),
      shapes: z.array(shapeId).min(1).max(500).optional(),
      background: z.boolean().optional(),
      format: z.enum(['png', 'jpg', 'webp', 'svg']).optional(),
      scale: z.number().finite().min(0.1).max(8).optional(),
    }).strict(),
    effect: 'write',
    undo: false,
    available: exportAvailable,
    run: async (on, args) => {
      const doc = docOf(on), target = args.target ?? 'page', format = args.format ?? 'png';
      const opts = { withBackground: args.background !== false, format, scale: args.scale ?? 1 };
      let file: PageExportFile;
      if (target === 'all') {
        const files = await exportAllPages(doc, opts);
        file = await exportDownloadFile(`${doc.name}-pages`, files);
      } else if (target === 'selection' || target === 'object') {
        let picks = objectPicks(doc.id);
        if (target === 'object') {
          const found = picksOf(doc, args.shapes ?? []);
          if (found.missing) throw new Error(`No shape "${found.missing}" in a vector layer of this document.`);
          picks = found.picks;
        }
        if (!picks.length) throw new Error('Pick objects on the canvas first.');
        const built = buildObjectsExportDoc(doc, picks, opts.withBackground ? activePageOf(doc).background : null);
        if (!built) throw new Error('No visible objects selected.');
        file = await exportSinglePage(built.doc, undefined, opts);
      } else {
        file = await exportSinglePage(doc, args.pageId, opts);
      }
      const bytes = new Uint8Array(await file.bytes.arrayBuffer());
      const staged = await stageRawExportArtifact(bytes, file.name, file.mime, format, []);
      return { export_id: staged.export_id, filename: staged.filename, mime: staged.mime, bytes: staged.bytes, sha256: staged.sha256, target };
    },
  }),
];
