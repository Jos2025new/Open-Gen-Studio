import { createCanvas, ctx2d } from '../../lib/media';
import type { Layer } from '../types';
import type { Box } from './doc';
import { editorCacheBudget } from './cacheBudget';
import { bufferVersion, rasterBufferIds } from './raster';

/*
 * Retained tiles for the infinite (multi-page) stage, the counterpart of RetainedPage for documents whose content is
 * not one page at (0,0). The world is cut into TILE×TILE pixel tiles at a quantized view scale (drawn scaled to the exact view); each tile
 * keeps its composite while the layers that reach it are unchanged (same layer object, same pixel versions), so
 * panning reuses every tile already on screen and a pointer move with no edit composes nothing. Memory is bounded:
 * tiles exist only where the view has been, and they share the editor's cache budget (oldest go first).
 */
const TILE = 512;
/** The tile scale for a view scale: the next step of 2^(1/4) at or above it (exact steps map to themselves). */
export function tileScale(scale: number): number {
  return 2 ** (Math.ceil(Math.log2(scale) * 4 - 1e-9) / 4);
}

interface Tile { key: unknown[]; canvas: HTMLCanvasElement }
const tiles = new Map<string, Tile>();
let fontEpoch = 0;
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => { fontEpoch++; });

const sameKey = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((k, i) => k === b[i]);
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Forget every tile (tests; a document switch drops them through the budget anyway). */
export function clearInfiniteTiles(): void {
  for (const k of tiles.keys()) editorCacheBudget.remove(`tile:${k}`);
  tiles.clear();
}

/**
 * Draws `layers` (already culled to plain 'draw' steps, in order) through the tile cache. Returns false when the
 * view is turned or skewed (the caller then draws directly). `paintBox` is a layer's painted box with its margins;
 * null means "may paint anywhere" (the layer then belongs to every tile).
 */
export function drawTiled(
  ctx: CanvasRenderingContext2D,
  docId: string,
  layers: Layer[],
  paint: (c: CanvasRenderingContext2D, l: Layer) => void,
  paintBox: (l: Layer) => Box | null,
  vp: Box,
  hideLayerId?: string,
): boolean {
  const m = ctx.getTransform();
  if (m.b !== 0 || m.c !== 0 || m.a <= 0 || Math.abs(m.a - m.d) > 1e-9) return false;
  // Blend modes mix with what is underneath (the page paper, drawn before): a tile composed over transparent would
  // differ from the export, so such frames draw directly (WYSIWYG wins over the cache).
  if (layers.some((l) => l.blend && l.blend !== 'normal')) return false;
  // Tiles live at a quantized scale (steps of 2^(1/4), never below the view so they only shrink) and whole bucket
  // pixels, so neither a sub-pixel pan nor a continuous zoom changes their ids: they are drawn scaled to the exact view.
  const bucket = tileScale(m.a), T = TILE / bucket;
  const boxes = layers.map(paintBox);
  const tx0 = Math.floor(vp.x / T), ty0 = Math.floor(vp.y / T);
  const tx1 = Math.floor((vp.x + vp.w) / T), ty1 = Math.floor((vp.y + vp.h) / T);
  // Device position of world x/y, rounded so neighbouring tiles share their edges exactly (no seams).
  const dx = (x: number) => Math.round(m.a * x + m.e), dy = (y: number) => Math.round(m.d * y + m.f);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tb = { x: tx * T, y: ty * T, w: T, h: T };
      const inTile: Layer[] = [];
      layers.forEach((l, i) => { const b = boxes[i]; if (!b || overlaps(b, tb)) inTile.push(l); });
      if (!inTile.length) continue;
      const id = `${docId}:${bucket}:${tx}:${ty}`;
      const key: unknown[] = [hideLayerId, fontEpoch];
      for (const l of inTile) key.push(l, ...rasterBufferIds([l]).map(bufferVersion));
      let tile = tiles.get(id);
      if (tile && sameKey(tile.key, key)) editorCacheBudget.touch(`tile:${id}`);
      else {
        const canvas = tile?.canvas ?? createCanvas(TILE, TILE), c = ctx2d(canvas);
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, TILE, TILE);
        c.setTransform(bucket, 0, 0, bucket, -tx * TILE, -ty * TILE);
        for (const l of inTile) paint(c, l);
        tile = { key, canvas };
        tiles.set(id, tile);
        editorCacheBudget.put(`tile:${id}`, TILE * TILE * 4, () => tiles.delete(id));
      }
      const x0 = dx(tb.x), y0 = dy(tb.y), x1 = dx(tb.x + T), y1 = dy(tb.y + T);
      if (x1 <= x0 || y1 <= y0) continue;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(tile.canvas, x0, y0, x1 - x0, y1 - y0);
      ctx.restore();
    }
  }
  return true;
}
