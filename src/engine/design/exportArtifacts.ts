import { getActiveExternalCliBinding } from '../../lib/externalCliTab';
import { getDoc } from './actions';
import { prepareDesignExport } from './exportDesign';
import { exportDownloadFile } from './exportJob';
import { DEFAULT_EXPORT, type ExportFormat } from './exportSettings';

/* Stages an exported design file to the linked sandbox CLI bridge and returns an opaque export ID (T8 base). */

export interface StagedExportArtifact {
  export_id: string;
  filename: string;
  mime: string;
  bytes: number;
  sha256: string;
  format: ExportFormat;
  expires_at: string;
  notices: string[];
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function exportDocArtifact(
  sessionId: string,
  docId: string,
  format: ExportFormat = 'png',
): Promise<StagedExportArtifact> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('Open a document before exporting.');
  const binding = getActiveExternalCliBinding();
  if (!binding) throw new Error('Link this tab to the sandbox CLI before exporting an artifact.');

  const settings = { ...DEFAULT_EXPORT, format };
  const { files, notices } = await prepareDesignExport(doc, settings, {});
  const file = await exportDownloadFile(doc.name, files);
  const bytes = new Uint8Array(await file.bytes.arrayBuffer());
  const sha256 = await sha256Hex(bytes);

  const response = await fetch('/x/ext/artifact', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-OGS-External-Tab': '1',
      'X-OGS-Binding': binding,
      'X-OGS-Filename': encodeURIComponent(file.name),
      'X-OGS-Mime': file.mime,
      'X-OGS-Sha256': sha256,
    },
    body: bytes,
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok || typeof payload.export_id !== 'string') {
    throw new Error(payload?.error?.message ?? 'Could not stage the export artifact on the sandbox bridge.');
  }
  return {
    export_id: payload.export_id,
    filename: payload.filename,
    mime: payload.mime,
    bytes: payload.bytes,
    sha256: payload.sha256,
    format,
    expires_at: payload.expires_at,
    notices,
  };
}
