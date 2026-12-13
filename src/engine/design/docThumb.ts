import { createCanvas } from '../../lib/media';
import type { DesignDoc } from '../types';
import { ensureBuffers } from './raster';
import { drawDoc } from './render';

/* A small picture of a document for the Library's tiles. The same draw as the canvas picker's thumbnail (drawDoc, origin 'thumbnail'),
   made once per document object (a change makes a new object, so it is drawn again) and cached; never on a list repaint. */

const THUMB_SIDE = 192;
const done = new WeakMap<DesignDoc, Map<string, Promise<HTMLCanvasElement>>>();

export function thumbSize(doc: Pick<DesignDoc, 'width' | 'height'>, side = THUMB_SIDE): { w: number; h: number } {
  const k = side / Math.max(doc.width, doc.height, 1);
  return { w: Math.max(1, Math.round(doc.width * k)), h: Math.max(1, Math.round(doc.height * k)) };
}

/** The page at its aspect ratio (white where it has no background), its layers drawn, and with `guides` its guide lines on top. */
export function renderDocThumb(doc: DesignDoc, opts: { guides?: boolean } = {}): Promise<HTMLCanvasElement> {
  const key = opts.guides ? 'g' : 'd';
  let by = done.get(doc);
  if (!by) done.set(doc, (by = new Map()));
  let p = by.get(key);
  if (!p) {
    p = ensureBuffers(doc.layers).then(() => {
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
    });
    by.set(key, p);
  }
  return p;
}
