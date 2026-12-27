import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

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

/** Sanitize text to WinAnsi-safe characters so pdf-lib StandardFonts never throw on exotic glyphs. */
export function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\n\r\t\x20-\x7E\xA0-\xFF]/g, '?');
}

function parseHexRgb(hex: string | undefined, fallback: [number, number, number] = [0.45, 0.45, 0.5]): [number, number, number] {
  if (!hex) return fallback;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const raw = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [
    parseInt(raw.slice(0, 2), 16) / 255,
    parseInt(raw.slice(2, 4), 16) / 255,
    parseInt(raw.slice(4, 6), 16) / 255,
  ];
}

function slugPart(raw: string, fallback: string): string {
  const clean = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

function applyMetadata(doc: PDFDocument, meta?: PdfMetadataPatch): void {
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
 * Preserves requested order and allows duplicates when explicitly requested.
 */
export function parsePageRanges(spec: string, totalPages: number): number[] {
  if (totalPages < 1) throw new Error('PDF has no pages.');
  const trimmed = spec.trim();
  if (!trimmed) throw new Error('Page range cannot be empty.');
  const result: number[] = [];
  for (const rawPart of trimmed.split(',')) {
    const part = rawPart.trim().toLowerCase();
    if (!part) continue;
    const dash = part.indexOf('-');
    if (dash === -1) {
      const n = part === 'last' || part === 'end' ? totalPages : Number(part);
      if (!Number.isInteger(n) || n < 1 || n > totalPages) {
        throw new Error(`Invalid page "${rawPart.trim()}" (PDF has ${totalPages} pages).`);
      }
      result.push(n);
    } else {
      const aStr = part.slice(0, dash).trim();
      const bStr = part.slice(dash + 1).trim();
      const start = aStr === '' ? 1 : Number(aStr);
      const end = bStr === '' || bStr === 'last' || bStr === 'end' ? totalPages : Number(bStr);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1 || start > totalPages || end > totalPages) {
        throw new Error(`Invalid range "${rawPart.trim()}" (PDF has ${totalPages} pages).`);
      }
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) result.push(p);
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
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const indices = pageNumbers.map((n) => {
    if (!Number.isInteger(n) || n < 1 || n > total) {
      throw new Error(`Page ${n} is out of bounds (1..${total}).`);
    }
    return n - 1;
  });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  for (const page of copied) out.addPage(page);
  applyMetadata(out, { creator: 'Open Gen Studio', ...opts.metadata });
  return out.save({ useObjectStreams: true });
}

/** Losslessly split a PDF into multiple compact PDFs (reusing shared objects/fonts per range). */
export async function splitPdf(
  bytes: Uint8Array,
  ranges: readonly PdfSplitRange[],
  opts: { baseName?: string; author?: string } = {},
): Promise<PdfSplitOutput[]> {
  if (!ranges.length) throw new Error('At least one split range is required.');
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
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
    const src = await PDFDocument.load(item.bytes, { ignoreEncryption: true });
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
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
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
      page.setRotation(degrees((current + delta) % 360));
    }
    out.addPage(page);
  }
  applyMetadata(out, { creator: 'Open Gen Studio', ...opts.metadata });
  const outBytes = await out.save({ useObjectStreams: true });
  return { bytes: outBytes, pageCount: out.getPageCount() };
}

/** Update standard PDF metadata fields losslessly without touching page content. */
export async function updatePdfMetadata(bytes: Uint8Array, patch: PdfMetadataPatch): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  applyMetadata(doc, patch);
  return doc.save({ useObjectStreams: true });
}

/** Add vector watermark, page numbers, header, and/or footer to a PDF. */
export async function stampPdfPages(bytes: Uint8Array, opts: PdfStampOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const total = pages.length;
  const skip = new Set(opts.pageNumbers?.skipPages ?? []);
  const [wr, wg, wb] = parseHexRgb(opts.watermarkColor, [0.45, 0.45, 0.52]);

  for (let i = 0; i < total; i++) {
    const page = pages[i];
    const { width, height } = page.getSize();
    const pageNum = i + 1;

    if (opts.watermarkText?.trim()) {
      const text = toWinAnsiSafe(opts.watermarkText.trim());
      const size = Math.max(12, Math.min(120, opts.watermarkFontSize ?? Math.round(Math.min(width, height) * 0.08)));
      const tw = boldFont.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: Math.max(24, (width - tw * 0.72) / 2),
        y: height * 0.38,
        size,
        font: boldFont,
        color: rgb(wr, wg, wb),
        opacity: Math.max(0.04, Math.min(0.85, opts.watermarkOpacity ?? 0.16)),
        rotate: degrees(35),
      });
    }

    if (opts.headerText?.trim()) {
      const text = toWinAnsiSafe(opts.headerText.trim());
      const size = 9;
      page.drawText(text, {
        x: 42,
        y: height - 28,
        size,
        font,
        color: rgb(0.35, 0.35, 0.4),
      });
    }

    if (opts.footerText?.trim()) {
      const text = toWinAnsiSafe(opts.footerText.trim());
      const size = 9;
      page.drawText(text, {
        x: 42,
        y: 22,
        size,
        font,
        color: rgb(0.35, 0.35, 0.4),
      });
    }

    if (opts.pageNumbers && !skip.has(pageNum)) {
      const startAt = opts.pageNumbers.startAt ?? 1;
      const displayNum = startAt + i;
      const fmt = opts.pageNumbers.format || '{page} / {total}';
      const label = toWinAnsiSafe(fmt.replace(/\{page\}/g, String(displayNum)).replace(/\{total\}/g, String(total)));
      const size = Math.max(7, Math.min(24, opts.pageNumbers.fontSize ?? 10));
      const tw = font.widthOfTextAtSize(label, size);
      const pos = opts.pageNumbers.position ?? 'bottom-center';
      const x = pos === 'bottom-center' ? (width - tw) / 2 : width - tw - 42;
      const y = pos === 'top-right' ? height - 28 : 22;
      page.drawText(label, { x, y, size, font, color: rgb(0.3, 0.3, 0.35) });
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

  const title = toWinAnsiSafe(opts.title?.trim() || 'Table of Contents');
  const subtitle = opts.subtitle?.trim() ? toWinAnsiSafe(opts.subtitle.trim()) : '';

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

  const wrapLine = (text: string, maxW: number, size: number, f = font): string[] => {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const out: string[] = [];
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = `${cur} ${words[i]}`;
      if (f.widthOfTextAtSize(next, size) <= maxW) cur = next;
      else {
        out.push(cur);
        cur = words[i];
      }
    }
    out.push(cur);
    return out;
  };

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const numPrefix = `${String(i + 1).padStart(2, '0')}. `;
    const rightLabel = e.pageNumber !== undefined
      ? (e.pageCount ? `p. ${e.pageNumber} (${e.pageCount} pp.)` : `p. ${e.pageNumber}`)
      : (e.pageCount ? `${e.pageCount} pp.` : '');
    const rightW = rightLabel ? font.widthOfTextAtSize(rightLabel, 11) + 16 : 0;
    const titleMaxW = Math.max(120, contentW - rightW);
    const lines = wrapLine(toWinAnsiSafe(`${numPrefix}${e.title}`), titleMaxW, 11.5, bold);
    const subLines = e.subtitle ? wrapLine(toWinAnsiSafe(e.subtitle), contentW - 24, 9.5, font) : [];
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
