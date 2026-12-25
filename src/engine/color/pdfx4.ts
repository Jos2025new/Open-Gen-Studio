import { parse as parseFont } from 'opentype.js';
import type { BlendMode, DesignDoc, Layer, RasterLayer, TextLayer, VectorLayer } from '../types';
import type { GradientPaint } from '../shapeSpec';
import { getBuffer } from '../design/raster';
import { activePageOf, hasMultiplePages, pagesOf } from '../design/pages';
import { layerBox } from '../design/render';
import { isSlanted, woffToSfnt } from '../design/exportText';
import { loadBundledFont } from '../design/exportFontFiles';
import { fxPlan } from '../fx/plan';
import { rgbFloatToCmykFloat } from './lcmsEngine';
import { DEFAULT_CMYK_PROFILE, colorValueToDisplayHex } from './paint';
import type { ColorValue } from './paintTypes';
import { loadProfileBytes, profileSummaryOf, resolveDocColor } from './profiles';
import type { ProfileId } from './types';
import {
  browserRasterizeFx, clampFxScale, fxRasterMargin, layerHasDirectCmyk, shapePathOps, strokeStyleOps,
  type FxRasterRequest, type FxRasterResult,
} from './pdfx4Geometry';
import { PdfWriter, pdfNum, pdfTextString } from './pdfx4Objects';
import { preflightPdfX4, type PdfX4PreflightReport } from './pdfx4Preflight';
import { buildPageLinkAnnots, buildPdfOutlines, type PdfPageMeta } from './pdfInteractive';

export type { FxRasterRequest, FxRasterResult };

/* ISO 15930-7 PDF/X-4 press exporter: DeviceCMYK, ICCBased, OutputIntents, live transparency & outlined text (T7). */

export type PdfX4ColorMode = 'cmyk' | 'managed';

export interface PdfX4Options {
  colorMode: PdfX4ColorMode;
  destinationProfile?: ProfileId;
  bleedMm?: number;
  cropMarks?: boolean;
  /** Target DPI for FX rasterization (defaults to 300, clamped to MAX_EXPORT_PIXELS). */
  dpi?: number;
  /** Optional raw RGBA8 provider for raster layers (used in headless/Node tests). */
  rasterRgba?: (layer: RasterLayer) => { width: number; height: number; data: Uint8Array } | null;
  /** Optional FX rasterizer override (used in headless/Node tests; defaults to live canvas renderer in browser). */
  rasterizeFx?: (req: FxRasterRequest) => Promise<FxRasterResult> | FxRasterResult;
  /** Optional font override for callers that provide a specific face. */
  fontBytes?: Uint8Array | null;
  /** Optional page id to export (defaults to activePageOf(doc) when allPages is not set). */
  pageId?: string;
  /** Export every page in pagesOf(doc) as a multi-page PDF/X-4 document. */
  allPages?: boolean;
}

export interface PdfX4Result {
  pdf: Uint8Array;
  preflight: PdfX4PreflightReport;
  preflightJson: string;
  filename: string;
}

const PX_TO_PT = 72 / 96;
const MM_TO_PT = 72 / 25.4;

const PDF_BLEND: Record<BlendMode, string> = {
  normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay',
  darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'ColorDodge', 'color-burn': 'ColorBurn',
  'soft-light': 'SoftLight', 'hard-light': 'HardLight', difference: 'Difference', exclusion: 'Exclusion',
  hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity',
};

function parseCssColor01(color: string): [number, number, number, number] {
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
  const rm = /^rgba?\(\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(s);
  if (rm) {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const ch = (val: string, pct: string) => clamp01(pct ? Number(val) / 100 : Number(val) / 255);
    const a = rm[7] !== undefined ? clamp01(rm[8] ? Number(rm[7]) / 100 : Number(rm[7])) : 1;
    return [ch(rm[1], rm[2]), ch(rm[3], rm[4]), ch(rm[5], rm[6]), a];
  }
  return [0, 0, 0, 1];
}

interface ColorCtx {
  mode: PdfX4ColorMode;
  workingProfile: ProfileId;
  workingBytes: Uint8Array;
  destCmykProfile: ProfileId;
  destCmykBytes: Uint8Array;
  intent: ReturnType<typeof resolveDocColor>['intent'];
  bpc: boolean;
}

interface ResolvedPdfColor {
  space: 'cmyk' | 'iccrgb';
  values: number[];
  alpha: number;
}

async function resolvePdfColor(
  hex: string,
  cv: ColorValue | undefined,
  ctx: ColorCtx,
): Promise<ResolvedPdfColor> {
  // Preserve eligible CMYK ink numbers verbatim (e.g. K-only [0,0,0,1] vs 4-ink [0.6,0.4,0.4,1]).
  if (cv?.model === 'cmyk') {
    return { space: 'cmyk', values: cv.channels.slice(0, 4), alpha: 1 };
  }
  const rgbHex = cv ? (cv.hex ?? await colorValueToDisplayHex(cv, ctx.workingProfile, ctx.intent, ctx.bpc)) : hex;
  const [r, g, b, alpha] = parseCssColor01(rgbHex);
  if (ctx.mode === 'cmyk') {
    const cmykPct = await rgbFloatToCmykFloat(new Float32Array([r, g, b]), ctx.workingBytes, ctx.destCmykBytes, ctx.intent, ctx.bpc);
    return { space: 'cmyk', values: [cmykPct[0] / 100, cmykPct[1] / 100, cmykPct[2] / 100, cmykPct[3] / 100], alpha };
  }
  return { space: 'iccrgb', values: [r, g, b], alpha };
}

function paintOp(c: ResolvedPdfColor, stroke: boolean): string {
  if (c.space === 'cmyk') {
    return `${c.values.map(pdfNum).join(' ')} ${stroke ? 'K' : 'k'}`;
  }
  return stroke
    ? `/CSrgb CS ${c.values.map(pdfNum).join(' ')} SCN`
    : `/CSrgb cs ${c.values.map(pdfNum).join(' ')} scn`;
}

function textOutlineOps(layer: TextLayer, pageH: number, fontBytes?: Uint8Array | null): string {
  const lines = layer.text.split('\n');
  const lineH = layer.fontSize * (layer.lineHeight || 1.2);
  if (!fontBytes) throw new Error(`Cannot outline layer "${layer.name}" (${layer.id}): font "${layer.fontFamily}" weight ${layer.fontWeight} is unavailable.`);
  try {
      const sfnt = woffToSfnt(fontBytes, ['GSUB']);
      const copy = new Uint8Array(sfnt.byteLength);
      copy.set(sfnt);
      const font = parseFont(copy.buffer);
      const ops: string[] = [];
      lines.forEach((line, li) => {
        if (!(layer.fontSize > 0)) return;
        const baselineY = layer.y + layer.fontSize * 0.82 + li * lineH;
        const glyphIdx = (font as unknown as { charToGlyphIndex?: (c: string) => number }).charToGlyphIndex;
        for (const char of line) {
          if (!/\s/u.test(char) && glyphIdx && glyphIdx.call(font, char) === 0) throw new Error(`missing glyph ${JSON.stringify(char)}`);
        }
        const path = font.getPath(line, layer.x, baselineY, layer.fontSize, { script: 'latn', letterSpacing: layer.letterSpacing / layer.fontSize } as Parameters<typeof font.getPath>[4]);
        if (isSlanted(layer.italic, fontBytes)) {
          for (const command of path.commands) {
            const coordinates = command as unknown as Record<string, number>;
            for (const suffix of ['', '1', '2']) {
              if (coordinates[`x${suffix}`] !== undefined) coordinates[`x${suffix}`] += (baselineY - coordinates[`y${suffix}`]) / 4;
            }
          }
        }
        let cx = 0, cy = 0;
        for (const cmd of path.commands as unknown as Array<{ type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>) {
          if (cmd.type === 'M' && cmd.x !== undefined && cmd.y !== undefined) {
            cx = cmd.x; cy = cmd.y;
            ops.push(`${pdfNum(cmd.x)} ${pdfNum(pageH - cmd.y)} m`);
          } else if (cmd.type === 'L' && cmd.x !== undefined && cmd.y !== undefined) {
            cx = cmd.x; cy = cmd.y;
            ops.push(`${pdfNum(cmd.x)} ${pdfNum(pageH - cmd.y)} l`);
          } else if (cmd.type === 'Q' && cmd.x !== undefined && cmd.y !== undefined && cmd.x1 !== undefined && cmd.y1 !== undefined) {
            const c1x = cx + (2 / 3) * (cmd.x1 - cx), c1y = cy + (2 / 3) * (cmd.y1 - cy);
            const c2x = cmd.x + (2 / 3) * (cmd.x1 - cmd.x), c2y = cmd.y + (2 / 3) * (cmd.y1 - cmd.y);
            cx = cmd.x; cy = cmd.y;
            ops.push(`${pdfNum(c1x)} ${pdfNum(pageH - c1y)} ${pdfNum(c2x)} ${pdfNum(pageH - c2y)} ${pdfNum(cmd.x)} ${pdfNum(pageH - cmd.y)} c`);
          } else if (cmd.type === 'C' && cmd.x !== undefined && cmd.y !== undefined && cmd.x1 !== undefined && cmd.y1 !== undefined && cmd.x2 !== undefined && cmd.y2 !== undefined) {
            cx = cmd.x; cy = cmd.y;
            ops.push(`${pdfNum(cmd.x1)} ${pdfNum(pageH - cmd.y1)} ${pdfNum(cmd.x2)} ${pdfNum(pageH - cmd.y2)} ${pdfNum(cmd.x)} ${pdfNum(pageH - cmd.y)} c`);
          } else if (cmd.type === 'Z') {
            ops.push('h');
          }
        }
      });
      return ops.length ? `${ops.join('\n')}\nf` : '';
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot outline layer "${layer.name}" (${layer.id}) with font "${layer.fontFamily}" weight ${layer.fontWeight}: ${reason}`);
  }
}

function readRasterRgba(layer: RasterLayer, custom?: PdfX4Options['rasterRgba']): { width: number; height: number; data: Uint8Array } | null {
  if (custom) return custom(layer);
  const canvas = getBuffer(layer.id);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength) };
}

/** Exports a DesignDoc to a compliant ISO 15930-7 PDF/X-4 binary + structural preflight report. */
export async function exportDocToPdfX4(doc: DesignDoc, opts: PdfX4Options): Promise<PdfX4Result> {
  const docColor = resolveDocColor(doc);
  const destCmykProfile = opts.destinationProfile ?? DEFAULT_CMYK_PROFILE;
  const [workingBytes, destCmykBytes] = await Promise.all([
    loadProfileBytes(docColor.workingProfile),
    loadProfileBytes(destCmykProfile),
  ]);
  const colorCtx: ColorCtx = {
    mode: opts.colorMode,
    workingProfile: docColor.workingProfile,
    workingBytes,
    destCmykProfile,
    destCmykBytes,
    intent: docColor.intent,
    bpc: docColor.bpc,
  };

  const writer = new PdfWriter();
  const destIccId = writer.addIccProfile(destCmykProfile, destCmykBytes, 4);
  const workingIccId = opts.colorMode === 'managed'
    ? writer.addIccProfile(docColor.workingProfile, workingBytes, 3)
    : null;
  const csRgbId = workingIccId !== null ? writer.addObj(`[/ICCBased ${workingIccId} 0 R]`) : null;

  const bleedPt = Math.max(0, opts.bleedMm ?? 3) * MM_TO_PT;
  const marginPt = opts.cropMarks ? bleedPt + 12 : bleedPt;
  const targetDpi = opts.dpi ?? 300;
  const bleedPx = bleedPt / PX_TO_PT;
  const fxRasterizer = opts.rasterizeFx ?? browserRasterizeFx;
  const extraWarnings: string[] = [];

  const allDocPages = pagesOf(doc);
  const targetPages = opts.allPages
    ? allDocPages
    : opts.pageId
      ? [allDocPages.find((p) => p.id === opts.pageId) ?? activePageOf(doc)]
      : [activePageOf(doc)];
  const multi = hasMultiplePages(doc);
  const steps = fxPlan(doc.layers);
  const pagesId = writer.alloc();
  const pageIds = targetPages.map(() => writer.alloc());
  const pageIdBySpecId = new Map(targetPages.map((p, i) => [p.id, pageIds[i]]));
  const exportedMetas: PdfPageMeta[] = [];

  for (let pageIdx = 0; pageIdx < targetPages.length; pageIdx++) {
    const page = targetPages[pageIdx];
    const pageId = pageIds[pageIdx];
    const trimW = page.width * PX_TO_PT;
    const trimH = page.height * PX_TO_PT;
    const mediaW = trimW + marginPt * 2;
    const mediaH = trimH + marginPt * 2;
    const pageH = page.height;
    const hasOffset = page.x !== 0 || page.y !== 0;

    const extGStates = new Map<string, number>();
    const gsByKey = new Map<string, string>();
    const shadings = new Map<string, number>();
    const xObjects = new Map<string, number>();
    let gsSeq = 0, shSeq = 0, xoSeq = 0;

    const ensureGs = (ca: number, CA: number, bm: BlendMode): string => {
      const key = `${pdfNum(ca)}:${pdfNum(CA)}:${bm}`;
      const existing = gsByKey.get(key);
      if (existing) return existing;
      const name = `GS${++gsSeq}`;
      const id = writer.addObj(`<< /Type /ExtGState /ca ${pdfNum(ca)} /CA ${pdfNum(CA)} /BM /${PDF_BLEND[bm] ?? 'Normal'} >>`);
      extGStates.set(name, id);
      gsByKey.set(key, name);
      return name;
    };

    const addGradientShading = async (grad: GradientPaint, h: number): Promise<string> => {
      const first = grad.stops[0];
      const last = grad.stops[grad.stops.length - 1] ?? first;
      const c0 = await resolvePdfColor(first.color, first.colorValue, colorCtx);
      const c1 = await resolvePdfColor(last.color, last.colorValue, colorCtx);
      const useCmyk = c0.space === 'cmyk' || c1.space === 'cmyk' || colorCtx.mode === 'cmyk';
      const v0 = useCmyk && c0.space !== 'cmyk' ? (await resolvePdfColor(first.color, first.colorValue, { ...colorCtx, mode: 'cmyk' })).values : c0.values;
      const v1 = useCmyk && c1.space !== 'cmyk' ? (await resolvePdfColor(last.color, last.colorValue, { ...colorCtx, mode: 'cmyk' })).values : c1.values;
      const fnId = writer.addObj(`<< /FunctionType 2 /Domain [0 1] /C0 [${v0.map(pdfNum).join(' ')}] /C1 [${v1.map(pdfNum).join(' ')}] /N 1 >>`);
      const csRef = useCmyk ? '/DeviceCMYK' : `${csRgbId} 0 R`;
      const coords = grad.kind === 'radial'
        ? `[${pdfNum(grad.x1)} ${pdfNum(h - grad.y1)} 0 ${pdfNum(grad.x1)} ${pdfNum(h - grad.y1)} ${pdfNum(Math.hypot(grad.x2 - grad.x1, grad.y2 - grad.y1))}]`
        : `[${pdfNum(grad.x1)} ${pdfNum(h - grad.y1)} ${pdfNum(grad.x2)} ${pdfNum(h - grad.y2)}]`;
      const shId = writer.addObj(
        `<< /ShadingType ${grad.kind === 'radial' ? 3 : 2} /ColorSpace ${csRef} /Coords ${coords} /Function ${fnId} 0 R /Extend [true true] >>`,
      );
      const name = `SH${++shSeq}`;
      shadings.set(name, shId);
      return name;
    };

    const addRgbaImage = async (raw: { width: number; height: number; data: Uint8Array } | null): Promise<string | null> => {
      if (!raw || raw.width <= 0 || raw.height <= 0) return null;
      const pxCount = raw.width * raw.height;
      const rgbF = new Float32Array(pxCount * 3);
      const alpha = new Uint8Array(pxCount);
      let hasAlpha = false;
      for (let i = 0; i < pxCount; i++) {
        rgbF[i * 3] = raw.data[i * 4] / 255;
        rgbF[i * 3 + 1] = raw.data[i * 4 + 1] / 255;
        rgbF[i * 3 + 2] = raw.data[i * 4 + 2] / 255;
        const a = raw.data[i * 4 + 3];
        alpha[i] = a;
        if (a < 255) hasAlpha = true;
      }
      const smaskId = hasAlpha
        ? writer.addStream({ Type: '/XObject', Subtype: '/Image', Width: String(raw.width), Height: String(raw.height), ColorSpace: '/DeviceGray', BitsPerComponent: '8' }, alpha, true)
        : null;

      let imgBytes: Uint8Array;
      let colorSpace: string;
      if (colorCtx.mode === 'cmyk') {
        const cmykPct = await rgbFloatToCmykFloat(rgbF, workingBytes, destCmykBytes, colorCtx.intent, colorCtx.bpc);
        imgBytes = new Uint8Array(pxCount * 4);
        for (let i = 0; i < imgBytes.length; i++) imgBytes[i] = Math.max(0, Math.min(255, Math.round((cmykPct[i] / 100) * 255)));
        colorSpace = '/DeviceCMYK';
      } else {
        imgBytes = new Uint8Array(pxCount * 3);
        for (let i = 0; i < pxCount; i++) {
          imgBytes[i * 3] = raw.data[i * 4];
          imgBytes[i * 3 + 1] = raw.data[i * 4 + 1];
          imgBytes[i * 3 + 2] = raw.data[i * 4 + 2];
        }
        colorSpace = `${csRgbId} 0 R`;
      }
      const imgId = writer.addStream({
        Type: '/XObject',
        Subtype: '/Image',
        Width: String(raw.width),
        Height: String(raw.height),
        ColorSpace: colorSpace,
        BitsPerComponent: '8',
        ...(smaskId ? { SMask: `${smaskId} 0 R` } : {}),
      }, imgBytes, true);
      const name = `IM${++xoSeq}`;
      xObjects.set(name, imgId);
      return name;
    };

    const addRasterImage = (layer: RasterLayer): Promise<string | null> => addRgbaImage(readRasterRgba(layer, opts.rasterRgba));

    const renderLayerOps = async (layer: Layer): Promise<string> => {
      if (!layer.visible || layer.opacity <= 0 || layer.type === 'fx') return '';
      const inner: string[] = [];
      if (layer.type === 'vector') {
        for (const s of (layer as VectorLayer).shapes) {
          inner.push('q');
          const fillOp = s.fillRule === 'evenodd' ? 'f*' : 'f';
          const clipOp = s.fillRule === 'evenodd' ? 'W* n' : 'W n';
          const pathOps = shapePathOps(s, pageH);
          if (s.fillGradient?.stops?.length) {
            const avgAlpha = s.fillGradient.stops.reduce((a, st) => a + st.alpha * parseCssColor01(st.color)[3], 0) / s.fillGradient.stops.length;
            if (avgAlpha > 0) {
              inner.push('q');
              if (avgAlpha < 1) inner.push(`/${ensureGs(avgAlpha, 1, 'normal')} gs`);
              const shName = await addGradientShading(s.fillGradient, pageH);
              inner.push(`${pathOps} ${clipOp} /${shName} sh`);
              inner.push('Q');
            }
          } else if (s.fill && s.fill !== 'none') {
            const c = await resolvePdfColor(s.fill, s.fillColor, colorCtx);
            const fillAlpha = (s.fillOpacity ?? 1) * c.alpha;
            if (fillAlpha > 0) {
              if (fillAlpha < 1) inner.push(`/${ensureGs(fillAlpha, 1, 'normal')} gs`);
              inner.push(`${paintOp(c, false)}\n${pathOps} ${fillOp}`);
            }
          }
          if (s.stroke && s.stroke !== 'none' && s.strokeWidth > 0) {
            const c = await resolvePdfColor(s.stroke, s.strokeColor, colorCtx);
            const strokeAlpha = (s.strokeOpacity ?? 1) * c.alpha;
            if (strokeAlpha > 0) {
              if (strokeAlpha < 1) inner.push(`/${ensureGs(1, strokeAlpha, 'normal')} gs`);
              const style = strokeStyleOps(s);
              inner.push(`${pdfNum(s.strokeWidth)} w${style ? ` ${style}` : ''}\n${paintOp(c, true)}\n${pathOps} S`);
            }
          }
          inner.push('Q');
        }
      } else if (layer.type === 'text') {
        const c = await resolvePdfColor(layer.color, layer.colorValue, colorCtx);
        const textAlpha = (layer.colorOpacity ?? 1) * c.alpha;
        if (textAlpha > 0) {
          inner.push('q');
          if (textAlpha < 1) {
            inner.push(`/${ensureGs(textAlpha, 1, 'normal')} gs`);
          }
          const fontBytes = opts.fontBytes ?? await loadBundledFont(layer.fontFamily, layer.fontWeight);
          inner.push(`${paintOp(c, false)}\n${textOutlineOps(layer, pageH, fontBytes)}`);
          inner.push('Q');
        }
      } else if (layer.type === 'raster') {
        const imgName = await addRasterImage(layer);
        if (imgName) {
          const y = pageH - layer.y - layer.height;
          inner.push(`q ${pdfNum(layer.width)} 0 0 ${pdfNum(layer.height)} ${pdfNum(layer.x)} ${pdfNum(y)} cm /${imgName} Do Q`);
        }
      }
      const content = inner.join('\n');
      if (!content) return '';
      if (layer.opacity < 1 || layer.blend !== 'normal') {
        // Isolated transparency group Form XObject (/Group /S /Transparency /I true) per PDF/X-4.
        const resParts: string[] = [];
        if (csRgbId !== null) resParts.push(`/ColorSpace << /CSrgb ${csRgbId} 0 R >>`);
        if (extGStates.size) resParts.push(`/ExtGState << ${[...extGStates].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);
        if (shadings.size) resParts.push(`/Shading << ${[...shadings].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);
        if (xObjects.size) resParts.push(`/XObject << ${[...xObjects].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);
        const formId = writer.addStream({
          Type: '/XObject',
          Subtype: '/Form',
          FormType: '1',
          Matrix: '[1 0 0 1 0 0]',
          BBox: `[${pdfNum(page.x - bleedPx)} ${pdfNum(-page.y - bleedPx)} ${pdfNum(page.x + page.width + bleedPx)} ${pdfNum(pageH - page.y + bleedPx)}]`,
          Group: `<< /Type /Group /S /Transparency /CS ${colorCtx.mode === 'cmyk' ? '/DeviceCMYK' : `${csRgbId} 0 R`} /I true >>`,
          Resources: `<< ${resParts.join(' ')} >>`,
        }, new TextEncoder().encode(content), true);
        const fmName = `FM${++xoSeq}`;
        xObjects.set(fmName, formId);
        const gsName = ensureGs(layer.opacity, layer.opacity, layer.blend);
        return `q /${gsName} gs /${fmName} Do Q`;
      }
      return content;
    };

    const pageOps: string[] = [];
    // Translate to TrimBox origin and scale px -> pt.
    const pageOriginOp = `q 1 0 0 1 ${pdfNum(marginPt)} ${pdfNum(marginPt)} cm ${pdfNum(PX_TO_PT)} 0 0 ${pdfNum(PX_TO_PT)} 0 0 cm`;
    const pageClipOp = multi || hasOffset
      ? `${pdfNum(-bleedPx)} ${pdfNum(-bleedPx)} ${pdfNum(page.width + bleedPx * 2)} ${pdfNum(pageH + bleedPx * 2)} re W n`
      : '';
    const worldShiftOp = hasOffset ? `1 0 0 1 ${pdfNum(-page.x)} ${pdfNum(page.y)} cm` : '';
    const pushPageHeader = () => {
      pageOps.push(pageOriginOp);
      if (pageClipOp) pageOps.push(pageClipOp);
    };
    pushPageHeader();
    if (page.background) {
      const bgColor = await resolvePdfColor(page.background, undefined, colorCtx);
      if (bgColor.alpha > 0) {
        const bgRect = `${paintOp(bgColor, false)} ${pdfNum(-bleedPx)} ${pdfNum(-bleedPx)} ${pdfNum(page.width + bleedPx * 2)} ${pdfNum(pageH + bleedPx * 2)} re f`;
        if (bgColor.alpha < 1) {
          pageOps.push(`q /${ensureGs(bgColor.alpha, 1, 'normal')} gs ${bgRect} Q`);
        } else {
          pageOps.push(bgRect);
        }
      }
    }
    if (worldShiftOp) pageOps.push(worldShiftOp);
    for (const step of steps) {
      if (step.t === 'draw') {
        const ops = await renderLayerOps(step.layer);
        if (ops) pageOps.push(ops);
      } else if (step.t === 'clip') {
        const base = layerBox(step.layer) ?? { x: page.x, y: page.y, w: page.width, h: pageH };
        const pad = Math.max(fxRasterMargin(step.fx), bleedPx);
        const box = { x: base.x - pad, y: base.y - pad, w: Math.max(1, base.w + pad * 2), h: Math.max(1, base.h + pad * 2) };
        const { scale, effectiveDpi } = clampFxScale(box.w, box.h, targetDpi);
        const raw = await fxRasterizer({ kind: 'layer', doc, layers: [step.layer, ...step.fx], fx: step.fx, box, scale, pageBackground: page.background });
        const imgName = await addRgbaImage(raw);
        if (imgName) {
          const y = pageH - box.y - box.h;
          pageOps.push(`q ${pdfNum(box.w)} 0 0 ${pdfNum(box.h)} ${pdfNum(box.x)} ${pdfNum(y)} cm /${imgName} Do Q`);
          const cmykNote = layerHasDirectCmyk(step.layer) ? ' (direct CMYK color converted through sRGB)' : '';
          extraWarnings.push(`FX layer(s) [${step.fx.map((f) => f.name).join(', ')}] on "${step.layer.name}" rasterized at ${effectiveDpi} DPI${cmykNote}.`);
        } else {
          const ops = await renderLayerOps(step.layer);
          if (ops) pageOps.push(ops);
          extraWarnings.push(`FX layer(s) [${step.fx.map((f) => f.name).join(', ')}] on "${step.layer.name}" could not be rasterized in this environment.`);
        }
      } else if (step.t === 'below') {
        const fxIdx = doc.layers.findIndex((l) => l.id === step.fx.id);
        const stack = doc.layers.slice(0, fxIdx + 1);
        const box = { x: page.x - bleedPx, y: page.y - bleedPx, w: page.width + bleedPx * 2, h: pageH + bleedPx * 2 };
        const { scale, effectiveDpi } = clampFxScale(box.w, box.h, targetDpi);
        const raw = await fxRasterizer({ kind: 'below', doc, layers: stack, fx: [step.fx], box, scale, pageBackground: page.background });
        const imgName = await addRgbaImage(raw);
        if (imgName) {
          const y = pageH - box.y - box.h;
          pageOps.length = 0;
          pushPageHeader();
          if (worldShiftOp) pageOps.push(worldShiftOp);
          pageOps.push(`q ${pdfNum(box.w)} 0 0 ${pdfNum(box.h)} ${pdfNum(box.x)} ${pdfNum(y)} cm /${imgName} Do Q`);
          const hadCmyk = stack.some(layerHasDirectCmyk);
          const cmykNote = hadCmyk ? ' (lower layers with direct CMYK color converted through sRGB)' : '';
          extraWarnings.push(`FX below layer "${step.fx.name}" flattened lower stack at ${effectiveDpi} DPI${cmykNote}.`);
        } else {
          extraWarnings.push(`FX below layer "${step.fx.name}" could not be rasterized in this environment.`);
        }
      }
    }
    pageOps.push('Q');

    if (opts.cropMarks) {
      const x0 = marginPt, y0 = marginPt, x1 = marginPt + trimW, y1 = marginPt + trimH;
      const off = Math.max(4, bleedPt + 2), len = 8;
      pageOps.push(
        `q 0.5 w 1 1 1 1 K`,
        `${pdfNum(x0 - off - len)} ${pdfNum(y0)} m ${pdfNum(x0 - off)} ${pdfNum(y0)} l ${pdfNum(x0)} ${pdfNum(y0 - off - len)} m ${pdfNum(x0)} ${pdfNum(y0 - off)} l`,
        `${pdfNum(x1 + off)} ${pdfNum(y0)} m ${pdfNum(x1 + off + len)} ${pdfNum(y0)} l ${pdfNum(x1)} ${pdfNum(y0 - off - len)} m ${pdfNum(x1)} ${pdfNum(y0 - off)} l`,
        `${pdfNum(x0 - off - len)} ${pdfNum(y1)} m ${pdfNum(x0 - off)} ${pdfNum(y1)} l ${pdfNum(x0)} ${pdfNum(y1 + off)} m ${pdfNum(x0)} ${pdfNum(y1 + off + len)} l`,
        `${pdfNum(x1 + off)} ${pdfNum(y1)} m ${pdfNum(x1 + off + len)} ${pdfNum(y1)} l ${pdfNum(x1)} ${pdfNum(y1 + off)} m ${pdfNum(x1)} ${pdfNum(y1 + off + len)} l S Q`,
      );
    }

    const contentId = writer.addStream({}, new TextEncoder().encode(pageOps.join('\n')), true);
    const resEntries: string[] = [];
    if (csRgbId !== null) resEntries.push(`/ColorSpace << /CSrgb ${csRgbId} 0 R >>`);
    if (extGStates.size) resEntries.push(`/ExtGState << ${[...extGStates].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);
    if (shadings.size) resEntries.push(`/Shading << ${[...shadings].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);
    if (xObjects.size) resEntries.push(`/XObject << ${[...xObjects].map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`);

    const meta: PdfPageMeta = { page, pageObjId: pageId, marginPt, scalePt: PX_TO_PT };
    exportedMetas.push(meta);
    const annotIds = buildPageLinkAnnots(writer, doc, meta, pageIdBySpecId);
    writer.setObj(pageId, [
      `<< /Type /Page /Parent ${pagesId} 0 R`,
      `/MediaBox [0 0 ${pdfNum(mediaW)} ${pdfNum(mediaH)}]`,
      `/BleedBox [${pdfNum(marginPt - bleedPt)} ${pdfNum(marginPt - bleedPt)} ${pdfNum(marginPt + trimW + bleedPt)} ${pdfNum(marginPt + trimH + bleedPt)}]`,
      `/TrimBox [${pdfNum(marginPt)} ${pdfNum(marginPt)} ${pdfNum(marginPt + trimW)} ${pdfNum(marginPt + trimH)}]`,
      `/Group << /Type /Group /S /Transparency /CS ${colorCtx.mode === 'cmyk' ? '/DeviceCMYK' : `${csRgbId} 0 R`} >>`,
      `/Resources << ${resEntries.join(' ')} >>`,
      ...(annotIds.length ? [`/Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]`] : []),
      `/Contents ${contentId} 0 R >>`,
    ].join(' '));
  }
  writer.setObj(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  const outlinesId = buildPdfOutlines(writer, doc, exportedMetas);

  const destName = profileSummaryOf(destCmykProfile)?.name ?? destCmykProfile;
  const outputIntentId = writer.addObj(
    `<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier ${pdfTextString(destName)} /Info ${pdfTextString(destName)} /DestOutputProfile ${destIccId} 0 R >>`,
  );

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const pdfAuthor = doc.meta?.author?.trim() || undefined;
  const pdfSubject = doc.meta?.subject?.trim() || doc.meta?.subtitle?.trim() || undefined;
  const pdfLang = doc.meta?.language?.trim() || undefined;
  const metadataId = writer.addXmpMetadata(doc.name || 'Design', nowIso, {
    author: pdfAuthor,
    subject: pdfSubject,
    language: pdfLang,
  });
  const infoParts = [
    `/Title ${pdfTextString(doc.name || 'Design')}`,
    ...(pdfAuthor ? [`/Author ${pdfTextString(pdfAuthor)}`] : []),
    ...(pdfSubject ? [`/Subject ${pdfTextString(pdfSubject)}`] : []),
    '/Creator (Open Gen Studio)',
    '/Trapped /False',
    '/GTS_PDFXVersion (PDF/X-4)',
  ];
  const infoId = writer.addObj(`<< ${infoParts.join(' ')} >>`);
  const catalogParts = [
    '/Type /Catalog',
    `/Pages ${pagesId} 0 R`,
    ...(outlinesId ? [`/Outlines ${outlinesId} 0 R`] : []),
    ...(pdfLang ? [`/Lang ${pdfTextString(pdfLang)}`] : []),
    `/Metadata ${metadataId} 0 R`,
    `/OutputIntents [${outputIntentId} 0 R]`,
  ];
  const catalogId = writer.addObj(`<< ${catalogParts.join(' ')} >>`);

  const idSeed = `${doc.id}:${doc.updatedAt}:${opts.colorMode}:${destCmykProfile}:${targetPages.map((p) => p.id).join(',')}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(idSeed));
  const idHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');

  const pdf = writer.finish(catalogId, infoId, idHex);
  const preflight = preflightPdfX4(pdf, { colorMode: opts.colorMode, destinationProfile: destCmykProfile, extraWarnings });
  const slug = (doc.name || 'design').replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'design';
  return {
    pdf,
    preflight,
    preflightJson: JSON.stringify(preflight, null, 2),
    filename: `${slug}-pdfx4.pdf`,
  };
}
