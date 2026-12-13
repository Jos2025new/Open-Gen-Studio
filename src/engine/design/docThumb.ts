import { createCanvas } from '../../lib/media';
import type { DesignDoc } from '../types';
import { lendBuffers } from './raster';
import { drawDoc } from './render';

/* A small picture of a document for the Library's tiles. The same draw as the canvas picker's thumbnail (drawDoc, origin 'thumbnail').
   Cached by document id + updatedAt (LRU, THUMB_CACHE pictures), never on a list repaint. At most THUMB_JOBS are drawn at once, and the
   full-size pixels they need are lent (lendBuffers) and freed again: a Library of many designs keeps no decoded rasters in memory. */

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

/** The page at its aspect ratio (white where it has no background), its layers drawn, and with `guides` its guide lines on top. */
export function renderDocThumb(doc: DesignDoc, opts: { guides?: boolean } = {}): Promise<HTMLCanvasElement> {
  const key = `${doc.id}|${doc.updatedAt}|${doc.width}x${doc.height}|${doc.layers.length}|${opts.guides ? 'g' : 'd'}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const p = slot(async () => {
    const release = await lendBuffers(doc.layers);
    try {
      const { w, h } = thumbSize(doc), canvas = createCanvas(w, h), ctx = canvas.getContext('2d')!, k = w / Math.max(doc.width, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.scale(k, k);
      drawDoc(ctx, doc, { origin: 'thumbnail' });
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
    } finally { release(); }
  });
  p.catch(() => cache.delete(key));
  cache.set(key, p);
  while (cache.size > THUMB_CACHE) cache.delete(cache.keys().next().value as string);
  return p;
}
