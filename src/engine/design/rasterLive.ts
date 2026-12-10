import { span } from '../../lib/trace';
import { createCanvas, ctx2d } from '../../lib/media';
import { hexRgb, reachScale, segmentBox, stampSegment, type BrushTip } from './brushEngine';
import { repaintDabs, skipDabs, stampTip, type DabState } from './brushDabs';
import { layMask, strokeSegment } from './rasterDraw';
import { geometryOf, growTo, place, regionOf, regrid, type Region } from './rasterSurface';

/** Layers whose current stroke erases: it only takes pixels away, so it never grows the layer's box. */
const erasing = new Set<string>();
export const erasingLive = (layerId: string): boolean => erasing.has(layerId);
/** Sets whether the layer's stroke erases; returns whether it did. */
export function markErasing(layerId: string, on: boolean): boolean {
  const was = erasing.has(layerId);
  if (on) erasing.add(layerId); else erasing.delete(layerId);
  return was;
}

/**
 * A stroke being painted, as SAI does it: segments go into a mask (overlaps keep the strongest coverage), and the
 * layer is its pixels before the stroke with the mask laid over at the brush opacity. Only the area the new
 * segment touches is recomposed. base, mask and the working canvas share one place and grow together (paintLive).
 */
export interface LiveStroke {
  base: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  color: string;
  opacity: number;
  erase: boolean;
  /** The pixel selection, in full-buffer pixels: paint and erase land only inside it (as GIMP and Krita do). */
  clip?: HTMLCanvasElement | null;
  /** The brush tip (brushEngine.ts); absent = canvas lines, as strokes were painted before the engine. */
  tip?: BrushTip;
  /** The last segment's width and density: the next one starts from them. */
  last?: { width: number; density: number };
  /**
   * The mask's pixels, kept in memory: segments are stamped here and only the touched area is written to the mask
   * canvas, never read back (a GPU wait). Absent for very large layers.
   */
  pixels?: ImageData;
  /** Dab mode walker (brushDabs.ts). */
  dabs?: DabState;
}

export interface LiveBufferEnv {
  ownerOf: (canvas: HTMLCanvasElement) => string | undefined;
  replaceBuffer: (owner: string, prev: HTMLCanvasElement, next: HTMLCanvasElement) => void;
  touchBuffer: (canvas: HTMLCanvasElement | undefined) => void;
  markDirty: (layerId: string, d: { x0: number; y0: number; x1: number; y1: number }) => void;
  markHistoryDirty: (canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number) => void;
  extendStrokeSpan: (layerId: string, reg: Region) => void;
}

// Above this many pixels the live mask is read per segment as before, instead of holding a full copy in memory.
const LIVE_PIXELS_MAX = 16_000_000;
function livePixels(live: LiveStroke): ImageData | undefined {
  if (!live.pixels && typeof ImageData !== 'undefined' && live.mask.width * live.mask.height <= LIVE_PIXELS_MAX) live.pixels = new ImageData(live.mask.width, live.mask.height);
  return live.pixels;
}

// A brush stroke is being painted (from its first segment until its edit is committed): the FX cache may then
// show a filtered result a few frames old instead of filtering again on every move (render.ts).
let liveStroke = false;
export const paintingLive = () => liveStroke;
export const endLiveStroke = () => { liveStroke = false; };

export function beginLiveStroke(base: HTMLCanvasElement, color: string, opacity: number, erase: boolean, clip?: HTMLCanvasElement | null, tip?: BrushTip): LiveStroke {
  liveStroke = true;
  return { base, mask: place(createCanvas(base.width, base.height), geometryOf(base)), color, opacity, erase, clip, tip };
}

/**
 * Make the working canvas, its base and the mask cover `need` (full-buffer pixels), growing them together when the
 * stroke leaves the box. Returns the working canvas (the store follows it).
 */
function fitLive(env: LiveBufferEnv, buf: HTMLCanvasElement, live: LiveStroke, need: Region): HTMLCanvasElement {
  const next = growTo(buf, need);
  if (next === buf) return buf;
  const box = regionOf(next)!;
  const oldMask = live.mask, oldPixels = live.pixels;
  live.base = regrid(live.base, box);
  live.mask = regrid(oldMask, box);
  if (oldPixels) {
    const pixels = new ImageData(live.mask.width, live.mask.height);
    const g = geometryOf(oldMask), dx = g.x0 - box.x0, dy = g.y0 - box.y0;
    for (let row = 0; row < oldMask.height; row++) pixels.data.set(oldPixels.data.subarray(row * oldMask.width * 4, (row + 1) * oldMask.width * 4), ((row + dy) * pixels.width + dx) * 4);
    live.pixels = pixels;
  }
  const owner = env.ownerOf(buf);
  if (owner !== undefined) env.replaceBuffer(owner, buf, next);
  return next;
}

/** The full-buffer area a segment with `reach` touches (tip box and padded box), inside the page. */
function segmentRegion(a: { x: number; y: number }, b: { x: number; y: number }, reach: number, fw: number, fh: number): Region | null {
  const pad = reach / 2 + 2;
  const sb = segmentBox([a.x, a.y, b.x, b.y, reach]);
  const x0 = Math.min(Math.floor(Math.min(a.x, b.x) - pad), sb.x), y0 = Math.min(Math.floor(Math.min(a.y, b.y) - pad), sb.y);
  const x1 = Math.max(Math.ceil(Math.max(a.x, b.x) + pad), sb.x + sb.w), y1 = Math.max(Math.ceil(Math.max(a.y, b.y) + pad), sb.y + sb.h);
  const r = { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(fw, x1), y1: Math.min(fh, y1) };
  return r.x1 > r.x0 && r.y1 > r.y0 ? r : null;
}

export function paintLiveStroke(env: LiveBufferEnv, buf0: HTMLCanvasElement, live: LiveStroke, a: { x: number; y: number }, b: { x: number; y: number }, width: number, density = 1): HTMLCanvasElement {
  env.touchBuffer(buf0);
  const owner = env.ownerOf(buf0);
  // A segment starts at the previous width: its box covers the wider of the two.
  const reach = Math.max(width, live.tip ? live.last?.width ?? 0 : 0) * reachScale(live.tip);
  if (owner) {
    const r = reach / 2 + 2;
    const d = { x0: Math.min(a.x, b.x) - r, y0: Math.min(a.y, b.y) - r, x1: Math.max(a.x, b.x) + r, y1: Math.max(a.y, b.y) + r };
    markErasing(owner, live.erase);
    env.markDirty(owner, d);
    env.extendStrokeSpan(owner, { x0: Math.floor(d.x0), y0: Math.floor(d.y0), x1: Math.ceil(d.x1), y1: Math.ceil(d.y1) });
  }
  const end = span('raster', 'live');
  try {
    const g0 = geometryOf(buf0);
    const region = segmentRegion(a, b, reach, g0.fw, g0.fh);
    if (!region) { skipDabs(live, [a.x, a.y, b.x, b.y, width], density); return buf0; }
    const buf = fitLive(env, buf0, live, region);
    const g = geometryOf(buf);
    const A = { x: a.x - g.x0, y: a.y - g.y0 }, B = { x: b.x - g.x0, y: b.y - g.y0 };
    if (live.tip) {
      // Tip engine: the segment's coverage enters the mask where it is stronger.
      const box = segmentBox([A.x, A.y, B.x, B.y, reach]);
      const x = Math.max(0, box.x), y = Math.max(0, box.y), w = Math.min(buf.width, box.x + box.w) - x, h = Math.min(buf.height, box.y + box.h) - y;
      if (w > 0 && h > 0) {
        const m = ctx2d(live.mask), all = livePixels(live);
        if (all) {
          stampTip(live, all, 0, 0, g, [a.x, a.y, b.x, b.y, width], density);
          m.putImageData(all, 0, 0, x, y, w, h);
        } else {
          const img = m.getImageData(x, y, w, h);
          stampTip(live, img, x, y, g, [a.x, a.y, b.x, b.y, width], density);
          m.putImageData(img, x, y);
        }
        live.last = { width, density };
      }
    } else strokeSegment(ctx2d(live.mask), A, B, { width, color: live.color, opacity: 1, erase: false });
    const pad = reach / 2 + 2;
    const x = Math.max(0, Math.floor(Math.min(A.x, B.x) - pad)), y = Math.max(0, Math.floor(Math.min(A.y, B.y) - pad));
    const x1 = Math.min(buf.width, Math.ceil(Math.max(A.x, B.x) + pad)), y1 = Math.min(buf.height, Math.ceil(Math.max(A.y, B.y) + pad));
    const w = x1 - x, h = y1 - y;
    if (w <= 0 || h <= 0) return buf;
    env.markHistoryDirty(buf, x + g.x0, y + g.y0, w, h);
    if (live.clip) {
      // Keep the stroke only inside the selection.
      const m = ctx2d(live.mask);
      m.save();
      m.globalCompositeOperation = 'destination-in';
      m.drawImage(live.clip, x + g.x0, y + g.y0, w, h, x, y, w, h);
      m.restore();
    }
    const ctx = ctx2d(buf), bg = geometryOf(live.base);
    ctx.save();
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(live.base, x + g.x0 - bg.x0, y + g.y0 - bg.y0, w, h, x, y, w, h);
    ctx.restore();
    layMask(ctx, live.mask, x, y, x, y, w, h, live.tip, live.opacity, live.erase, live.base, bg.x0 - g.x0, bg.y0 - g.y0);
    return buf;
  } finally { end(); }
}

/**
 * Paint again the part of the live stroke that `changed` covered (their old extent), from all of `segments`: what
 * the end taper needs (the mask keeps the strongest coverage, so it cannot shrink in place).
 */
export function repaintLiveStroke(env: LiveBufferEnv, buf0: HTMLCanvasElement, live: LiveStroke, changed: readonly (readonly number[])[], segments: readonly (readonly number[])[], densities?: readonly number[]): HTMLCanvasElement {
  if (!live.tip || !changed.length) return buf0;
  env.touchBuffer(buf0);
  const boxes = changed.map((s) => segmentBox(s, live.tip));
  const g0 = geometryOf(buf0);
  const rx0 = Math.max(0, Math.min(...boxes.map((b) => b.x))), ry0 = Math.max(0, Math.min(...boxes.map((b) => b.y)));
  const rx1 = Math.min(g0.fw, Math.max(...boxes.map((b) => b.x + b.w))), ry1 = Math.min(g0.fh, Math.max(...boxes.map((b) => b.y + b.h)));
  if (rx1 <= rx0 || ry1 <= ry0) return buf0;
  const buf = fitLive(env, buf0, live, { x0: rx0, y0: ry0, x1: rx1, y1: ry1 });
  const g = geometryOf(buf), bg = geometryOf(live.base);
  const x = rx0 - g.x0, y = ry0 - g.y0, w = rx1 - rx0, h = ry1 - ry0;
  env.markHistoryDirty(buf, rx0, ry0, w, h);
  const m = ctx2d(live.mask), rgb = hexRgb(live.color), img = m.createImageData(w, h);
  const local = (seg: readonly number[]) => [seg[0] - g.x0, seg[1] - g.y0, seg[2] - g.x0, seg[3] - g.y0, seg[4]];
  if (live.tip.dabs) repaintDabs(live, img, x, y, g, segments, densities);
  else segments.forEach((seg, i) => {
    const s = local(seg), b = segmentBox(s, live.tip);
    if (b.x < x + w && b.x + b.w > x && b.y < y + h && b.y + b.h > y) stampSegment(img, x, y, s, densities?.[i] ?? 1, live.tip!, rgb, i ? { width: segments[i - 1][4], density: densities?.[i - 1] ?? 1 } : undefined);
  });
  m.putImageData(img, x, y);
  // The in-memory copy follows, so a later segment never writes back the tail as it was before the taper.
  const all = live.pixels;
  if (all) for (let row = 0; row < h; row++) all.data.set(img.data.subarray(row * w * 4, (row + 1) * w * 4), ((y + row) * all.width + x) * 4);
  if (live.clip) {
    m.save();
    m.globalCompositeOperation = 'destination-in';
    m.drawImage(live.clip, rx0, ry0, w, h, x, y, w, h);
    m.restore();
  }
  const ctx = ctx2d(buf);
  ctx.clearRect(x, y, w, h);
  ctx.drawImage(live.base, x + g.x0 - bg.x0, y + g.y0 - bg.y0, w, h, x, y, w, h);
  layMask(ctx, live.mask, x, y, x, y, w, h, live.tip, live.opacity, live.erase, live.base, bg.x0 - g.x0, bg.y0 - g.y0);
  return buf;
}
