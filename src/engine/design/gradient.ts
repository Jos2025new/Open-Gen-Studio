import type { DesignDoc } from '../types';
import { createCanvas, ctx2d } from '../../lib/media';
import { setDoc } from '../../store/store';
import { insertLayer, newRasterLayer } from './doc';
import { record } from './history';
import { getSelection, maskAt, selectionBox, selectionMask, selectionPath, type PixelSelection } from './pixelSelection';
import { pageForBox } from './pages';
import { setBuffer } from './raster';

/* Gradient tool, as in Paint Tool SAI 2: drag a line; linear or radial; main color to second color or to transparent.
   It lands on a new layer above the active one (the artwork below is untouched), clipped to the pixel selection. */

export interface GradientSpec {
  shape: 'linear' | 'radial';
  /** 'two': main color → second color; 'fade': main color → transparent. */
  mode: 'two' | 'fade';
  color: string;
  color2: string;
  reverse?: boolean;
  opacity: number;
}

const withAlpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

type PagedDoc = Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages' | 'activePageId'>;
/** The page the gradient lands on (world, whole pixels): the one the selection is on, else the active page. */
export function gradientArea(doc: PagedDoc, sel?: PixelSelection | null): { x: number; y: number; w: number; h: number } {
  const p = pageForBox(doc, sel ? selectionBox(doc, sel) : null);
  return { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.width), h: Math.round(p.height) };
}

/** Paint the gradient from (x0, y0) to (x1, y1) over gradientArea on `ctx` (world coordinates), clipped to `sel`. */
export function paintGradient(ctx: CanvasRenderingContext2D, doc: PagedDoc, spec: GradientSpec, x0: number, y0: number, x1: number, y1: number, sel?: PixelSelection | null): void {
  const g = spec.shape === 'radial'
    ? ctx.createRadialGradient(x0, y0, 0, x0, y0, Math.max(1, Math.hypot(x1 - x0, y1 - y0)))
    : ctx.createLinearGradient(x0, y0, x1, y1);
  let a = spec.color, b = spec.mode === 'fade' ? withAlpha(spec.color, 0) : spec.color2;
  if (spec.reverse) [a, b] = [b, a];
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.save();
  ctx.globalAlpha *= spec.opacity;
  if (sel?.mask) {
    // A pixel mask (magic wand, added selections) cannot clip: paint on a page-sized sheet and keep only the mask.
    const mask = selectionMask(doc, sel), at = maskAt(doc, sel);
    const sheet = createCanvas(mask.width, mask.height);
    const sc = ctx2d(sheet);
    if (at.x || at.y) sc.translate(-at.x, -at.y);
    const g2 = spec.shape === 'radial' ? sc.createRadialGradient(x0, y0, 0, x0, y0, Math.max(1, Math.hypot(x1 - x0, y1 - y0))) : sc.createLinearGradient(x0, y0, x1, y1);
    g2.addColorStop(0, a);
    g2.addColorStop(1, b);
    sc.fillStyle = g2;
    sc.fillRect(at.x, at.y, sheet.width, sheet.height);
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.globalCompositeOperation = 'destination-in';
    sc.drawImage(mask, 0, 0);
    ctx.drawImage(sheet, at.x, at.y);
    ctx.restore();
    return;
  }
  if (sel) {
    selectionPath(ctx, doc, sel);
    ctx.clip('evenodd');
  }
  ctx.fillStyle = g;
  const area = gradientArea(doc, sel);
  ctx.fillRect(area.x, area.y, area.w, area.h);
  ctx.restore();
}

/** The gradient as a new page-sized layer above the active one. One undo step. */
export function applyGradient(sessionId: string, doc: DesignDoc, spec: GradientSpec, x0: number, y0: number, x1: number, y1: number): void {
  // Born on its page (the selection's, else the active one), as addEmptyLayer places new layers.
  const sel = getSelection(doc.id), area = gradientArea(doc, sel);
  const canvas = createCanvas(area.w, area.h), c = ctx2d(canvas);
  if (area.x || area.y) c.translate(-area.x, -area.y);
  paintGradient(c, doc, { ...spec, opacity: 1 }, x0, y0, x1, y1, sel);
  const layer = { ...newRasterLayer('Gradient', { x: area.x, y: area.y, width: area.w, height: area.h }, { width: area.w, height: area.h }), opacity: spec.opacity };
  record(doc);
  setBuffer(layer.id, canvas);
  setDoc(sessionId, doc.id, (d) => insertLayer(d, layer, 'above'));
}

/** A new gradient: from the color to transparent. */
export const GRADIENT_DEFAULT = { shape: 'linear' as const, mode: 'fade' as const, color2: '#000000', opacity: 1, reverse: false };
