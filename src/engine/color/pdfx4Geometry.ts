import type { DesignDoc, Layer, VectorShape } from '../types';
import type { FxLayer } from '../fx/types';
import { MAX_EXPORT_PIXELS } from '../design/exportLimits';
import { multiply, type Mat } from '../design/matrix';
import { pathTransform } from '../design/path';
import { drawDoc } from '../design/render';
import { shapeMatrix } from '../design/shapeTransform';
import { normalizePath } from '../design/svgImport/pathData';
import { pdfNum } from './pdfx4Objects';

export interface FxRasterBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FxRasterRequest {
  kind: 'layer' | 'below';
  doc: DesignDoc;
  layers: Layer[];
  fx: FxLayer[];
  box: FxRasterBox;
  scale: number;
  pageBackground?: string | null;
}

export type FxRasterResult = { width: number; height: number; data: Uint8Array } | null;

/** Converts normalized absolute SVG path data (M L C Q Z) into PDF path operators (m l c h). */
function normalizedSvgToPdfOps(normalizedD: string, pageH: number): string {
  const tokens = normalizedD.match(/[MLCQZ]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const ops: string[] = [];
  let i = 0, cx = 0, cy = 0;
  const yPdf = (y: number) => pageH - y;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === 'M') {
      const x = Number(tokens[i++]), y = Number(tokens[i++]);
      cx = x; cy = y;
      ops.push(`${pdfNum(x)} ${pdfNum(yPdf(y))} m`);
    } else if (cmd === 'L') {
      const x = Number(tokens[i++]), y = Number(tokens[i++]);
      cx = x; cy = y;
      ops.push(`${pdfNum(x)} ${pdfNum(yPdf(y))} l`);
    } else if (cmd === 'Q') {
      const x1 = Number(tokens[i++]), y1 = Number(tokens[i++]);
      const x = Number(tokens[i++]), y = Number(tokens[i++]);
      const c1x = cx + (2 / 3) * (x1 - cx), c1y = cy + (2 / 3) * (y1 - cy);
      const c2x = x + (2 / 3) * (x1 - x), c2y = y + (2 / 3) * (y1 - y);
      cx = x; cy = y;
      ops.push(`${pdfNum(c1x)} ${pdfNum(yPdf(c1y))} ${pdfNum(c2x)} ${pdfNum(yPdf(c2y))} ${pdfNum(x)} ${pdfNum(yPdf(y))} c`);
    } else if (cmd === 'C') {
      const x1 = Number(tokens[i++]), y1 = Number(tokens[i++]);
      const x2 = Number(tokens[i++]), y2 = Number(tokens[i++]);
      const x = Number(tokens[i++]), y = Number(tokens[i++]);
      cx = x; cy = y;
      ops.push(`${pdfNum(x1)} ${pdfNum(yPdf(y1))} ${pdfNum(x2)} ${pdfNum(yPdf(y2))} ${pdfNum(x)} ${pdfNum(yPdf(y))} c`);
    } else if (cmd === 'Z') {
      ops.push('h');
    }
  }
  return ops.join('\n');
}

/** Emits exact PDF vector path operators for rect, ellipse, line, and transformed SVG path shapes. */
export function shapePathOps(shape: VectorShape, pageH: number): string {
  const yPdf = (y: number) => pageH - y;
  if (shape.type === 'rect') {
    const x = shape.x, y = yPdf(shape.y + shape.h), w = shape.w, h = shape.h;
    return `${pdfNum(x)} ${pdfNum(y)} ${pdfNum(w)} ${pdfNum(h)} re`;
  }
  if (shape.type === 'ellipse') {
    const cx = shape.x + shape.w / 2, cy = yPdf(shape.y + shape.h / 2);
    const rx = Math.abs(shape.w) / 2, ry = Math.abs(shape.h) / 2, k = 0.5522847498;
    return [
      `${pdfNum(cx + rx)} ${pdfNum(cy)} m`,
      `${pdfNum(cx + rx)} ${pdfNum(cy + ry * k)} ${pdfNum(cx + rx * k)} ${pdfNum(cy + ry)} ${pdfNum(cx)} ${pdfNum(cy + ry)} c`,
      `${pdfNum(cx - rx * k)} ${pdfNum(cy + ry)} ${pdfNum(cx - rx)} ${pdfNum(cy + ry * k)} ${pdfNum(cx - rx)} ${pdfNum(cy)} c`,
      `${pdfNum(cx - rx)} ${pdfNum(cy - ry * k)} ${pdfNum(cx - rx * k)} ${pdfNum(cy - ry)} ${pdfNum(cx)} ${pdfNum(cy - ry)} c`,
      `${pdfNum(cx + rx * k)} ${pdfNum(cy - ry)} ${pdfNum(cx + rx)} ${pdfNum(cy - ry * k)} ${pdfNum(cx + rx)} ${pdfNum(cy)} c h`,
    ].join('\n');
  }
  if (shape.type === 'line') {
    return `${pdfNum(shape.x)} ${pdfNum(yPdf(shape.y))} m ${pdfNum(shape.x + shape.w)} ${pdfNum(yPdf(shape.y + shape.h))} l`;
  }
  if (shape.type === 'path' && shape.d) {
    const t = pathTransform(shape);
    const tm: Mat = [t.sx, 0, 0, t.sy, t.tx, t.ty];
    const m = shape.rot ? multiply(shapeMatrix(shape), tm) : tm;
    const normal = normalizePath(shape.d, m);
    if (normal) return normalizedSvgToPdfOps(normal.d, pageH);
  }
  return `${pdfNum(shape.x)} ${pdfNum(yPdf(shape.y + shape.h))} ${pdfNum(shape.w)} ${pdfNum(shape.h)} re`;
}

/** Emits PDF stroke style operators (lineCap, lineJoin, dash) when present on a shape. */
export function strokeStyleOps(shape: VectorShape): string {
  const ops: string[] = [];
  if (shape.cap === 'round') ops.push('1 J');
  else if (shape.cap === 'square') ops.push('2 J');
  else if (shape.cap === 'butt') ops.push('0 J');
  if (shape.join === 'round') ops.push('1 j');
  else if (shape.join === 'bevel') ops.push('2 j');
  else if (shape.join === 'miter') ops.push('0 j');
  if (shape.dash?.length) ops.push(`[${shape.dash.map(pdfNum).join(' ')}] 0 d`);
  return ops.join(' ');
}

/** Safe raster expansion margin (in doc px) so blur, glow and drop shadows are never clipped at layerBox edges. */
export function fxRasterMargin(fxLayers: FxLayer[]): number {
  let margin = 0;
  for (const fx of fxLayers) {
    for (const op of fx.ops) {
      if (!op.enabled) continue;
      if (op.kind === 'blur') margin = Math.max(margin, Math.ceil(Number(op.params.radius ?? op.params.amount ?? 8) * 3));
      else if (op.kind === 'glow') margin = Math.max(margin, Math.ceil(Number(op.params.radius ?? op.params.size ?? 16) * 3));
      else if (op.kind === 'shadow') {
        const blur = Number(op.params.blur ?? op.params.radius ?? 12);
        const dx = Math.abs(Number(op.params.x ?? op.params.dx ?? 0));
        const dy = Math.abs(Number(op.params.y ?? op.params.dy ?? 0));
        margin = Math.max(margin, Math.ceil(blur * 3 + Math.max(dx, dy)));
      } else if (op.kind === 'flare') {
        margin = Math.max(margin, Math.ceil(Number(op.params.radius ?? op.params.size ?? 32) * 2));
      }
    }
  }
  return margin;
}

/** Computes FX rasterization scale from target DPI, capped by MAX_EXPORT_PIXELS to prevent browser OOM. */
export function clampFxScale(boxW: number, boxH: number, targetDpi: number): { scale: number; effectiveDpi: number } {
  const safeDpi = Math.max(72, Math.min(1200, targetDpi));
  const rawScale = safeDpi / 96;
  const area = Math.max(1, boxW * boxH);
  const maxScale = Math.sqrt(MAX_EXPORT_PIXELS / area);
  const scale = Math.min(rawScale, maxScale);
  return { scale, effectiveDpi: Math.round(scale * 96) };
}

/** Returns true when a layer uses explicit CMYK color values that would be converted through sRGB during FX rasterization. */
export function layerHasDirectCmyk(layer: Layer): boolean {
  if (layer.type === 'text') return layer.colorValue?.model === 'cmyk';
  if (layer.type === 'vector') {
    return layer.shapes.some((s) => s.fillColor?.model === 'cmyk' || s.strokeColor?.model === 'cmyk');
  }
  return false;
}

/** Browser-side FX rasterizer using the live canvas renderer; returns null in headless Node environments. */
export function browserRasterizeFx(req: FxRasterRequest): FxRasterResult {
  if (typeof document === 'undefined') return null;
  const width = Math.max(1, Math.round(req.box.w * req.scale));
  const height = Math.max(1, Math.round(req.box.h * req.scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.save();
  ctx.scale(req.scale, req.scale);
  ctx.translate(-req.box.x, -req.box.y);
  const subDoc: DesignDoc = {
    ...req.doc,
    background: req.kind === 'below' ? (req.pageBackground !== undefined ? req.pageBackground : req.doc.background) : null,
    layers: req.layers,
  };
  drawDoc(ctx, subDoc, { resolution: 'document', exportScale: req.scale, unclipped: true, viewport: req.box });
  ctx.restore();
  const img = ctx.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength) };
}
