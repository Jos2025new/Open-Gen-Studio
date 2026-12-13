import { createCanvas } from '../../lib/media';
import type { DesignDoc, RasterLayer } from '../types';
import { blobDb } from '../../lib/idb';
import { getRasterSurface } from './raster';
import { place, type RasterSurface } from './rasterSurface';
import { withSurfaces } from './thumbSurface';
import { drawDoc } from './render';

/* A small picture of a document for the Library's tiles. The same draw as the canvas picker's thumbnail (drawDoc, origin 'thumbnail').
   Cached by document id + updatedAt (LRU, THUMB_CACHE pictures), never on a list repaint. At most THUMB_JOBS are drawn at once, and the
   stored pixels are read here, already reduced to thumbnail size, and let go: a thumbnail never touches the global buffers
   (raster.ts), writes nothing, and leaves a layer it cannot read blank. */

const THUMB_SIDE = 192;
export const THUMB_CACHE = 96;
export const THUMB_JOBS = 2;
/** A tile of the document being edited waits this long without a change before it is drawn again. */
export const THUMB_QUIET_MS = 1500;
const cache = new Map<string, Promise<HTMLCanvasElement>>();
let running = 0;
const waiting: Array<() => void> = [];

async function slot<T>(job: () => Promise<T>): Promise<T> {
  if (running >= THUMB_JOBS) await new Promise<void>((go) => waiting.push(go));
  running++;
  try { return await job(); } finally { running--; waiting.shift()?.(); }
}

export function thumbSize(doc: Pick<DesignDoc, 'width' | 'height'>, side = THUMB_SIDE): { w: number; h: number } {
  const k = side / Math.max(doc.width, doc.height, 1);
  return { w: Math.max(1, Math.round(doc.width * k)), h: Math.max(1, Math.round(doc.height * k)) };
}

/**
 * The pixels of a raster layer at thumbnail scale. A buffer in memory is used as it is (read only). Otherwise the stored
 * blob (key `raster:<id>`, as raster.ts keys it; a full buffer at the layer's pixel size) is decoded reduced and the
 * bitmap closed. Missing or unreadable pixels give nothing: the layer stays blank and nothing is written.
 */
async function thumbSurface(l: RasterLayer, k: number): Promise<RasterSurface | undefined> {
  const loaded = getRasterSurface(l.id);
  if (loaded) return loaded;
  try {
    const blob = await blobDb.get(`raster:${l.id}`);
    if (!blob) return undefined;
    const s = Math.min(1, (l.width * k) / Math.max(1, l.pxWidth)), w = Math.max(1, Math.round(l.pxWidth * s)), h = Math.max(1, Math.round(l.pxHeight * s));
    const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    try {
      const c = createCanvas(w, h);
      c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      return { canvas: place(c, { x0: 0, y0: 0, fw: w, fh: h }), x0: 0, y0: 0, fw: w, fh: h };
    } finally { bmp.close(); }
  } catch { return undefined; }
}

/** The page at its aspect ratio (white where it has no background), its layers drawn, and with `guides` its guide lines on top. */
export function renderDocThumb(doc: DesignDoc, opts: { guides?: boolean } = {}): Promise<HTMLCanvasElement> {
  const key = `${doc.id}|${doc.updatedAt}|${doc.width}x${doc.height}|${doc.layers.length}|${opts.guides ? 'g' : 'd'}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const p = slot(async () => {
    const { w, h } = thumbSize(doc), k = w / Math.max(doc.width, 1);
    const have = new Map<string, RasterSurface>();
    for (const l of doc.layers) {
      // A masked vector layer is drawn through its mask's pixels (vectorMask.ts), which are read the same way.
      const px = l.type === 'raster' ? l : l.type === 'vector' ? l.pixelMask : undefined;
      if (!px || !l.visible) continue;
      const sf = await thumbSurface(px, k);
      if (sf) have.set(px.id, sf);
    }
    const canvas = createCanvas(w, h), ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.scale(k, k);
    withSurfaces((id) => have.get(id), () => drawDoc(ctx, doc, { origin: 'thumbnail' }));
    ctx.restore();
    if (opts.guides && doc.guides) {
      ctx.strokeStyle = '#00a6ff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const x of doc.guides.x) { const px = Math.round(x * k) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, h); }
      for (const y of doc.guides.y) { const py = Math.round(y * k) + 0.5; ctx.moveTo(0, py); ctx.lineTo(w, py); }
      ctx.stroke();
    }
    return canvas;
  });
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  while (cache.size > THUMB_CACHE) cache.delete(cache.keys().next().value as string);
  return p;
}
