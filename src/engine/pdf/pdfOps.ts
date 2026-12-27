import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';

/*
 * Lossless structural PDF operations using pdf-lib:
 * clones pages reusing shared PDF objects/fonts (compact & exact, no rasterization),
 * plus vector watermarking, page numbering, metadata editing, and TOC PDF generation.
 */

export interface PdfMetadataPatch {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  creator?: string;
  producer?: string;
}

export interface PdfSplitRange {
  startPage: number;
  endPage: number;
  title?: string;
  filename?: string;
}

export interface PdfSplitOutput {
  index: number;
  title: string;
  filename: string;
  startPage: number;
  endPage: number;
  pageCount: number;
  bytes: Uint8Array;
}

export interface PdfOrganizeOp {
  /** 1-based page number from the source PDF. */
  pageNumber: number;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270). */
  rotate?: 0 | 90 | 180 | 270;
}

export interface PdfStampOptions {
  watermarkText?: string;
  watermarkOpacity?: number;
  watermarkFontSize?: number;
  watermarkColor?: string;
  pageNumbers?: {
    position?: 'bottom-center' | 'bottom-right' | 'top-right';
    format?: string;
    startAt?: number;
    skipPages?: number[];
    fontSize?: number;
  };
  headerText?: string;
  footerText?: string;
}

export interface PdfTocEntry {
  title: string;
  pageNumber?: number;
  pageCount?: number;
  subtitle?: string;
}

export interface PdfTocOptions {
  title?: string;
  subtitle?: string;
  pageSize?: 'a4' | 'letter';
  author?: string;
}

const WINANSI_EXTRA = new Set([
  0x20AC, // €
  0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017D,
  0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x017E, 0x0178,
]);

/** Sanitize text to WinAnsi/CP1252-safe characters (NFC normalized) so pdf-lib StandardFonts never throw. */
export function toWinAnsiSafe(text: string): string {
  const normalized = text
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/\u00A0/g, ' ');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 0x0A || (code >= 0x20 && code <= 0x7E) || (code >= 0xA0 && code <= 0xFF) || WINANSI_EXTRA.has(code)) {
      out += normalized[i];
    } else {
      // Skip trailing surrogate half of emoji/astral code points so they map to a single '?'
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < normalized.length) i++;
      out += '?';
    }
  }
  return out;
}

function toWinAnsiSingleLine(text: string): string {
  return toWinAnsiSafe(text).replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function loadMutablePdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt/i.test(msg)) {
      throw new Error('This PDF is encrypted/password-protected and cannot be modified losslessly.');
    }
    throw err;
  }
}

/** Fast page count lookup using pdf-lib without invoking pdfjs-dist. */
export async function getPdfPageCount(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  return doc.getPageCount();
}

/** Parse CSS hex/rgb/rgba/transparent color to normalized [r, g, b, a] in 0..1. */
export function parseCssRgba(
  color: string | null | undefined,
  fallback: [number, number, number, number] = [0.45, 0.45, 0.5, 1],
): [number, number, number, number] {
  if (!color) return fallback;
  const s = color.trim();
  if (/^transparent$/i.test(s)) return [0, 0, 0, 0];
  const hm = /^#?([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hm) {
    const r = hm[1];
    if (r.length === 3 || r.length === 4) {
      return [
        parseInt(r[0] + r[0], 16) / 255,
        parseInt(r[1] + r[1], 16) / 255,
        parseInt(r[2] + r[2], 16) / 255,
        r.length === 4 ? parseInt(r[3] + r[3], 16) / 255 : 1,
      ];
    }
    return [
      parseInt(r.slice(0, 2), 16) / 255,
      parseInt(r.slice(2, 4), 16) / 255,
      parseInt(r.slice(4, 6), 16) / 255,
      r.length === 8 ? parseInt(r.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const rm = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
  if (rm) {
    const a = rm[4] !== undefined ? Math.max(0, Math.min(1, rm[5] ? Number(rm[4]) / 100 : Number(rm[4]))) : 1;
    return [
      Math.max(0, Math.min(1, Number(rm[1]) / 255)),
      Math.max(0, Math.min(1, Number(rm[2]) / 255)),
      Math.max(0, Math.min(1, Number(rm[3]) / 255)),
      a,
    ];
  }
  return fallback;
}

/** Word-wrap WinAnsi-sanitized text to fit `maxWidthPt` (0 = no wrap). */
export function wrapPdfText(raw: string, font: PDFFont, fontSizePt: number, maxWidthPt: number): string[] {
  const out: string[] = [];
  const paragraphs = toWinAnsiSafe(raw).split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let cur = words[0] ?? '';
    for (let i = 1; i < words.length; i++) {
      const next = `${cur} ${words[i]}`;
      if (maxWidthPt <= 0 || font.widthOfTextAtSize(next, fontSizePt) <= maxWidthPt) {
        cur = next;
      } else {
        out.push(cur);
        cur = words[i];
      }
    }
    out.push(cur);
  }
  return out;
}

export function slugPart(raw: string, fallback: string): string {
  const clean = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

export function applyMetadata(doc: PDFDocument, meta?: PdfMetadataPatch): void {
  if (!meta) return;
  if (meta.title !== undefined) doc.setTitle(meta.title);
  if (meta.author !== undefined) doc.setAuthor(meta.author);
  if (meta.subject !== undefined) doc.setSubject(meta.subject);
  if (meta.keywords !== undefined) doc.setKeywords(meta.keywords);
  if (meta.creator !== undefined) doc.setCreator(meta.creator);
  if (meta.producer !== undefined) doc.setProducer(meta.producer);
}

/**
 * Parse a 1-based page range spec like `"1-3, 5, 8-last"` into validated 1-based page numbers.
 * Preserves requested order and caps expansion at `maxPages` to prevent CPU/RAM DoS.
 */
export function parsePageRanges(spec: string, totalPages: number, maxPages = 500): number[] {
  if (totalPages < 1) throw new Error('PDF has no pages.');
  const trimmed = spec.trim();
  if (!trimmed) throw new Error('Page range cannot be empty.');
  const result: number[] = [];
  const pushPage = (p: number) => {
    if (result.length >= maxPages) {
      throw new Error(`Page range expands to more than ${maxPages} pages.`);
    }
    result.push(p);
  };
  for (const rawPart of trimmed.split(',')) {
    const part = rawPart.trim().toLowerCase();
    if (!part) continue;
    const dash = part.indexOf('-');
    if (dash === -1) {
      const n = part === 'last' || part === 'end' ? totalPages : Number(part);
      if (!Number.isInteger(n) || n < 1 || n > totalPages) {
        throw new Error(`Invalid page "${rawPart.trim()}" (PDF has ${totalPages} pages).`);
      }
      pushPage(n);
    } else {
      const aStr = part.slice(0, dash).trim();
      const bStr = part.slice(dash + 1).trim();
      const start = aStr === '' ? 1 : Number(aStr);
      const end = bStr === '' || bStr === 'last' || bStr === 'end' ? totalPages : Number(bStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1 || start > totalPages || end > totalPages) {
        throw new Error(`Invalid range "${rawPart.trim()}" (PDF has ${totalPages} pages).`);
      }
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) pushPage(p);
    }
  }
  if (!result.length) throw new Error('No pages matched the requested range.');
  return result;
}

/** Losslessly extract specific 1-based page numbers into a new compact PDF. */
export async function extractPdfPages(
  bytes: Uint8Array,
  pageNumbers: readonly number[],
  opts: { metadata?: PdfMetadataPatch } = {},
): Promise<Uint8Array> {
  if (!pageNumbers.length) throw new Error('At least one page number is required.');
  const res = await organizePdfPages(bytes, pageNumbers.map((pageNumber) => ({ pageNumber })), opts);
  return res.bytes;
}

/** Losslessly split a PDF into multiple compact PDFs (reusing shared objects/fonts per range). */
export async function splitPdf(
  bytes: Uint8Array,
  ranges: readonly PdfSplitRange[],
  opts: { baseName?: string; author?: string } = {},
): Promise<PdfSplitOutput[]> {
  if (!ranges.length) throw new Error('At least one split range is required.');
  const src = await loadMutablePdf(bytes);
  const total = src.getPageCount();
  const base = slugPart(opts.baseName ?? 'section', 'section');
  const outputs: PdfSplitOutput[] = [];

  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const start = Math.floor(r.startPage);
    const end = Math.floor(r.endPage);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > total) {
      throw new Error(`Invalid split range ${r.startPage}-${r.endPage} (PDF has ${total} pages).`);
    }
    const indices: number[] = [];
    for (let p = start; p <= end; p++) indices.push(p - 1);
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, indices);
    for (const page of copied) out.addPage(page);
    const title = r.title?.trim() || `${base} ${i + 1}`;
    const pad = String(i + 1).padStart(2, '0');
    const filename = r.filename?.trim()
      ? (r.filename.trim().toLowerCase().endsWith('.pdf') ? r.filename.trim() : `${r.filename.trim()}.pdf`)
      : `${pad}_${slugPart(title, `${base}_${pad}`)}.pdf`;
    applyMetadata(out, {
      title,
      ...(opts.author ? { author: opts.author } : {}),
      creator: 'Open Gen Studio',
    });
    const outBytes = await out.save({ useObjectStreams: true });
    outputs.push({
      index: i + 1,
      title,
      filename,
      startPage: start,
      endPage: end,
      pageCount: indices.length,
      bytes: outBytes,
    });
  }
  return outputs;
}

/** Losslessly merge multiple PDFs into a single compact PDF. */
export async function mergePdfs(
  inputs: readonly { bytes: Uint8Array; name?: string }[],
  opts: { metadata?: PdfMetadataPatch } = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (inputs.length < 2) throw new Error('At least two PDFs are required to merge.');
  const out = await PDFDocument.create();
  for (const item of inputs) {
    const src = await loadMutablePdf(item.bytes);
    const indices = src.getPageIndices();
    if (!indices.length) continue;
    const copied = await out.copyPages(src, indices);
    for (const page of copied) out.addPage(page);
  }
  if (out.getPageCount() === 0) throw new Error('None of the input PDFs contained pages.');
  applyMetadata(out, { creator: 'Open Gen Studio', ...opts.metadata });
  const bytes = await out.save({ useObjectStreams: true });
  return { bytes, pageCount: out.getPageCount() };
}

/** Reorder, duplicate, rotate, or delete pages in a single lossless pass. */
export async function organizePdfPages(
  bytes: Uint8Array,
  ops: readonly PdfOrganizeOp[],
  opts: { metadata?: PdfMetadataPatch } = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (!ops.length) throw new Error('At least one page operation is required.');
  const src = await loadMutablePdf(bytes);
  const total = src.getPageCount();
  const indices = ops.map((op) => {
    if (!Number.isInteger(op.pageNumber) || op.pageNumber < 1 || op.pageNumber > total) {
      throw new Error(`Page ${op.pageNumber} is out of bounds (1..${total}).`);
    }
    return op.pageNumber - 1;
  });

  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  for (let i = 0; i < copied.length; i++) {
    const page = copied[i];
    const delta = ops[i].rotate ?? 0;
    if (delta !== 0) {
      const current = page.getRotation().angle;
      page.setRotation(degrees((((current + delta) % 360) + 360) % 360));
    }
    out.addPage(page);
  }
  applyMetadata(out, { creator: 'Open Gen Studio', ...opts.metadata });
  const outBytes = await out.save({ useObjectStreams: true });
  return { bytes: outBytes, pageCount: out.getPageCount() };
}

/** Update standard PDF metadata fields losslessly without touching page content. */
export async function updatePdfMetadata(bytes: Uint8Array, patch: PdfMetadataPatch): Promise<Uint8Array> {
  const doc = await loadMutablePdf(bytes);
  applyMetadata(doc, patch);
  return doc.save({ useObjectStreams: true });
}

/** Add vector watermark, page numbers, header, and/or footer to a PDF (respects CropBox & rotation). */
export async function stampPdfPages(bytes: Uint8Array, opts: PdfStampOptions): Promise<Uint8Array> {
  const doc = await loadMutablePdf(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const total = pages.length;
  const skip = new Set(opts.pageNumbers?.skipPages ?? []);
  const [wr, wg, wb] = parseCssRgba(opts.watermarkColor, [0.45, 0.45, 0.52, 1]);

  for (let i = 0; i < total; i++) {
    const page = pages[i];
    const box = page.getCropBox();
    const ox = box.x;
    const oy = box.y;
    const width = box.width;
    const height = box.height;
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const pageNum = i + 1;

    // Map visual (vx, vy) in unrotated viewport space to raw PDF coordinates + text rotation.
    const visW = rot === 90 || rot === 270 ? height : width;
    const visH = rot === 90 || rot === 270 ? width : height;
    const toRaw = (vx: number, vy: number): { x: number; y: number; angle: number } => {
      if (rot === 90) return { x: ox + width - vy, y: oy + vx, angle: 90 };
      if (rot === 180) return { x: ox + width - vx, y: oy + height - vy, angle: 180 };
      if (rot === 270) return { x: ox + vy, y: oy + height - vx, angle: 270 };
      return { x: ox + vx, y: oy + vy, angle: 0 };
    };

    if (opts.watermarkText?.trim()) {
      const text = toWinAnsiSingleLine(opts.watermarkText);
      if (text) {
        let size = Math.max(12, Math.min(120, opts.watermarkFontSize ?? Math.round(Math.min(visW, visH) * 0.08)));
        const rawW = boldFont.widthOfTextAtSize(text, size);
        const maxDiag = Math.min(visW, visH) * 0.9;
        if (rawW > maxDiag && rawW > 0) size = Math.max(10, Math.floor((size * maxDiag) / rawW));
        const tw = boldFont.widthOfTextAtSize(text, size);
        const pos = toRaw(Math.max(24, (visW - tw * 0.78) / 2), visH * 0.36);
        page.drawText(text, {
          x: pos.x,
          y: pos.y,
          size,
          font: boldFont,
          color: rgb(wr, wg, wb),
          opacity: Math.max(0.04, Math.min(0.85, opts.watermarkOpacity ?? 0.16)),
          rotate: degrees((pos.angle + 35) % 360),
        });
      }
    }

    if (opts.headerText?.trim()) {
      const text = toWinAnsiSingleLine(opts.headerText);
      if (text) {
        const pos = toRaw(42, visH - 28);
        page.drawText(text, { x: pos.x, y: pos.y, size: 9, font, color: rgb(0.35, 0.35, 0.4), rotate: degrees(pos.angle) });
      }
    }

    if (opts.footerText?.trim()) {
      const text = toWinAnsiSingleLine(opts.footerText);
      if (text) {
        const pos = toRaw(42, 22);
        page.drawText(text, { x: pos.x, y: pos.y, size: 9, font, color: rgb(0.35, 0.35, 0.4), rotate: degrees(pos.angle) });
      }
    }

    if (opts.pageNumbers && !skip.has(pageNum)) {
      const startAt = opts.pageNumbers.startAt ?? 1;
      const displayNum = startAt + i;
      const fmt = opts.pageNumbers.format || '{page} / {total}';
      const label = toWinAnsiSingleLine(fmt.replace(/\{page\}/g, String(displayNum)).replace(/\{total\}/g, String(total)));
      if (label) {
        const size = Math.max(7, Math.min(24, opts.pageNumbers.fontSize ?? 10));
        const tw = font.widthOfTextAtSize(label, size);
        const where = opts.pageNumbers.position ?? 'bottom-center';
        const vx = where === 'bottom-center' ? (visW - tw) / 2 : visW - tw - 42;
        const vy = where === 'top-right' ? visH - 28 : 22;
        const pos = toRaw(vx, vy);
        page.drawText(label, { x: pos.x, y: pos.y, size, font, color: rgb(0.3, 0.3, 0.35), rotate: degrees(pos.angle) });
      }
    }
  }

  return doc.save({ useObjectStreams: true });
}

/** Generate a clean, vector Table of Contents / Index PDF with automatic wrapping and dot leaders. */
export async function buildTocPdf(
  entries: readonly PdfTocEntry[],
  opts: PdfTocOptions = {},
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pageSize: [number, number] = opts.pageSize === 'letter' ? [612, 792] : [595.28, 841.89];
  const [W, H] = pageSize;
  const marginX = 56;
  const marginTop = 64;
  const marginBottom = 56;
  const contentW = W - marginX * 2;

  const title = toWinAnsiSingleLine(opts.title?.trim() || 'Table of Contents');
  const subtitle = opts.subtitle?.trim() ? toWinAnsiSingleLine(opts.subtitle) : '';

  let page = doc.addPage(pageSize);
  let y = H - marginTop;

  // Title header
  page.drawText(title, { x: marginX, y, size: 22, font: bold, color: rgb(0.08, 0.08, 0.12) });
  y -= 22;
  if (subtitle) {
    page.drawText(subtitle, { x: marginX, y, size: 11, font, color: rgb(0.4, 0.42, 0.48) });
    y -= 18;
  }
  page.drawLine({
    start: { x: marginX, y },
    end: { x: W - marginX, y },
    thickness: 1,
    color: rgb(0.82, 0.84, 0.88),
  });
  y -= 26;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const numPrefix = `${String(i + 1).padStart(2, '0')}. `;
    const rightLabel = e.pageNumber !== undefined
      ? (e.pageCount ? `p. ${e.pageNumber} (${e.pageCount} pp.)` : `p. ${e.pageNumber}`)
      : (e.pageCount ? `${e.pageCount} pp.` : '');
    const rightW = rightLabel ? font.widthOfTextAtSize(rightLabel, 11) + 16 : 0;
    const titleMaxW = Math.max(120, contentW - rightW);
    const lines = wrapPdfText(`${numPrefix}${e.title}`, bold, 11.5, titleMaxW);
    const subLines = e.subtitle ? wrapPdfText(e.subtitle, font, 9.5, contentW - 24) : [];
    const blockH = lines.length * 16 + subLines.length * 13 + 10;

    if (y - blockH < marginBottom) {
      page = doc.addPage(pageSize);
      y = H - marginTop;
    }

    for (let li = 0; li < lines.length; li++) {
      const lineText = lines[li];
      page.drawText(lineText, { x: marginX, y, size: 11.5, font: bold, color: rgb(0.12, 0.12, 0.16) });
      if (li === 0 && rightLabel) {
        const lw = bold.widthOfTextAtSize(lineText, 11.5);
        const rx = W - marginX - font.widthOfTextAtSize(rightLabel, 11);
        const dotStart = marginX + lw + 8;
        const dotEnd = rx - 8;
        if (dotEnd > dotStart + 12) {
          const dotW = font.widthOfTextAtSize('.', 10);
          const count = Math.floor((dotEnd - dotStart) / (dotW * 2.2));
          if (count > 0) {
            page.drawText('. '.repeat(count).trim(), {
              x: dotStart,
              y,
              size: 10,
              font,
              color: rgb(0.7, 0.72, 0.76),
            });
          }
        }
        page.drawText(rightLabel, { x: rx, y, size: 11, font, color: rgb(0.28, 0.3, 0.36) });
      }
      y -= 16;
    }

    for (const sl of subLines) {
      page.drawText(sl, { x: marginX + 18, y, size: 9.5, font, color: rgb(0.42, 0.44, 0.5) });
      y -= 13;
    }
    y -= 8;
  }

  applyMetadata(doc, {
    title: opts.title?.trim() || 'Table of Contents',
    ...(opts.author ? { author: opts.author } : {}),
    creator: 'Open Gen Studio',
  });
  const bytes = await doc.save({ useObjectStreams: true });
  return { bytes, pageCount: doc.getPageCount() };
}
