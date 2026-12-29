import fontkit from '@pdf-lib/fontkit';
import {
  beginText,
  endText,
  LineCapStyle,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  setCharacterSqueeze,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setTextMatrix,
  StandardFonts,
  type PDFDict,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import type { TextRun } from '../color/paintTypes';
import type { DesignDoc, RasterLayer, TextLayer, VectorLayer, VectorShape } from '../types';
import { loadBundledFont } from '../design/exportFontFiles';
import { woffToSfnt } from '../design/exportText';
import { IDENTITY, multiply } from '../design/matrix';
import { partitionLayersByPage } from '../design/pageOps';
import { activePageOf, pagesOf } from '../design/pages';
import { pathTransform } from '../design/path';
import { getBuffer } from '../design/raster';
import { indentOffsetPx } from '../design/richText';
import { cornerRadii, roundRectPath } from '../design/shapeLook';
import { shapeMatrix } from '../design/shapeTransform';
import { normalizePath } from '../design/svgImport/pathData';
import { hasStyledRuns, lineOffsetInRaw, splitLineRuns } from '../design/textLayout';
import {
  PX_TO_PT,
  computeLineJustification,
  forEachSpacedPiece,
  listMarkerEnd,
  needsJustifyTransform,
  resolveParagraph,
  splitGraphemes,
} from '../design/textJustify';
import { applyMetadata, parseCssRgba, slugPart, toWinAnsiSafe } from './pdfOps';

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

type FontKey = 'sans' | 'sansB' | 'sansI' | 'sansBI' | 'serif' | 'serifB' | 'serifI' | 'serifBI' | 'mono' | 'monoB';

function pickFontKey(layer: TextLayer, run?: TextRun): FontKey {
  const fam = (layer.fontFamily || '').toLowerCase();
  const bold = run?.bold ? true : (layer.fontWeight ?? 400) >= 600;
  const italic = run?.italic ?? Boolean(layer.italic);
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

function pdfLineCap(cap: VectorShape['cap']): LineCapStyle {
  if (cap === 'round') return LineCapStyle.Round;
  if (cap === 'square') return LineCapStyle.Projecting;
  return LineCapStyle.Butt;
}

function pdfDashOpts(s: VectorShape, borderWidth: number): { borderDashArray?: number[]; borderDashPhase?: number } {
  if (!s.dash?.length || !(borderWidth > 0)) return {};
  return {
    borderDashArray: s.dash.map((d) => Math.max(0, d * borderWidth)),
    ...(s.dashOffset ? { borderDashPhase: s.dashOffset * borderWidth } : {}),
  };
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
    const dash = pdfDashOpts(s, borderWidth);
    const cap = pdfLineCap(s.cap);

    if (s.type === 'rect') {
      if (w <= 0 || h <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      const radii = cornerRadii(s);
      if (s.rot || radii.rx > 0 || radii.ry > 0) {
        const rawD = roundRectPath({ x: minX, y: minY, w, h }, radii.rx, radii.ry, false, s.smooth);
        // Pre-scale path geometry to PDF pt so drawSvgPath runs at scale=1 (prevents pdf-lib double-scaling w and d by PX_TO_PT^2).
        const ptMat = multiply([PX_TO_PT, 0, 0, PX_TO_PT, 0, 0], s.rot ? shapeMatrix(s) : IDENTITY);
        const norm = normalizePath(rawD, ptMat);
        if (norm) {
          try {
            pdfPage.drawSvgPath(norm.d, {
              x: -pageX * PX_TO_PT,
              y: (pageH + pageY) * PX_TO_PT,
              ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
              ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha, borderLineCap: cap, ...dash } : {}),
            });
          } catch {
            // Skip unsupported SVG path commands gracefully
          }
        }
        continue;
      }
      pdfPage.drawRectangle({
        x: (minX - pageX) * PX_TO_PT,
        y: (pageH - (minY - pageY) - h) * PX_TO_PT,
        width: w * PX_TO_PT,
        height: h * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha, borderLineCap: cap, ...dash } : {}),
      });
    } else if (s.type === 'ellipse') {
      if (w <= 0 || h <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      pdfPage.drawEllipse({
        x: (s.x + s.w / 2 - pageX) * PX_TO_PT,
        y: (pageH - (s.y + s.h / 2 - pageY)) * PX_TO_PT,
        xScale: (w / 2) * PX_TO_PT,
        yScale: (h / 2) * PX_TO_PT,
        ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
        ...(strokeRgb && borderWidth > 0 ? { borderColor: strokeRgb, borderWidth, borderOpacity: strokeAlpha, borderLineCap: cap, ...dash } : {}),
      });
    } else if (s.type === 'line') {
      if (!strokeRgb || borderWidth <= 0 || !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      pdfPage.drawLine({
        start: { x: (s.x - pageX) * PX_TO_PT, y: (pageH - (s.y - pageY)) * PX_TO_PT },
        end: { x: (s.x + s.w - pageX) * PX_TO_PT, y: (pageH - (s.y + s.h - pageY)) * PX_TO_PT },
        thickness: borderWidth,
        color: strokeRgb,
        opacity: strokeAlpha,
        lineCap: cap,
        ...(dash.borderDashArray ? { dashArray: dash.borderDashArray } : {}),
        ...(dash.borderDashPhase != null ? { dashPhase: dash.borderDashPhase } : {}),
      });
    } else if (s.type === 'path' && s.d) {
      if (w > 0 && h > 0 && !intersectsPage(minX, minY, w, h, pageX, pageY, pageW, pageH)) continue;
      try {
        const t = pathTransform(s);
        const pageMat = multiply(s.rot ? shapeMatrix(s) : IDENTITY, [t.sx, 0, 0, t.sy, t.tx, t.ty]);
        // Pre-scale to PDF pt and call drawSvgPath with scale=1 so strokeWidth and dashArray are not scaled twice by pdf-lib.
        const ptMat = multiply([PX_TO_PT, 0, 0, PX_TO_PT, 0, 0], pageMat);
        const norm = normalizePath(s.d, ptMat);
        const scaleFactor = s.scaleStroke ? Math.sqrt(Math.abs(t.sx * t.sy)) : 1;
        const pathBorderWidth = borderWidth * scaleFactor;
        const pathDash = pdfDashOpts(s, pathBorderWidth);
        if (norm) {
          pdfPage.drawSvgPath(norm.d, {
            x: -pageX * PX_TO_PT,
            y: (pageH + pageY) * PX_TO_PT,
            ...(fillRgb ? { color: fillRgb, opacity: fillAlpha } : {}),
            ...(strokeRgb && pathBorderWidth > 0 ? { borderColor: strokeRgb, borderWidth: pathBorderWidth, borderOpacity: strokeAlpha, borderLineCap: cap, ...pathDash } : {}),
          });
        }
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

interface PdfWrappedLine {
  text: string;
  isFirstLine: boolean;
  isLastLine: boolean;
  leftInsetPt: number;
  rightInsetPt: number;
  yOffsetPt: number;
  boxWidthPt: number;
}

function wrapPdfLines(
  raw: string,
  font: PDFFont,
  fontSizePt: number,
  layer: TextLayer,
  lineHeightPt: number,
  embedded: boolean,
): PdfWrappedLine[] {
  const safe = embedded
    ? raw.normalize('NFC').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, ' ').replace(/\u00A0/g, ' ')
    : toWinAnsiSafe(raw);
  const baseIndentPt = indentOffsetPx(layer) * PX_TO_PT;
  const paraStyle = resolveParagraph(layer.paragraph);
  const pLeftPt = paraStyle.indentLeft;
  const pRightPt = paraStyle.indentRight;
  const pFirstPt = paraStyle.firstLine;
  const spaceBeforePt = paraStyle.spaceBefore;
  const spaceAfterPt = paraStyle.spaceAfter;
  const outerWPt = layer.width > 0 ? layer.width * PX_TO_PT : 0;

  const out: PdfWrappedLine[] = [];
  let yCursorPt = 0;
  const paras = safe.split('\n');

  paras.forEach((para, pi) => {
    if (pi > 0) yCursorPt += spaceAfterPt + spaceBeforePt;
    const insets = (isFirst: boolean) => {
      const leftInsetPt = Math.max(0, baseIndentPt + pLeftPt + (isFirst ? pFirstPt : 0));
      const rightInsetPt = pRightPt;
      const boxWidthPt = outerWPt > 0 ? Math.max(1, outerWPt - leftInsetPt - rightInsetPt) : 0;
      return { leftInsetPt, rightInsetPt, boxWidthPt };
    };

    if (!para.trim()) {
      const ins = insets(true);
      out.push({ text: '', isFirstLine: true, isLastLine: true, yOffsetPt: yCursorPt, ...ins });
      yCursorPt += lineHeightPt;
      return;
    }

    const words = para.split(/\s+/);
    let cur = words[0] ?? '';
    let lineInPara = 0;
    for (let i = 1; i < words.length; i++) {
      const next = `${cur} ${words[i]}`;
      const ins = insets(lineInPara === 0);
      if (ins.boxWidthPt <= 0 || font.widthOfTextAtSize(next, fontSizePt) <= ins.boxWidthPt) {
        cur = next;
      } else {
        out.push({ text: cur, isFirstLine: lineInPara === 0, isLastLine: false, yOffsetPt: yCursorPt, ...ins });
        yCursorPt += lineHeightPt;
        lineInPara++;
        cur = words[i];
      }
    }
    const ins = insets(lineInPara === 0);
    out.push({ text: cur, isFirstLine: lineInPara === 0, isLastLine: true, yOffsetPt: yCursorPt, ...ins });
    yCursorPt += lineHeightPt;
  });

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

  const getFont = async (layer: TextLayer, run?: TextRun): Promise<{ font: PDFFont; embedded: boolean }> => {
    const key = pickFontKey(layer, run);
    const isSansNormal = key === 'sans' || key === 'sansB';
    if (isSansNormal) {
      const baseW = run?.bold ? Math.max(700, layer.fontWeight || 400) : (layer.fontWeight || 400);
      const weight = Math.min(900, Math.max(100, Math.round(baseW / 100) * 100));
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

    // Cache page font dict keys & opacity ExtGState keys once per page (reused across all layers).
    const pageNode = pdfPage.node as unknown as {
      newFontDictionary(tag: string, ref: unknown): PDFName;
      newExtGState(tag: string, dict: PDFDict): PDFName;
    };
    const pageFontKeys = new Map<PDFFont, PDFName>();
    const fontKeyOf = (f: PDFFont): PDFName => {
      let fk = pageFontKeys.get(f);
      if (!fk) { fk = pageNode.newFontDictionary(f.name, f.ref); pageFontKeys.set(f, fk); }
      return fk;
    };
    const pageGsKeys = new Map<string, PDFName>();
    const gsKeyOf = (alpha: number, allowOpaque = false): PDFName | null => {
      if (!allowOpaque && alpha >= 0.999) return null;
      const clamped = Math.max(0, Math.min(1, alpha));
      const k = clamped.toFixed(3);
      let gk = pageGsKeys.get(k);
      if (!gk) {
        gk = pageNode.newExtGState('GS', pdfDoc.context.obj({ Type: 'ExtGState', ca: clamped, CA: clamped }) as PDFDict);
        pageGsKeys.set(k, gk);
      }
      return gk;
    };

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
        let lines: PdfWrappedLine[];
        if (embedded) {
          try {
            lines = wrapPdfLines(text, font, fontSizePt, layer, lineHeightPt, true);
          } catch {
            lines = wrapPdfLines(text, font, fontSizePt, layer, lineHeightPt, false);
          }
        } else {
          lines = wrapPdfLines(text, font, fontSizePt, layer, lineHeightPt, false);
        }
        const rgba = parseCssRgba(layer.color, [0.07, 0.07, 0.09, 1]);
        const opacity = Math.max(0, Math.min(1, (layer.opacity ?? 1) * (layer.colorOpacity ?? 1) * rgba[3]));
        const hasVisibleRun = Boolean(layer.runs?.some((r) => (layer.opacity ?? 1) * (r.colorOpacity ?? layer.colorOpacity ?? 1) > 0));
        if (opacity <= 0 && !hasVisibleRun) continue;
        const baseColor = rgb(rgba[0], rgba[1], rgba[2]);
        const layerXPt = (layer.x - pg.x) * PX_TO_PT;
        const topYPt = (pg.height - (layer.y - pg.y)) * PX_TO_PT;
        const spaceWPt = font.widthOfTextAtSize(' ', fontSizePt);
        const styled = hasStyledRuns(layer);
        const thickPt = Math.max(0.75, fontSizePt / 16);

        let searchFrom = 0;
        let drewLine = false;
        for (const lm of lines) {
          const line = lm.text;
          if (!line) continue;
          const skipPrefix = lm.isFirstLine ? listMarkerEnd(line, layer.listStyle) : 0;
          const segs = styled
            ? (() => {
                const { lineOff, nextFrom } = lineOffsetInRaw(text, line, searchFrom);
                searchFrom = nextFrom;
                return splitLineRuns(line, lineOff, layer.runs!);
              })()
            : [{ text: line }];

          const segResolved = await Promise.all(
            segs.map(async (s) => {
              const rf = s.run ? await getFont(layer, s.run) : { font, embedded };
              const sf = rf.font;
              const safeText = rf.embedded ? s.text : toWinAnsiSafe(s.text);
              const sRgba = s.run?.color ? parseCssRgba(s.run.color, rgba) : rgba;
              const sOpacity = Math.max(0, Math.min(1, (layer.opacity ?? 1) * (s.run?.colorOpacity ?? layer.colorOpacity ?? 1) * sRgba[3]));
              const w = sf.widthOfTextAtSize(safeText, fontSizePt);
              return { text: safeText, run: s.run, font: sf, color: s.run?.color ? rgb(sRgba[0], sRgba[1], sRgba[2]) : baseColor, r: sRgba[0], g: sRgba[1], b: sRgba[2], opacity: sOpacity, width: w };
            }),
          );
          const lw = segResolved.reduce((sum, s) => sum + s.width, 0);
          const targetWPt = lm.boxWidthPt > 0 ? lm.boxWidthPt : lw;
          const just = computeLineJustification({
            text: line,
            naturalWidth: lw,
            spaceWidth: spaceWPt,
            targetWidth: targetWPt,
            align: layer.align,
            justification: layer.justification,
            isLastLineOfParagraph: lm.isLastLine,
            fontSize: fontSizePt,
            skipPrefix,
          });
          const xPt = layerXPt + lm.leftInsetPt + just.offsetX;
          const yPt = topYPt - fontSizePt * 0.85 - lm.yOffsetPt;
          if (yPt < -fontSizePt || yPt > hPt + fontSizePt || xPt + just.renderedWidth < 0 || xPt > wPt) continue;

          const stretch = needsJustifyTransform(just);
          if (!stretch && !styled) {
            pdfPage.drawText(line, { x: xPt, y: yPt, size: fontSizePt, font, color: baseColor, opacity });
            if (layer.underline || layer.href) pdfPage.drawRectangle({ x: xPt, y: yPt - fontSizePt * 0.1 - thickPt, width: lw, height: thickPt, color: baseColor, opacity });
            if (layer.strike) pdfPage.drawRectangle({ x: xPt, y: yPt + fontSizePt * 0.25, width: lw, height: thickPt, color: baseColor, opacity });
            drewLine = true;
            continue;
          }

          // Emit ONE BT...ET per line using Tc (extraLetterSpace), Tz (glyphScaleX * 100), and TJ (exact word spacing).
          // Works uniformly for both 1-byte StandardFonts and 2-byte CID TrueType fonts (ISO 32000-1 §9.3.3/§9.4.4).
          const ops: PDFOperator[] = [pushGraphicsState(), beginText()];
          const baseGs = gsKeyOf(opacity);
          if (baseGs) ops.push(setGraphicsState(baseGs));
          if (Math.abs(just.extraLetterSpace) > 1e-4) ops.push(setCharacterSpacing(just.extraLetterSpace));
          if (Math.abs(just.glyphScaleX - 1) > 1e-4) ops.push(setCharacterSqueeze(just.glyphScaleX * 100));
          ops.push(setTextMatrix(1, 0, 0, 1, xPt, yPt));

          let lastFont: PDFFont | null = null;
          let lastColorKey = '';
          let lastOpacity = opacity;
          let curUnscaledX = 0;
          let baseOffset = 0;
          const bars: Array<{ x: number; y: number; w: number; color: ReturnType<typeof rgb>; opacity: number }> = [];

          segResolved.forEach((sr, si) => {
            if (sr.font !== lastFont) {
              ops.push(setFontAndSize(fontKeyOf(sr.font), fontSizePt));
              lastFont = sr.font;
            }
            const cKey = `${sr.r.toFixed(3)},${sr.g.toFixed(3)},${sr.b.toFixed(3)}`;
            if (cKey !== lastColorKey) {
              ops.push(setFillingRgbColor(sr.r, sr.g, sr.b));
              lastColorKey = cKey;
            }
            if (Math.abs(sr.opacity - lastOpacity) > 1e-3) {
              const runGs = gsKeyOf(sr.opacity, true);
              if (runGs) ops.push(setGraphicsState(runGs));
              lastOpacity = sr.opacity;
            }
            const segStart = curUnscaledX;
            const tjItems: Array<ReturnType<PDFFont['encodeText']> | PDFNumber> = [];
            if (Math.abs(just.extraWordSpace) <= 1e-4) {
              tjItems.push(sr.font.encodeText(sr.text));
              curUnscaledX += sr.width + Math.max(0, splitGraphemes(sr.text).length - (si === segResolved.length - 1 ? 1 : 0)) * just.extraLetterSpace;
            } else {
              forEachSpacedPiece(
                sr.text,
                just.extraLetterSpace,
                (piece) => {
                  tjItems.push(sr.font.encodeText(piece.text));
                  const pw = sr.font.widthOfTextAtSize(piece.text, fontSizePt);
                  if (piece.spaceCount > 0) {
                    const tjAdj = -((piece.spaceCount * just.extraWordSpace) / fontSizePt) * 1000;
                    tjItems.push(PDFNumber.of(Math.round(tjAdj * 100) / 100));
                  }
                  curUnscaledX += pw + piece.spaceCount * just.extraWordSpace + (piece.isLastInLine ? 0 : just.extraLetterSpace);
                },
                { isSegmentEnd: si === segResolved.length - 1, baseOffset, skipPrefix },
              );
            }
            baseOffset += sr.text.length;
            ops.push(PDFOperator.of('TJ' as never, [pdfDoc.context.obj(tjItems)]));

            const drawnW = (curUnscaledX - segStart) * just.glyphScaleX;
            if (layer.underline || layer.href || sr.run?.underline || sr.run?.href) {
              bars.push({ x: xPt + segStart * just.glyphScaleX, y: yPt - fontSizePt * 0.1 - thickPt, w: drawnW, color: sr.color, opacity: sr.opacity });
            }
            if (layer.strike || sr.run?.strike) {
              bars.push({ x: xPt + segStart * just.glyphScaleX, y: yPt + fontSizePt * 0.25, w: drawnW, color: sr.color, opacity: sr.opacity });
            }
          });

          ops.push(endText(), popGraphicsState());
          pdfPage.pushOperators(...ops);
          for (const bar of bars) {
            pdfPage.drawRectangle({ x: bar.x, y: bar.y, width: bar.w, height: thickPt, color: bar.color, opacity: bar.opacity });
          }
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
