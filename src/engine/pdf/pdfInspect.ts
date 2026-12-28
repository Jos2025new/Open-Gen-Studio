import { loadPdfJs } from '../documentFiles';

/*
 * Lossless PDF inspection, structured text extraction, deterministic section detection,
 * and text parity verification (uses pdfjs-dist; single-pass parsing in browser & Node).
 */

export interface PdfMetadataInfo {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
}

export interface PdfOutlineNode {
  title: string;
  /** 1-based page number when resolved, null if external or unresolved. */
  pageNumber: number | null;
  children: PdfOutlineNode[];
}

export interface PdfPageSummary {
  /** 0-based index. */
  index: number;
  /** 1-based page number. */
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  widthPx: number;
  heightPx: number;
  rotation: number;
  charCount: number;
  wordCount: number;
  firstLine: string;
}

export interface PdfInspectionReport {
  pageCount: number;
  byteLength: number;
  metadata: PdfMetadataInfo;
  outline: PdfOutlineNode[];
  pages: PdfPageSummary[];
}

export interface PdfExtractedPage {
  pageNumber: number;
  text: string;
  charCount: number;
}

export interface PdfDetectedSection {
  index: number;
  title: string;
  startPage: number;
  endPage: number;
  pageCount: number;
  source: 'outline' | 'divider' | 'whole';
}

export interface PdfSectionDetectionResult {
  pageCount: number;
  coveredPages: number;
  complete: boolean;
  source: 'outline' | 'divider' | 'whole';
  sections: PdfDetectedSection[];
}

export interface PdfTextParityMismatch {
  sourcePage: number;
  targetPage: number;
  expectedPreview: string;
  actualPreview: string;
}

export interface PdfTextParityReport {
  ok: boolean;
  checkedPages: number;
  mismatches: PdfTextParityMismatch[];
}

export type PdfProxy = Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfJs>>['getDocument']>['promise']>;

interface RawTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  hasEOL?: boolean;
}

/** Group pdfjs text items into reading-order lines using strictly transitive sorting + gap-aware joining. */
export function groupPdfTextItemsToLines(items: readonly unknown[]): string[] {
  const spans: Array<{ str: string; x: number; y: number; w: number; h: number }> = [];
  for (const raw of items) {
    const it = raw as RawTextItem;
    if (typeof it?.str !== 'string') continue;
    const str = it.str;
    if (!str && !it.hasEOL) continue;
    const tr = Array.isArray(it.transform) && it.transform.length >= 6 ? it.transform : [12, 0, 0, 12, 0, 0];
    const h = Math.max(4, Math.hypot(tr[0], tr[1]) || Math.abs(tr[3]) || 12);
    const w = typeof it.width === 'number' && it.width > 0 ? it.width : str.length * h * 0.5;
    spans.push({ str, x: tr[4], y: tr[5], w, h });
  }
  if (!spans.length) return [];

  // Strictly transitive sort top-to-bottom (higher Y first in PDF space), then left-to-right.
  spans.sort((a, b) => (b.y - a.y) || (a.x - b.x));

  const lines: Array<{ y: number; h: number; items: typeof spans }> = [];
  for (const s of spans) {
    const last = lines[lines.length - 1];
    const tol = last ? Math.max(last.h, s.h) * 0.45 : 0;
    if (last && Math.abs(last.y - s.y) <= tol) {
      last.items.push(s);
    } else {
      lines.push({ y: s.y, h: s.h, items: [s] });
    }
  }

  return lines
    .map((line) => {
      line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let prevRight = -Infinity;
      for (const s of line.items) {
        if (text && s.x - prevRight > s.h * 0.18 && !text.endsWith(' ') && !s.str.startsWith(' ')) {
          text += ' ';
        }
        text += s.str;
        prevRight = Math.max(prevRight, s.x + s.w);
      }
      return text.replace(/\s+/g, ' ').trim();
    })
    .filter((l) => l.length > 0);
}

function normalizeForComparison(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

/** Resolve pdfjs outline bookmarks recursively to 1-based page numbers. */
export async function resolveOutlineNodes(
  pdf: PdfProxy,
  rawNodes: unknown[] | null | undefined,
): Promise<PdfOutlineNode[]> {
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) return [];
  const out: PdfOutlineNode[] = [];
  for (const raw of rawNodes) {
    const node = raw as { title?: string; dest?: string | unknown[] | null; items?: unknown[] };
    let pageNumber: number | null = null;
    try {
      let dest: unknown[] | null = null;
      if (typeof node.dest === 'string') dest = await pdf.getDestination(node.dest);
      else if (Array.isArray(node.dest)) dest = node.dest;
      if (dest && dest[0]) {
        const idx = await pdf.getPageIndex(dest[0] as Parameters<PdfProxy['getPageIndex']>[0]);
        if (Number.isInteger(idx) && idx >= 0) pageNumber = idx + 1;
      }
    } catch {
      pageNumber = null;
    }
    const children = await resolveOutlineNodes(pdf, node.items);
    out.push({
      title: String(node.title ?? '').trim() || 'Untitled',
      pageNumber,
      children,
    });
  }
  return out;
}

/** Read standard PDF metadata from an already-loaded pdfjs proxy (zero extra parse). */
export async function readPdfMetadataFromProxy(pdf: PdfProxy): Promise<PdfMetadataInfo> {
  try {
    const meta = await pdf.getMetadata();
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const str = (k: string) => (typeof info[k] === 'string' && info[k].trim() ? info[k].trim() : undefined);
    const title = str('Title');
    const author = str('Author');
    const subject = str('Subject');
    const keywords = str('Keywords');
    const creator = str('Creator');
    const producer = str('Producer');
    const creationDate = str('CreationDate');
    const modificationDate = str('ModDate');
    return {
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      ...(subject ? { subject } : {}),
      ...(keywords ? { keywords } : {}),
      ...(creator ? { creator } : {}),
      ...(producer ? { producer } : {}),
      ...(creationDate ? { creationDate } : {}),
      ...(modificationDate ? { modificationDate } : {}),
    };
  } catch {
    return {};
  }
}

/** Inspect a PDF's full metadata, outline bookmarks, and per-page geometry & text stats in a single pass. */
export async function inspectPdf(
  bytes: Uint8Array,
  opts: { startPage?: number; endPage?: number; includeTextStats?: boolean } = {},
): Promise<PdfInspectionReport> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const pdf = await task.promise;
    const pageCount = pdf.numPages;
    const start = Math.max(1, Math.min(pageCount, Math.floor(opts.startPage ?? 1)));
    const end = Math.max(start, Math.min(pageCount, Math.floor(opts.endPage ?? pageCount)));
    const includeStats = opts.includeTextStats !== false;

    const [metadata, rawOutline] = await Promise.all([
      readPdfMetadataFromProxy(pdf),
      pdf.getOutline().catch(() => null),
    ]);
    const outline = await resolveOutlineNodes(pdf, rawOutline);

    const pages: PdfPageSummary[] = [];
    for (let p = start; p <= end; p++) {
      const page = await pdf.getPage(p);
      const vpPt = page.getViewport({ scale: 1 });
      const vpPx = page.getViewport({ scale: 96 / 72 });
      let charCount = 0;
      let wordCount = 0;
      let firstLine = '';
      if (includeStats) {
        const content = await page.getTextContent();
        const lines = groupPdfTextItemsToLines(content.items);
        const joined = lines.join('\n');
        charCount = joined.length;
        wordCount = joined ? joined.split(/\s+/).filter(Boolean).length : 0;
        firstLine = (lines[0] ?? '').slice(0, 140);
      }
      pages.push({
        index: p - 1,
        pageNumber: p,
        widthPt: Math.round(vpPt.width * 100) / 100,
        heightPt: Math.round(vpPt.height * 100) / 100,
        widthPx: Math.max(1, Math.round(vpPx.width)),
        heightPx: Math.max(1, Math.round(vpPx.height)),
        rotation: page.rotate ?? 0,
        charCount,
        wordCount,
        firstLine,
      });
    }

    return {
      pageCount,
      byteLength: bytes.byteLength,
      metadata,
      outline,
      pages,
    };
  } finally {
    await task.destroy();
  }
}

/** Extract reading-order text per page (separated by `\f` in fullText, matching `pdftotext`). */
export async function extractPdfText(
  bytes: Uint8Array,
  opts: { pageNumbers?: readonly number[]; separator?: string } = {},
): Promise<{ pageCount: number; pages: PdfExtractedPage[]; fullText: string }> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const pdf = await task.promise;
    const pageCount = pdf.numPages;
    let requested: number[];
    if (opts.pageNumbers?.length) {
      for (const n of opts.pageNumbers) {
        if (!Number.isInteger(n) || n < 1 || n > pageCount) {
          throw new Error(`Requested page ${n} is out of bounds (PDF has ${pageCount} pages).`);
        }
      }
      requested = [...opts.pageNumbers];
    } else {
      requested = Array.from({ length: pageCount }, (_, i) => i + 1);
    }
    const pages: PdfExtractedPage[] = [];
    for (const p of requested) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const text = groupPdfTextItemsToLines(content.items).join('\n');
      pages.push({ pageNumber: p, text, charCount: text.length });
    }
    const sep = opts.separator ?? '\f';
    return {
      pageCount,
      pages,
      fullText: pages.map((p) => p.text).join(sep),
    };
  } finally {
    await task.destroy();
  }
}

function buildSectionsFromStarts(
  starts: ReadonlyArray<{ title: string; startPage: number }>,
  total: number,
  source: 'outline' | 'divider',
  leadTitle: string,
): PdfSectionDetectionResult {
  const sections: PdfDetectedSection[] = [];
  if (starts[0].startPage > 1) {
    sections.push({
      index: 1,
      title: leadTitle,
      startPage: 1,
      endPage: starts[0].startPage - 1,
      pageCount: starts[0].startPage - 1,
      source,
    });
  }
  for (let i = 0; i < starts.length; i++) {
    const startPage = starts[i].startPage;
    const endPage = i + 1 < starts.length ? starts[i + 1].startPage - 1 : total;
    sections.push({
      index: sections.length + 1,
      title: starts[i].title || `Section ${sections.length + 1}`,
      startPage,
      endPage,
      pageCount: endPage - startPage + 1,
      source,
    });
  }
  const covered = sections.reduce((sum, s) => sum + s.pageCount, 0);
  return { pageCount: total, coveredPages: covered, complete: covered === total, source, sections };
}

/**
 * Detect logical sections/tabs in a single pdfjs pass:
 * 1) Top-level PDF Outline bookmarks (fast-path without scanning page text when >= 2 distinct pages), OR
 * 2) Low-text divider/title pages (e.g. Google Docs tab cover pages with `1..maxDividerChars` chars).
 */
export async function detectPdfSections(
  bytes: Uint8Array,
  opts: { maxDividerChars?: number; preferOutline?: boolean } = {},
): Promise<PdfSectionDetectionResult> {
  const maxChars = Math.max(10, Math.min(500, Math.floor(opts.maxDividerChars ?? 120)));
  const preferOutline = opts.preferOutline !== false;

  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const pdf = await task.promise;
    const total = pdf.numPages;
    if (total === 0) {
      return { pageCount: 0, coveredPages: 0, complete: true, source: 'whole', sections: [] };
    }

    if (preferOutline) {
      const rawOutline = await pdf.getOutline().catch(() => null);
      const outline = await resolveOutlineNodes(pdf, rawOutline);
      if (outline.length >= 2) {
        const sorted = outline
          .filter((n): n is PdfOutlineNode & { pageNumber: number } => n.pageNumber !== null && n.pageNumber >= 1 && n.pageNumber <= total)
          .sort((a, b) => a.pageNumber - b.pageNumber);
        const deduped: Array<{ title: string; startPage: number }> = [];
        for (const s of sorted) {
          if (!deduped.length || deduped[deduped.length - 1].startPage !== s.pageNumber) {
            deduped.push({ title: s.title, startPage: s.pageNumber });
          }
        }
        if (deduped.length >= 2) {
          return buildSectionsFromStarts(deduped, total, 'outline', 'Front Matter');
        }
      }
    }

    // Strategy 2: scan pages on the already-open pdfjs document for low-text divider pages.
    const dividers: Array<{ title: string; startPage: number }> = [];
    let firstPageTitle = '';
    for (let p = 1; p <= total; p++) {
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const lines = groupPdfTextItemsToLines(content.items);
      const charCount = lines.join('\n').length;
      const firstLine = (lines[0] ?? '').slice(0, 140);
      if (p === 1) firstPageTitle = firstLine;
      if (charCount > 0 && charCount <= maxChars) {
        dividers.push({ title: firstLine || `Section ${dividers.length + 1}`, startPage: p });
      }
    }
    if (dividers.length >= 2) {
      return buildSectionsFromStarts(dividers, total, 'divider', 'Intro');
    }

    const metadata = await readPdfMetadataFromProxy(pdf);
    return {
      pageCount: total,
      coveredPages: total,
      complete: true,
      source: 'whole',
      sections: [{
        index: 1,
        title: metadata.title || firstPageTitle || 'Document',
        startPage: 1,
        endPage: total,
        pageCount: total,
        source: 'whole',
      }],
    };
  } finally {
    await task.destroy();
  }
}

/** Verify page-by-page text parity between an original PDF and a derived (split/extracted/organized) PDF. */
export async function verifyPdfTextParity(
  originalBytes: Uint8Array,
  derivedBytes: Uint8Array,
  opts: { sourcePages?: readonly number[] } = {},
): Promise<PdfTextParityReport> {
  const derived = await extractPdfText(derivedBytes);
  const original = opts.sourcePages?.length
    ? await extractPdfText(originalBytes, { pageNumbers: opts.sourcePages })
    : await extractPdfText(originalBytes);

  const mismatches: PdfTextParityMismatch[] = [];
  const count = Math.max(original.pages.length, derived.pages.length);

  for (let i = 0; i < count; i++) {
    const src = original.pages[i];
    const dst = derived.pages[i];
    const a = normalizeForComparison(src?.text ?? '');
    const b = normalizeForComparison(dst?.text ?? '');
    if (!src || !dst || a !== b) {
      mismatches.push({
        sourcePage: src?.pageNumber ?? opts.sourcePages?.[i] ?? i + 1,
        targetPage: dst?.pageNumber ?? i + 1,
        expectedPreview: src ? a.slice(0, 120) : '(missing source page)',
        actualPreview: dst ? b.slice(0, 120) : '(missing derived page)',
      });
    }
  }

  return {
    ok: mismatches.length === 0 && original.pages.length === derived.pages.length,
    checkedPages: count,
    mismatches,
  };
}
