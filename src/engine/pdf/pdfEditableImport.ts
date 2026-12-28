import * as D from '../design/doc';
import { addPage, setPageProps } from '../design/pageOps';
import { pagesOf } from '../design/pages';
import { loadPdfJs } from '../documentFiles';
import type { DesignDoc, PageRole, TextStyle } from '../types';
import { resolveOutlineNodes, type PdfOutlineNode } from './pdfInspect';

/*
 * Editable PDF → Designer importer:
 * Converts each PDF page into a native Designer Page with grouped, editable TextLayer blocks
 * (preserving font family mapping, size, bold/italic, heading levels for Outline, and page geometry)
 * plus optional visual background/reference raster layers and PDF bookmark metadata.
 */

export type PdfImportMode = 'editable' | 'hybrid' | 'raster';

export interface PdfImportOptions {
  /** 'editable' = editable text layers (+ background only when graphics/images exist or no text); 'hybrid' = reference raster + editable text; 'raster' = flat raster pages. */
  mode?: PdfImportMode;
  /** 1-based first page to import (default 1). */
  startPage?: number;
  /** 1-based last page to import (default min(numPages, startPage + 49)). */
  endPage?: number;
  /** Maximum canvas side in px for rasterized layers (default 2048). */
  maxCanvasSide?: number;
  /** Skip browser canvas rendering (used in headless/Node tests). */
  skipRaster?: boolean;
}

export interface PdfImportReport {
  totalPdfPages: number;
  importedPages: number;
  startPage: number;
  endPage: number;
  mode: PdfImportMode;
  textLayers: number;
  rasterLayers: number;
  outlineMatched: number;
}

export interface PdfImportResult {
  doc: DesignDoc;
  buffers: Map<string, HTMLCanvasElement>;
  report: PdfImportReport;
}

const MAX_DESIGNER_PDF_PAGES = 100;
const DEFAULT_DESIGNER_PDF_PAGES = 50;
const DEFAULT_MAX_CANVAS_SIDE = 2048;

interface RawSpan {
  str: string;
  x: number;
  yTop: number;
  width: number;
  fontSize: number;
  fontName: string;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
}

interface TextLine {
  x: number;
  yTop: number;
  right: number;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  text: string;
}

interface TextParagraph {
  x: number;
  yTop: number;
  width: number;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  text: string;
  align: 'left' | 'justify-left' | 'justify-center' | 'justify-right';
  lineMetrics: Array<{ x: number; right: number; wordCount: number }>;
}

interface RawPdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

interface RawPdfStyle {
  fontFamily?: string;
}

/** Map a PDF font descriptor or CSS family to one of Designer's built-in stacks. */
export function mapPdfFont(fontName: string, styleFamily?: string): { fontFamily: string; bold: boolean; italic: boolean } {
  const combined = `${fontName} ${styleFamily ?? ''}`.toLowerCase();
  const bold = /(bold|semibold|demibold|extrabold|black|heavy|medium|700|800|900)|[-_]bd\b|[-_]b\b/.test(combined);
  const italic = /(italic|oblique|slanted)|[-_]it\b|[-_]i\b/.test(combined);

  let fontFamily = 'Inter';
  if (/mono|courier|consolas|menlo|code|typewriter/.test(combined)) fontFamily = 'Mono';
  else if (/serif|times|georgia|garamond|palatino|cambria|baskerville|book/.test(combined) && !/sans/.test(combined)) fontFamily = 'Serif';
  else if (/helvetica|arial|grotesk|grotesque|roboto|calibri|verdana/.test(combined)) fontFamily = 'Grotesk';
  else if (/condensed|narrow/.test(combined)) fontFamily = 'Condensed';
  else if (/impact|display/.test(combined)) fontFamily = 'Display';

  return { fontFamily, bold, italic };
}

/** Convert pdfjs text content into grouped editable paragraph blocks in Designer page-local pixel coordinates. */
function buildEditableTextBlocks(
  items: readonly unknown[],
  styles: Record<string, RawPdfStyle> | undefined,
  viewport: { width: number; height: number; scale: number; convertToViewportPoint: (x: number, y: number) => number[] },
): TextParagraph[] {
  const spans: RawSpan[] = [];
  for (const raw of items) {
    const it = raw as RawPdfTextItem;
    if (typeof it?.str !== 'string' || !it.str.trim()) continue;
    const tr = Array.isArray(it.transform) && it.transform.length >= 6 ? it.transform : [12, 0, 0, 12, 0, 0];
    const fontSizePt = Math.max(4, Math.hypot(tr[0], tr[1]) || Math.abs(tr[3]) || 12);
    const fontSize = Math.max(6, Math.round(fontSizePt * viewport.scale * 10) / 10);
    const pt = viewport.convertToViewportPoint(tr[4], tr[5]);
    const vx = pt[0] ?? 0;
    const vyBaseline = pt[1] ?? 0;
    const widthPx = Math.max(
      fontSize * 0.4,
      (typeof it.width === 'number' && it.width > 0 ? it.width * viewport.scale : it.str.length * fontSize * 0.52),
    );
    const fontName = it.fontName ?? '';
    const mapped = mapPdfFont(fontName, styles?.[fontName]?.fontFamily);
    spans.push({
      str: it.str,
      x: vx,
      yTop: Math.max(0, vyBaseline - fontSize * 0.85),
      width: widthPx,
      fontSize,
      fontName,
      fontFamily: mapped.fontFamily,
      bold: mapped.bold,
      italic: mapped.italic,
    });
  }

  if (!spans.length) return [];

  // 1) Strictly transitive sort top-to-bottom, then left-to-right.
  spans.sort((a, b) => (a.yTop - b.yTop) || (a.x - b.x));

  // 2) Cluster spans into baseline bands, sort each band left-to-right, and split wide column gaps.
  const bands: Array<{ yTop: number; fontSize: number; items: RawSpan[] }> = [];
  for (const s of spans) {
    const prev = bands[bands.length - 1];
    if (prev && Math.abs(prev.yTop - s.yTop) <= Math.max(prev.fontSize, s.fontSize) * 0.45) {
      prev.items.push(s);
    } else {
      bands.push({ yTop: s.yTop, fontSize: s.fontSize, items: [s] });
    }
  }

  const lines: TextLine[] = [];
  for (const band of bands) {
    band.items.sort((a, b) => a.x - b.x);
    for (const s of band.items) {
      const prev = lines[lines.length - 1];
      const sameBand = prev && Math.abs(prev.yTop - s.yTop) <= Math.max(prev.fontSize, s.fontSize) * 0.45;
      const gap = prev ? s.x - prev.right : Infinity;
      const sameColumn = sameBand && gap > -s.fontSize && gap <= s.fontSize * 2.4;
      if (prev && sameColumn) {
        const needsSpace = gap > s.fontSize * 0.18 && !prev.text.endsWith(' ') && !s.str.startsWith(' ');
        prev.text += (needsSpace ? ' ' : '') + s.str;
        prev.right = Math.max(prev.right, s.x + s.width);
        if (s.fontSize > prev.fontSize) prev.fontSize = s.fontSize;
      } else {
        lines.push({
          x: s.x,
          yTop: s.yTop,
          right: s.x + s.width,
          fontSize: s.fontSize,
          fontFamily: s.fontFamily,
          bold: s.bold,
          italic: s.italic,
          text: s.str,
        });
      }
    }
  }

  // 3) Group consecutive lines into editable paragraphs, matching the nearest open column (supports multi-column layouts).
  const paragraphs: TextParagraph[] = [];
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;

    let match: TextParagraph | undefined;
    for (let i = paragraphs.length - 1; i >= 0; i--) {
      const cand = paragraphs[i];
      const candLines = cand.text.split('\n').length;
      const candBottom = cand.yTop + candLines * cand.fontSize * cand.lineHeight;
      const dy = line.yTop - candBottom;
      if (dy > cand.fontSize * 2.5) continue;
      const sameSize = Math.abs(cand.fontSize - line.fontSize) <= Math.max(1.5, cand.fontSize * 0.12);
      const sameStyle = cand.bold === line.bold && cand.italic === line.italic && cand.fontFamily === line.fontFamily;
      const sameLeft = Math.abs(cand.x - line.x) <= Math.max(24, cand.fontSize * 1.8);
      const closeVert = dy >= -cand.fontSize * 0.5 && dy <= cand.fontSize * 0.95;
      if (sameSize && sameStyle && sameLeft && closeVert) {
        match = cand;
        break;
      }
    }

    if (match) {
      match.text += `\n${text}`;
      match.lineMetrics.push({ x: line.x, right: line.right, wordCount: text.split(/\s+/).length });
      const lineW = Math.max(line.right - Math.min(match.x, line.x), line.fontSize * 2);
      match.x = Math.min(match.x, line.x);
      match.width = Math.max(match.width, lineW);
    } else {
      paragraphs.push({
        x: Math.max(0, line.x),
        yTop: Math.max(0, line.yTop),
        width: Math.max(line.right - line.x + line.fontSize * 0.6, line.fontSize * 2),
        fontSize: line.fontSize,
        lineHeight: 1.32,
        fontFamily: line.fontFamily,
        bold: line.bold,
        italic: line.italic,
        text,
        align: 'left',
        lineMetrics: [{ x: line.x, right: line.right, wordCount: text.split(/\s+/).length }],
      });
    }
  }

  // Detect justified paragraphs when >= 2 non-last lines share aligned left & right edges.
  for (const p of paragraphs) {
    if (p.lineMetrics.length >= 3) {
      const body = p.lineMetrics.slice(0, -1);
      const last = p.lineMetrics[p.lineMetrics.length - 1];
      const tol = Math.max(4, p.fontSize * 0.65);
      const minL = Math.min(...body.map((m) => m.x));
      const maxL = Math.max(...body.map((m) => m.x));
      const minR = Math.min(...body.map((m) => m.right));
      const maxR = Math.max(...body.map((m) => m.right));
      const colW = maxR - minL;
      const enoughWords = body.every((m) => m.wordCount >= 2);
      if (enoughWords && colW >= p.fontSize * 8 && maxL - minL <= tol && maxR - minR <= tol) {
        const lastShort = last.right < minR - p.fontSize * 1.5;
        const centerDiff = Math.abs((last.x + last.right) / 2 - (minL + maxR) / 2);
        if (lastShort && last.x > minL + tol && Math.abs(last.right - maxR) <= tol) p.align = 'justify-right';
        else if (lastShort && last.x > minL + tol && centerDiff <= tol) p.align = 'justify-center';
        else p.align = 'justify-left';
        p.width = Math.max(colW, last.right - minL);
      }
    }
  }

  // Clamp boxes within page width so Designer layers stay neat.
  for (const p of paragraphs) {
    const maxW = Math.max(40, viewport.width - p.x - 4);
    p.width = Math.min(Math.max(40, Math.ceil(p.width)), Math.ceil(maxW));
  }
  return paragraphs;
}

function inferHeadingLevel(block: TextParagraph, medianSize: number): 1 | 2 | 3 | 4 | undefined {
  if (block.text.length > 160 || block.text.includes('\n')) return undefined;
  const ratio = block.fontSize / Math.max(8, medianSize);
  if (ratio >= 1.8) return 1;
  if (ratio >= 1.45) return 2;
  if (ratio >= 1.2 || (block.bold && ratio >= 1.08 && block.text.length <= 90)) return 3;
  return undefined;
}

function inferPageRole(title: string | undefined, pageNumber: number, totalPages: number): PageRole | undefined {
  if (pageNumber === 1) return 'cover';
  if (totalPages > 2 && pageNumber === totalPages && title && /back|colophon|credits/i.test(title)) return 'back-cover';
  if (title && /\b(contents|table of contents|índice|indice|toc)\b/i.test(title)) return 'toc';
  if (title && /\b(appendix|apéndice|apendice|glossary|glosario)\b/i.test(title)) return 'appendix';
  if (title) return 'section';
  return undefined;
}

function flattenOutlineToPageMap(nodes: readonly PdfOutlineNode[], out = new Map<number, string>()): Map<number, string> {
  for (const n of nodes) {
    if (n.pageNumber && n.title && !out.has(n.pageNumber)) out.set(n.pageNumber, n.title.slice(0, 72));
    if (n.children.length) flattenOutlineToPageMap(n.children, out);
  }
  return out;
}

async function pageHasVisualGraphics(
  pdfPage: { getOperatorList: () => Promise<{ fnArray: number[] }> },
  ops: Record<string, number> | undefined,
): Promise<boolean> {
  if (!ops) return false;
  try {
    const list = await pdfPage.getOperatorList();
    const imageOps = new Set<number>(
      [
        ops.paintImageXObject,
        ops.paintInlineImageXObject,
        ops.paintImageMaskXObject,
        ops.paintJpegXObject,
      ].filter((v): v is number => typeof v === 'number'),
    );
    for (const fn of list.fnArray) {
      if (imageOps.has(fn)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** Import a PDF binary into a native multi-page Designer document with editable TextLayers. */
export async function importPdfToDesignDoc(
  bytes: Uint8Array,
  name: string,
  opts: PdfImportOptions = {},
): Promise<PdfImportResult> {
  const mode: PdfImportMode = opts.mode ?? 'editable';
  const maxSide = Math.max(256, Math.min(4096, Math.floor(opts.maxCanvasSide ?? DEFAULT_MAX_CANVAS_SIDE)));
  const baseName = name.replace(/\.pdf$/i, '').trim() || 'PDF Document';

  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const pdf = await task.promise;
    const totalPdfPages = pdf.numPages;
    if (totalPdfPages < 1) throw new Error('This PDF has no pages.');

    const startPage = Math.max(1, Math.min(totalPdfPages, Math.floor(opts.startPage ?? 1)));
    const defaultEnd = Math.min(totalPdfPages, startPage + DEFAULT_DESIGNER_PDF_PAGES - 1);
    const requestedEnd = opts.endPage !== undefined ? Math.floor(opts.endPage) : defaultEnd;
    const endPage = Math.max(startPage, Math.min(totalPdfPages, startPage + MAX_DESIGNER_PDF_PAGES - 1, requestedEnd));

    const rawOutline = await pdf.getOutline().catch(() => null);
    const outlineMap = flattenOutlineToPageMap(await resolveOutlineNodes(pdf, rawOutline));
    const firstPage = await pdf.getPage(startPage);
    const firstRaw = firstPage.getViewport({ scale: 96 / 72 });
    const firstClamp = Math.min(1, maxSide / Math.max(firstRaw.width, firstRaw.height, 1));
    let design = D.createDoc(
      baseName,
      Math.max(100, Math.round(firstRaw.width * firstClamp)),
      Math.max(100, Math.round(firstRaw.height * firstClamp)),
      '#ffffff',
    );
    const buffers = new Map<string, HTMLCanvasElement>();

    let textLayers = 0;
    let rasterLayers = 0;
    let outlineMatched = 0;
    const canRenderCanvas = !opts.skipRaster && typeof document !== 'undefined';

    for (let p = startPage; p <= endPage; p++) {
      const pdfPage = p === startPage ? firstPage : await pdf.getPage(p);
      const rawVp = pdfPage.getViewport({ scale: 96 / 72 });
      const clamp = Math.min(1, maxSide / Math.max(rawVp.width, rawVp.height, 1));
      const vp = pdfPage.getViewport({ scale: (96 / 72) * clamp });
      const w = Math.max(100, Math.round(vp.width));
      const h = Math.max(100, Math.round(vp.height));

      const outlineTitle = outlineMap.get(p);
      if (outlineTitle) outlineMatched++;
      const pageName = outlineTitle || `Page ${p}`;
      const role = inferPageRole(outlineTitle, p, totalPdfPages);

      let page = pagesOf(design)[0];
      if (p === startPage) {
        design = setPageProps(design, page.id, { name: pageName, ...(role ? { role } : {}) });
        page = pagesOf(design)[0];
      } else {
        const added = addPage(design, {
          width: w,
          height: h,
          background: '#ffffff',
          name: pageName,
          ...(role ? { role } : {}),
        });
        design = added.doc;
        page = added.page;
      }

      let blocks: TextParagraph[] = [];
      if (mode !== 'raster') {
        const content = await pdfPage.getTextContent();
        blocks = buildEditableTextBlocks(content.items, content.styles as Record<string, RawPdfStyle> | undefined, vp);
      }

      const hasImages = mode === 'editable' && blocks.length > 0
        ? await pageHasVisualGraphics(pdfPage, (pdfjs as { OPS?: Record<string, number> }).OPS)
        : false;
      const needsRaster = mode === 'raster' || mode === 'hybrid' || blocks.length === 0 || hasImages;

      if (needsRaster && canRenderCanvas) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await pdfPage.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          const isRef = mode !== 'raster' && blocks.length > 0;
          const layer = {
            ...D.newRasterLayer(
              isRef ? `Page ${p} (Reference)` : `Page ${p}`,
              { x: page.x, y: page.y, width: w, height: h },
              { width: w, height: h },
            ),
            locked: isRef,
            visible: !(isRef && mode === 'editable'),
            opacity: isRef && mode === 'hybrid' ? 0.45 : 1,
          };
          buffers.set(layer.id, canvas);
          design = D.insertLayer(design, layer, 'top');
          rasterLayers++;
        }
      }

      if (blocks.length > 0) {
        const sizes = blocks.map((b) => b.fontSize).sort((a, b) => a - b);
        const medianSize = sizes[Math.floor(sizes.length / 2)] ?? 14;
        for (let bi = 0; bi < blocks.length; bi++) {
          const b = blocks[bi];
          const headingLevel = inferHeadingLevel(b, medianSize);
          const style: Partial<TextStyle> = {
            fontFamily: b.fontFamily,
            fontSize: Math.max(8, Math.round(b.fontSize)),
            fontWeight: b.bold ? 700 : 400,
            italic: b.italic,
            color: '#111115',
            align: b.align,
            lineHeight: b.lineHeight,
            ...(headingLevel ? { headingLevel } : {}),
          };
          const label = b.text.replace(/\s+/g, ' ').slice(0, 28) || `P${p} Text ${bi + 1}`;
          const layer = D.newTextLayer(
            label,
            b.text,
            { x: page.x + Math.round(b.x), y: page.y + Math.round(b.yTop), width: b.width },
            style,
          );
          design = D.insertLayer(design, layer, 'top');
          textLayers++;
        }
      }
    }

    return {
      doc: design,
      buffers,
      report: {
        totalPdfPages,
        importedPages: endPage - startPage + 1,
        startPage,
        endPage,
        mode,
        textLayers,
        rasterLayers,
        outlineMatched,
      },
    };
  } finally {
    await task.destroy();
  }
}
