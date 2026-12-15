import { getActiveExternalCliBinding } from '../../lib/externalCliTab';
import type { ProfileId } from '../color/types';
import { getDoc } from './actions';
import { prepareDesignExport } from './exportDesign';
import { exportDownloadFile } from './exportJob';
import { DEFAULT_EXPORT, type ExportFormat } from './exportSettings';
import {
  exportDocHighPrecision,
  HIGH_PRECISION_FORMATS,
  type HighPrecisionFormat,
} from './highPrecisionExport';

/* Stages an exported design file to the linked sandbox CLI bridge and returns an opaque export ID (T8 base + T6). */

export const ALL_ARTIFACT_FORMATS = [
  'png',
  'jpg',
  'webp',
  'svg',
  'pdf',
  ...HIGH_PRECISION_FORMATS,
] as const;

export type ArtifactExportFormat = (typeof ALL_ARTIFACT_FORMATS)[number];

export interface StagedExportArtifact {
  export_id: string;
  filename: string;
  mime: string;
  bytes: number;
  sha256: string;
  format: string;
  expires_at: string;
  notices: string[];
  depth?: string;
  color_space?: string;
  embedded_profile?: boolean;
  render_mode?: 'master' | 'rendered';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stages raw bytes onto the sandbox CLI bridge under an opaque `exp_*` ID (reused by T6, T7 PDF/X-4, and T8). */
export async function stageRawExportArtifact(
  bytes: Uint8Array,
  filename: string,
  mime: string,
  format: string,
  notices: string[] = [],
  meta: { depth?: string; color_space?: string; embedded_profile?: boolean; render_mode?: 'master' | 'rendered' } = {},
): Promise<StagedExportArtifact> {
  const binding = getActiveExternalCliBinding();
  if (!binding) throw new Error('Link this tab to the sandbox CLI before exporting an artifact.');
  const sha256 = await sha256Hex(bytes);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const response = await fetch('/x/ext/artifact', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-OGS-External-Tab': '1',
      'X-OGS-Binding': binding,
      'X-OGS-Filename': encodeURIComponent(filename),
      'X-OGS-Mime': mime,
      'X-OGS-Sha256': sha256,
    },
    body: copy,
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
    ...meta,
  };
}

export async function exportDocArtifact(
  sessionId: string,
  docId: string,
  format: ArtifactExportFormat = 'png',
  opts: {
    profilePolicy?: 'preserve' | 'convert';
    destinationProfile?: ProfileId;
    embedProfile?: boolean;
    renderMode?: 'master' | 'rendered';
  } = {},
): Promise<StagedExportArtifact> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('Open a document before exporting.');

  if ((HIGH_PRECISION_FORMATS as readonly string[]).includes(format)) {
    const res = await exportDocHighPrecision(doc, {
      format: format as HighPrecisionFormat,
      ...opts,
    });
    return stageRawExportArtifact(res.bytes, res.filename, res.mime, res.format, [], {
      depth: res.depth,
      color_space: res.colorSpace,
      embedded_profile: res.embeddedProfile,
      render_mode: res.renderMode,
    });
  }

  const settings = { ...DEFAULT_EXPORT, format: format as ExportFormat };
  const { files, notices } = await prepareDesignExport(doc, settings, {});
  const file = await exportDownloadFile(doc.name, files);
  const bytes = new Uint8Array(await file.bytes.arrayBuffer());
  return stageRawExportArtifact(bytes, file.name, file.mime, format, notices);
}
