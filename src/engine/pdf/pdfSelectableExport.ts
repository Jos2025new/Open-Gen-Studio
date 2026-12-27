import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import type { DesignDoc, RasterLayer, TextLayer, VectorLayer } from '../types';
import { activePageOf, pagesOf } from '../design/pages';
import { getBuffer } from '../design/raster';
import { toWinAnsiSafe } from './pdfOps';

/*
 * Industry-standard searchable PDF 1.7 exporter for Designer documents:
 * exports every page (or active page) with real selectable/searchable PDF text,
 * vector shapes, embedded raster images, and standard PDF metadata.
 * Complements ISO 15930-7 PDF/X-4 press export (which outlines text for print).
 */

export interface SearchablePdfOptions {
  allPages?: boolean;
  pageId?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  /** Optional PNG bytes provider for raster layers (used in headless/Node tests). */
  rasterPng?: (layer: RasterLayer) => Promise<Uint8Array | null> | Uint8Array | null;
}

export interface SearchablePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  textLayersExported: number;
  filename: string;
}

const PX_TO_PT = 72 / 96;

function parseCssRgba(
  color: string | null | undefined,
  fallback: [number, number, number, number] = [0.07, 0.07, 0.09, 1],
): [number, number, number, number] {
  if (!color) return fallback;
  const s = color.trim();
  if (/^transparent$/i.test(s)) return [0, 0, 0, 0];
  const hm = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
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

type FontKey = 'sans' | 'sansB' | 'sansI' | 'sansBI' | 'serif' | 'serifB' | 'serifI' | 'serifBI' | 'mono' | 'monoB';

function pickFontKey(layer: TextLayer): FontKey {
  const fam = (layer.fontFamily || '').toLowerCase();
  const bold = (layer.fontWeight ?? 400) >= 600;
  const italic = !!layer.italic;
  if (/mono|courier|code|menlo|consolas/.test(fam)) return bold ? 'monoB' : 'mono';
  if (/serif|georgia|times|garamond/.test(fam) && !/sans/.test(fam)) {
    if (bold && italic) return 'serifBI';
    if (bold) return 'serifB';
    if (italic) return 'serifI';
    return 'serif';
  }
  if (bold && italic) return 'sansBI';
  if (bold) return 'sansB';
  if (italic) return 'sansI';
  return 'sans';
}

const FONT_MAP: Record<FontKey, StandardFonts> = {
  sans: StandardFonts.Helvetica,
  sansB: StandardFonts.HelveticaBold,
  sansI: StandardFonts.HelveticaOblique,
  sansBI: StandardFonts.HelveticaBoldOblique,
  serif: StandardFonts.TimesRoman,
  serifB: StandardFonts.TimesRomanBold,
  serifI: StandardFonts.TimesRomanItalic,
  serifBI: StandardFonts.TimesRomanBoldItalic,
  mono: StandardFonts.Courier,
  monoB: StandardFonts.CourierBold,
};

function wrapPdfText(raw: string, font: PDFFont, fontSizePt: number, maxWidthPt: number): string[] {
  const out: string[] = [];
  const paragraphs = toWinAnsiSafe(raw).replace(/\r\n/g, '\n').split('\n');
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

async function canvasToPngBytes(layer: RasterLayer): Promise<Uint8Array | null> {
  const buf = getBuffer(layer.id);
  if (!buf || typeof buf.toBlob !== 'function') return null;
  const blob = await new Promise<Blob | null>((resolve) => buf.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

function drawVectorLayerOnPdf(
  pdfPage: PDFPage,
  layer: VectorLayer,
  pageX: number,
  pageY: number,
  pageW: number,
  pageH: number,
): void {
  const opacity = Math.max(0, Math.min(1, layer.opacity ?? 1));
  const pageRight = pageX + pageW;
  const pageBottom = pageY + pageH;

  for (const s of layer.shapes) {
    if (s.hidden || s.isClip) continue;
    const fillRgba = s.fill ? parseCssRgba(s.fill, [0, 0, 0, 0]) : null;
    const fillAlpha = fillRgba ? opacity * (s.fillOpacity ?? 1) * fillRgba[3] : 0;
    const fillRgb = fillRgba && fillAlpha > 0 ? rgb(fillRgba[0], fillRgba[1], fillRgba[2]) : undefined;

    const strokeRgba = s.stroke && s.strokeWidth > 0 ? parseCssRgba(s.stroke, [0, 0, 0, 0]) : null;
    const strokeAlpha = strokeRgba ? opacity * (s.strokeOpacity ?? 1) * strokeRgba[3] : 0;
    const strokeRgb = strokeRgba && strokeAlpha > 0 ? rgb(strokeRgba[0], strokeRgba[1], strokeRgba[2]) : undefined;
    const borderWidth = strokeRgb ? s.strokeWidth * PX_TO_PT : 0;
    if (!fillRgb && !strokeRgb) continue;

    if (s.type === 'rect') {
      const minX = Math.min(s.x, s.x + s.w);
      const minY = Math.min(s.y, s.y + s.h);
      const w = Math.abs(s.w);
      const h = Math.abs(s.h);
      if (w <= 0 || h <= 0) continue;
      if (minX + w < pageX || minX > pageRight || minY + h < pageY || minY > pageBottom) continue;
      pdfPage.drawRectangle({
        x: (minX - pageX) * PX_TO_PT,
        y: (pageH - (minY - pageY) - h) * PX_TO_PT,
        width: w * PX_TO_PT,
        height: h * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha } : {}),
      });
    } else if (s.type === 'ellipse') {
      const minX = Math.min(s.x, s.x + s.w);
      const minY = Math.min(s.y, s.y + s.h);
      const w = Math.abs(s.w);
      const h = Math.abs(s.h);
      if (w <= 0 || h <= 0) continue;
      if (minX + w < pageX || minX > pageRight || minY + h < pageY || minY > pageBottom) continue;
      const cx = (s.x + s.w / 2 - pageX) * PX_TO_PT;
      const cy = (pageH - (s.y + s.h / 2 - pageY)) * PX_TO_PT;
      pdfPage.drawEllipse({
        x: cx,
        y: cy,
        xScale: (w / 2) * PX_TO_PT,
        yScale: (h / 2) * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha } : {}),
      });
    } else if (s.type === 'line') {
      if (!strokeRgb || borderWidth <= 0) continue;
      const minX = Math.min(s.x, s.x + s.w);
      const maxX = Math.max(s.x, s.x + s.w);
      const minY = Math.min(s.y, s.y + s.h);
      const maxY = Math.max(s.y, s.y + s.h);
      if (maxX < pageX || minX > pageRight || maxY < pageY || minY > pageBottom) continue;
      pdfPage.drawLine({
        start: { x: (s.x - pageX) * PX_TO_PT, y: (pageH - (s.y - pageY)) * PX_TO_PT },
        end: { x: (s.x + s.w - pageX) * PX_TO_PT, y: (pageH - (s.y + s.h - pageY)) * PX_TO_PT },
        thickness: borderWidth,
        color: strokeRgb,
        opacity: strokeAlpha,
      });
    } else if (s.type === 'path' && s.d) {
      const minX = Math.min(s.x, s.x + s.w);
      const minY = Math.min(s.y, s.y + s.h);
      const w = Math.abs(s.w);
      const h = Math.abs(s.h);
      if (w > 0 && h > 0 && (minX + w < pageX || minX > pageRight || minY + h < pageY || minY > pageBottom)) continue;
      try {
        pdfPage.drawSvgPath(s.d, {
          x: -pageX * PX_TO_PT,
          y: (pageH + pageY) * PX_TO_PT,
          scale: PX_TO_PT,
          ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
          ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha } : {}),
        });
      } catch {
        // Skip unsupported SVG path commands gracefully
      }
    }
  }
}

/** Export a Designer document to a standard multi-page searchable PDF with selectable text. */
export async function exportDocToSearchablePdf(
  doc: DesignDoc,
  opts: SearchablePdfOptions = {},
): Promise<SearchablePdfResult> {
  const all = pagesOf(doc);
  const selectedPages = opts.allPages
    ? all
    : [opts.pageId ? (all.find((p) => p.id === opts.pageId) ?? activePageOf(doc)) : activePageOf(doc)];

  const pdfDoc = await PDFDocument.create();
  const fontCache = new Map<FontKey, PDFFont>();
  const getFont = async (key: FontKey): Promise<PDFFont> => {
    let f = fontCache.get(key);
    if (!f) {
      f = await pdfDoc.embedFont(FONT_MAP[key]);
      fontCache.set(key, f);
    }
    return f;
  };

  let textLayersExported = 0;

  for (const pg of selectedPages) {
    const wPt = Math.max(36, pg.width * PX_TO_PT);
    const hPt = Math.max(36, pg.height * PX_TO_PT);
    const pdfPage = pdfDoc.addPage([wPt, hPt]);
    const pageRight = pg.x + pg.width;
    const pageBottom = pg.y + pg.height;

    if (pg.background && !/^transparent$/i.test(pg.background.trim())) {
      const bg = parseCssRgba(pg.background, [1, 1, 1, 1]);
      if (bg[3] > 0) {
        pdfPage.drawRectangle({
          x: 0,
          y: 0,
          width: wPt,
          height: hPt,
          color: rgb(bg[0], bg[1], bg[2]),
          opacity: bg[3],
        });
      }
    }

    for (const layer of doc.layers) {
      if (!layer.visible || layer.type === 'fx') continue;

      if (layer.type === 'raster') {
        if (layer.x + layer.width < pg.x || layer.x > pageRight || layer.y + layer.height < pg.y || layer.y > pageBottom) continue;
        const pngBytes = opts.rasterPng ? await opts.rasterPng(layer) : await canvasToPngBytes(layer);
        if (!pngBytes) continue;
        try {
          const img = await pdfDoc.embedPng(pngBytes);
          pdfPage.drawImage(img, {
            x: (layer.x - pg.x) * PX_TO_PT,
            y: (pg.height - (layer.y - pg.y) - layer.height) * PX_TO_PT,
            width: layer.width * PX_TO_PT,
            height: layer.height * PX_TO_PT,
            opacity: Math.max(0, Math.min(1, layer.opacity ?? 1)),
          });
        } catch {
          // Ignore non-PNG or empty buffers
        }
      } else if (layer.type === 'vector') {
        drawVectorLayerOnPdf(pdfPage, layer, pg.x, pg.y, pg.width, pg.height);
      } else if (layer.type === 'text') {
        const text = layer.text ?? '';
        if (!text.trim()) continue;
        const estW = layer.width > 0 ? layer.width : pg.width;
        if (layer.x + estW < pg.x || layer.x > pageRight || layer.y > pageBottom) continue;

        const font = await getFont(pickFontKey(layer));
        const fontSizePt = Math.max(4, (layer.fontSize || 16) * PX_TO_PT);
        const lineHeightPt = fontSizePt * (layer.lineHeight || 1.3);
        const boxWidthPt = layer.width > 0 ? layer.width * PX_TO_PT : 0;
        const lines = wrapPdfText(text, font, fontSizePt, boxWidthPt);
        const rgba = parseCssRgba(layer.color, [0.07, 0.07, 0.09, 1]);
        const opacity = Math.max(0, Math.min(1, (layer.opacity ?? 1) * (layer.colorOpacity ?? 1) * rgba[3]));
        if (opacity <= 0) continue;
        const color = rgb(rgba[0], rgba[1], rgba[2]);
        const baseXPt = (layer.x - pg.x) * PX_TO_PT;
        const topYPt = (pg.height - (layer.y - pg.y)) * PX_TO_PT;

        let drewLine = false;
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          if (!line) continue;
          let xPt = baseXPt;
          if (boxWidthPt > 0 && (layer.align === 'center' || layer.align === 'right')) {
            const lw = font.widthOfTextAtSize(line, fontSizePt);
            xPt = layer.align === 'center' ? baseXPt + (boxWidthPt - lw) / 2 : baseXPt + boxWidthPt - lw;
          }
          const yPt = topYPt - fontSizePt * 0.85 - li * lineHeightPt;
          if (yPt < -fontSizePt || yPt > hPt + fontSizePt) continue;
          pdfPage.drawText(line, { x: xPt, y: yPt, size: fontSizePt, font, color, opacity });
          drewLine = true;
        }
        if (drewLine) textLayersExported++;
      }
    }
  }

  pdfDoc.setTitle(doc.name || 'Untitled');
  pdfDoc.setCreator('Open Gen Studio');
  pdfDoc.setProducer('Open Gen Studio PDF Studio');
  if (opts.author) pdfDoc.setAuthor(opts.author);
  if (opts.subject) pdfDoc.setSubject(opts.subject);
  if (opts.keywords?.length) pdfDoc.setKeywords(opts.keywords);

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  const slug = (doc.name || 'document').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';
  return {
    bytes,
    pageCount: pdfDoc.getPageCount(),
    textLayersExported,
    filename: `${slug}.pdf`,
  };
}
