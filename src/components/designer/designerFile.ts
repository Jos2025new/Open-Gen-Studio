import type { ExportFormat } from '../../engine/design/export';
import { exportDocFile, newBlankDoc, saveDocToGallery } from '../../engine/design/actions';
import { DOC_PRESETS } from '../../engine/design/doc';
import { importDevelopSource } from '../../engine/color/developEngine';
import { importSvgFile } from '../../engine/design/svgImport/apply';
import { placeImportedImages } from '../../engine/design/importImages';
import { uploadFiles } from '../../engine/actions';
import { isSvg, prepareImportFile } from '../../lib/imports';
import { toast } from '../../store/store';

export const IMPORT_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg,image/heic,image/heif,.heic,.heif,.eps,application/postscript,.dng,.exr';

export async function importDesignFiles(sessionId: string, docId: string | undefined, files: File[]): Promise<void> {
  // EPS (local Ghostscript) and HEIC (browser decoder) become PNG first; DNG/EXR import as non-destructive Develop layers.
  const ready: File[] = [];
  let targetDocId = docId;
  for (const f of files) {
    // SVG becomes a design of its own: folders, editable shapes, and pictures for what cannot be edited.
    if (isSvg(f)) { await importSvgFile(sessionId, f); continue; }
    if (/\.(dng|exr)$/i.test(f.name)) {
      try {
        targetDocId ??= newBlankDoc(sessionId, DOC_PRESETS[0]).id;
        const bytes = new Uint8Array(await f.arrayBuffer());
        const format = f.name.toLowerCase().endsWith('.exr') ? 'exr' : 'dng';
        const res = await importDevelopSource(sessionId, targetDocId, bytes, { name: f.name, format });
        toast(`Imported ${res.settings.sourceFormat.toUpperCase()} (${res.width}×${res.height})`, 'info');
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not import RAW/EXR file.', 'error');
      }
      continue;
    }
    const r = await prepareImportFile(f);
    if (typeof r === 'string') toast(r, 'error'); else ready.push(r);
  }
  const ids = await uploadFiles(ready.filter((f) => f.type.startsWith('image/')));
  if (!ids.length) return;
  targetDocId ??= newBlankDoc(sessionId, DOC_PRESETS[0]).id;
  await placeImportedImages(sessionId, targetDocId, ids);
}

/** Save to Library or download in a format; a failure becomes a toast. */
export async function runDesignOutput(sessionId: string, docId: string, gallery: boolean, format: ExportFormat = 'png'): Promise<void> {
  try { await (gallery ? saveDocToGallery(sessionId, docId) : exportDocFile(sessionId, docId, format)); }
  catch (err) { toast(err instanceof Error ? err.message : 'Export failed', 'error'); }
}
