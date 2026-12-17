import { z } from 'zod';
import { getActiveExternalCliBinding } from '../../lib/externalCliTab';
import { docCommand, docOf } from './commandKit';
import { exportDocToPdfX4 } from '../color/pdfx4';
import type { ProfileId } from '../color/types';

/* PDF/X-4 press export command with attached preflight validator report (ADR 0030, T7). */

const profileRef = z.string().trim().min(1).max(120);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function stageBytes(binding: string, bytes: Uint8Array, filename: string, mime: string) {
  const sha256 = await sha256Hex(bytes);
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  const res = await fetch('/x/ext/artifact', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-OGS-External-Tab': '1',
      'X-OGS-Binding': binding,
      'X-OGS-Filename': encodeURIComponent(filename),
      'X-OGS-Mime': mime,
      'X-OGS-Sha256': sha256,
    },
    body: body.buffer,
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.ok || typeof payload.export_id !== 'string') {
    throw new Error(payload?.error?.message ?? 'Could not stage PDF/X-4 artifact on the sandbox bridge.');
  }
  return {
    export_id: payload.export_id as string,
    sha256: payload.sha256 as string,
    bytes: payload.bytes as number,
    expires_at: payload.expires_at as string,
  };
}

export const commands = [
  docCommand({
    id: 'designer.export.pdfx4',
    title: 'Export PDF/X-4 press file',
    description: 'Exports an ISO 15930-7 PDF/X-4 file (CMYK or ICC-managed) with OutputIntent, page boxes, and structural preflight report.',
    args: z.object({
      color_mode: z.enum(['cmyk', 'managed']),
      destination_profile: profileRef.optional(),
      bleed_mm: z.number().min(0).max(25).optional(),
      crop_marks: z.boolean().optional(),
      all_pages: z.boolean().optional(),
      page_id: z.string().trim().min(1).max(120).optional(),
      filename: z.string().trim().min(1).max(120).optional(),
    }).strict(),
    effect: 'write',
    undo: false,
    run: async (on, args) => {
      const doc = docOf(on);
      const res = await exportDocToPdfX4(doc, {
        colorMode: args.color_mode,
        destinationProfile: args.destination_profile as ProfileId | undefined,
        bleedMm: args.bleed_mm,
        cropMarks: args.crop_marks,
        allPages: args.all_pages,
        pageId: args.page_id,
      });
      const filename = args.filename ? (args.filename.endsWith('.pdf') ? args.filename : `${args.filename}.pdf`) : res.filename;
      const preflightFilename = filename.replace(/\.pdf$/i, '.preflight.json');
      const binding = getActiveExternalCliBinding();
      if (binding) {
        const pdfStage = await stageBytes(binding, res.pdf, filename, 'application/pdf');
        const repStage = await stageBytes(binding, new TextEncoder().encode(res.preflightJson), preflightFilename, 'application/json');
        return {
          export_id: pdfStage.export_id,
          preflight_export_id: repStage.export_id,
          filename,
          preflight_filename: preflightFilename,
          sha256: pdfStage.sha256,
          bytes: pdfStage.bytes,
          expires_at: pdfStage.expires_at,
          preflight: res.preflight,
        };
      }
      return {
        filename,
        preflight_filename: preflightFilename,
        sha256: await sha256Hex(res.pdf),
        bytes: res.pdf.byteLength,
        preflight: res.preflight,
      };
    },
  }),
];
