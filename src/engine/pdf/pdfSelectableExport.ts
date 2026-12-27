import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import type { DesignDoc, RasterLayer, TextLayer, VectorLayer } from '../types';
import { loadBundledFont } from '../design/exportFontFiles';
import { woffToSfnt } from '../design/exportText';
import { partitionLayersByPage } from '../design/pageOps';
import { activePageOf, pagesOf } from '../design/pages';
import { getBuffer } from '../design/raster';
import { indentOffsetPx } from '../design/richText';
import { applyMetadata, parseCssRgba, slugPart, wrapPdfText } from './pdfOps';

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
  /** Optional WOFF/TTF font loader override (defaults to bundled Inter WOFF converted to SFNT). */
  fontBytes?: (family: string, weight: number) => Promise<Uint8Array | null> | Uint8Array | null;
}

export interface SearchablePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  textLayersExported: number;
  filename: string;
}

const PX_TO_PT = 72 / 96;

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

async function canvasToPngBytes(layer: RasterLayer): Promise<Uint8Array | null> {
  const buf = getBuffer(layer.id);
  if (!buf || typeof buf.toBlob !== 'function') return null;
  const blob = await new Promise<Blob | null>((resolve) => buf.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

function intersectsPage(minX: number, minY: number, w: number, h: number, pageX: number, pageY: number, pageW: number, pageH: number): boolean {
  return minX + w >= pageX && minX <= pageX + pageW && minY + h >= pageY && minY <= pageY + pageH;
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

    const minX = Math.min(s.x, s.x + s.w);
    const minY = Math.min(s.y, s.y + s.h);
    const w = Math.abs(s.w);
    const h = Math.abs(s.h);

    if (s.type === 'rect') {
      if (w <= 0 || h <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      pdfPage.drawRectangle({
        x: (minX - pageX) * PX_TO_PT,
        y: (pageH - (minY - pageY) - h) * PX_TO_PT,
        width: w * PX_TO_PT,
        height: h * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha } : {}),
      });
    } else if (s.type === 'ellipse') {
      if (w <= 0 || h <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      pdfPage.drawEllipse({
        x: (s.x + s.w / 2 - pageX) * PX_TO_PT,
        y: (pageH - (s.y + s.h / 2 - pageY)) * PX_TO_PT,
        xScale: (w / 2) * PX_TO_PT,
        yScale: (h / 2) * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha } : {}),
      });
    } else if (s.type === 'line') {
      if (!strokeRgb || borderWidth <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      pdfPage.drawLine({
        start: { x: (s.x - pageX) * PX_TO_PT, y: (pageH - (s.y - pageY)) * PX_TO_PT },
        end: { x: (s.x + s.w - pageX) * PX_TO_PT, y: (pageH - (s.y + s.h - pageY)) * PX_TO_PT },
        thickness: borderWidth,
        color: strokeRgb,
        opacity: strokeAlpha,
      });
    } else if (s.type === 'path' && s.d) {
      if (w > 0 && h > 0 && !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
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

function formatListText(layer: TextLayer): string {
  const raw = layer.text ?? '';
  if (layer.listStyle !== 'bullet' && layer.listStyle !== 'number') return raw;
  let num = 0;
  return raw
    .split('\n')
    .map((ln) => {
      if (!ln.trim()) return ln;
      return layer.listStyle === 'bullet' ? `• ${ln}` : `${++num}. ${ln}`;
    })
    .join('\n');
}

async function loadDefaultInterWoff(weight: number): Promise<Uint8Array | null> {
  return loadBundledFont('Inter', weight);
}

function wrapEmbeddedText(raw: string, font: PDFFont, fontSizePt: number, maxWidthPt: number): string[] {
  const safe = raw.normalize('NFC').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, ' ').replace(/\u00A0/g, ' ');
  const out: string[] = [];
  for (const para of safe.split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    const words = para.split(/\s+/);
    let cur = words[0] ?? '';
    for (let i = 1; i < words.length; i++) {
      const next = `${cur} ${words[i]}`;
      if (maxWidthPt <= 0 || font.widthOfTextAtSize(next, fontSizePt) <= maxWidthPt) cur = next;
      else { out.push(cur); cur = words[i]; }
    }
    out.push(cur);
  }
  return out;
}

/** Export a Designer document to a standard multi-page searchable PDF with embedded TrueType fonts & selectable text. */
export async function exportDocToSearchablePdf(
  doc: DesignDoc,
  opts: SearchablePdfOptions = {},
): Promise<SearchablePdfResult> {
  const all = pagesOf(doc);
  const selectedPages = opts.allPages
    ? all
    : [opts.pageId ? (all.find((p) => p.id === opts.pageId) ?? activePageOf(doc)) : activePageOf(doc)];

  const visibleLayers = doc.layers.filter((l) => l.visible && l.type !== 'fx');
  const layersByPage = partitionLayersByPage(visibleLayers, all);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const stdFontCache = new Map<FontKey, PDFFont>();
  const embeddedCache = new Map<string, PDFFont | null>();

  const getFont = async (layer: TextLayer): Promise<{ font: PDFFont; embedded: boolean }> => {
    const key = pickFontKey(layer);
    const isSansNormal = key === 'sans' || key === 'sansB';
    if (isSansNormal) {
      const weight = Math.min(900, Math.max(100, Math.round((layer.fontWeight || 400) / 100) * 100));
      const cacheKey = `Inter:${weight}`;
      if (!embeddedCache.has(cacheKey)) {
        try {
          const woff = opts.fontBytes
            ? await opts.fontBytes(layer.fontFamily || 'Inter', weight)
            : await loadDefaultInterWoff(weight);
          if (woff) {
            const sfnt = woffToSfnt(woff);
            embeddedCache.set(cacheKey, await pdfDoc.embedFont(sfnt, { subset: true }));
          } else {
            embeddedCache.set(cacheKey, null);
          }
        } catch {
          embeddedCache.set(cacheKey, null);
        }
      }
      const embeddedFont = embeddedCache.get(cacheKey);
      if (embeddedFont) return { font: embeddedFont, embedded: true };
    }
    let f = stdFontCache.get(key);
    if (!f) {
      f = await pdfDoc.embedFont(FONT_MAP[key]);
      stdFontCache.set(key, f);
    }
    return { font: f, embedded: false };
  };

  let textLayersExported = 0;

  for (const pg of selectedPages) {
    const wPt = Math.max(36, pg.width * PX_TO_PT);
    const hPt = Math.max(36, pg.height * PX_TO_PT);
    const pdfPage = pdfDoc.addPage([wPt, hPt]);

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

    const pageLayers = layersByPage.get(pg.id) ?? [];
    for (const layer of pageLayers) {
      if (layer.type === 'raster') {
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
        const text = formatListText(layer);
        if (!text.trim()) continue;

        const { font, embedded } = await getFont(layer);
        const fontSizePt = Math.max(4, (layer.fontSize || 16) * PX_TO_PT);
        const lineHeightPt = fontSizePt * (layer.lineHeight || 1.3);
        const indentPt = indentOffsetPx(layer) * PX_TO_PT;
        const boxWidthPt = layer.width > 0 ? Math.max(0, layer.width * PX_TO_PT - indentPt) : 0;
        let lines: string[];
        if (embedded) {
          try {
            lines = wrapEmbeddedText(text, font, fontSizePt, boxWidthPt);
          } catch {
            lines = wrapPdfText(text, font, fontSizePt, boxWidthPt);
          }
        } else {
          lines = wrapPdfText(text, font, fontSizePt, boxWidthPt);
        }
        const rgba = parseCssRgba(layer.color, [0.07, 0.07, 0.09, 1]);
        const opacity = Math.max(0, Math.min(1, (layer.opacity ?? 1) * (layer.colorOpacity ?? 1) * rgba[3]));
        if (opacity <= 0) continue;
        const color = rgb(rgba[0], rgba[1], rgba[2]);
        const baseXPt = (layer.x - pg.x) * PX_TO_PT + indentPt;
        const topYPt = (pg.height - (layer.y - pg.y)) * PX_TO_PT;

        let drewLine = false;
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          if (!line) continue;
          const lw = font.widthOfTextAtSize(line, fontSizePt);
          let xPt = baseXPt;
          if (boxWidthPt > 0 && (layer.align === 'center' || layer.align === 'right')) {
            xPt = layer.align === 'center' ? baseXPt + (boxWidthPt - lw) / 2 : baseXPt + boxWidthPt - lw;
          }
          const yPt = topYPt - fontSizePt * 0.85 - li * lineHeightPt;
          if (yPt < -fontSizePt || yPt > hPt + fontSizePt || xPt + lw < 0 || xPt > wPt) continue;
          pdfPage.drawText(line, { x: xPt, y: yPt, size: fontSizePt, font, color, opacity });
          drewLine = true;
        }
        if (drewLine) textLayersExported++;
      }
    }
  }

  applyMetadata(pdfDoc, {
    title: doc.name || 'Untitled',
    creator: 'Open Gen Studio',
    producer: 'Open Gen Studio PDF Studio',
    author: opts.author,
    subject: opts.subject,
    keywords: opts.keywords,
  });

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return {
    bytes,
    pageCount: pdfDoc.getPageCount(),
    textLayersExported,
    filename: `${slugPart(doc.name || 'document', 'document')}.pdf`,
  };
}
