/* Structural ISO 15930-7 (PDF/X-4) preflight validator and JSON report builder (T7). */

export interface PdfX4Check {
  id: string;
  pass: boolean;
  detail: string;
}

export interface PdfX4PreflightReport {
  ok: boolean;
  standard: 'PDF/X-4 (ISO 15930-7)';
  color_mode: 'cmyk' | 'managed';
  destination_profile: string;
  bytes: number;
  checks: PdfX4Check[];
  warnings: string[];
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += step) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.byteLength, i + step)));
  }
  return out;
}

/** Validates structural ISO 15930-7 (PDF/X-4) invariants on serialized PDF bytes. */
export function preflightPdfX4(
  pdfBytes: Uint8Array,
  opts: { colorMode: 'cmyk' | 'managed'; destinationProfile: string; extraWarnings?: string[] },
): PdfX4PreflightReport {
  const text = bytesToLatin1(pdfBytes);
  const checks: PdfX4Check[] = [];
  const warnings: string[] = [...(opts.extraWarnings ?? [])];

  const hasHeader = text.startsWith('%PDF-1.6');
  checks.push({ id: 'pdf_version', pass: hasHeader, detail: hasHeader ? '%PDF-1.6 header present' : 'Missing %PDF-1.6 header' });

  const hasOutputIntent = /\/OutputIntents\s*\[/.test(text)
    && /\/S\s*\/GTS_PDFX/.test(text)
    && /\/DestOutputProfile\s+\d+\s+0\s+R/.test(text)
    && /\/OutputConditionIdentifier\s*\(/.test(text);
  checks.push({
    id: 'output_intent',
    pass: hasOutputIntent,
    detail: hasOutputIntent ? 'GTS_PDFX OutputIntent with DestOutputProfile ICC stream' : 'Missing GTS_PDFX OutputIntent or ICC stream',
  });

  const hasBoxes = /\/MediaBox\s*\[/.test(text) && /\/TrimBox\s*\[/.test(text) && /\/BleedBox\s*\[/.test(text);
  checks.push({
    id: 'page_boxes',
    pass: hasBoxes,
    detail: hasBoxes ? 'MediaBox, BleedBox and TrimBox defined' : 'Missing MediaBox, BleedBox or TrimBox',
  });

  const hasTrapped = /\/Trapped\s*\/False/.test(text);
  checks.push({ id: 'trapped_key', pass: hasTrapped, detail: hasTrapped ? '/Trapped /False declared' : 'Missing /Trapped key' });

  const hasXmp = /\/Type\s*\/Metadata/.test(text) && /PDF\/X-4/.test(text);
  checks.push({ id: 'xmp_metadata', pass: hasXmp, detail: hasXmp ? 'XMP metadata declares PDF/X-4' : 'Missing XMP PDF/X-4 packet' });

  const hasTrailerId = /\/ID\s*\[<[0-9a-f]+>\s*<[0-9a-f]+>\]/i.test(text) && /xref/.test(text) && /%%EOF/.test(text);
  checks.push({ id: 'trailer_id', pass: hasTrailerId, detail: hasTrailerId ? 'Valid xref, trailer /ID and %%EOF' : 'Missing trailer /ID or xref' });

  const hasDeviceRgb = /\/DeviceRGB\b/.test(text);
  const rgbPass = opts.colorMode === 'managed' || !hasDeviceRgb;
  checks.push({
    id: 'device_rgb_policy',
    pass: rgbPass,
    detail: rgbPass
      ? (opts.colorMode === 'cmyk' ? 'No uncalibrated /DeviceRGB in CMYK press output' : 'Managed mode permits ICCBased RGB alongside DeviceCMYK')
      : 'Found /DeviceRGB in CMYK press output',
  });

  const hasUnembeddedStd14 = /\/BaseFont\s*\/(Helvetica|Times|Courier|Symbol|ZapfDingbats)\b/.test(text);
  checks.push({
    id: 'fonts_embedded_or_outlined',
    pass: !hasUnembeddedStd14,
    detail: !hasUnembeddedStd14 ? 'No unembedded standard-14 fonts (text outlined or embedded)' : 'Unembedded standard-14 font detected',
  });

  return {
    ok: checks.every((c) => c.pass),
    standard: 'PDF/X-4 (ISO 15930-7)',
    color_mode: opts.colorMode,
    destination_profile: opts.destinationProfile,
    bytes: pdfBytes.byteLength,
    checks,
    warnings,
  };
}
