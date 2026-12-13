import { createCanvas, ctx2d } from '../../lib/media';
import type { Layer } from '../types';
import type { Box } from './doc';
import { editorCacheBudget } from './cacheBudget';
import { bufferVersion, rasterBufferIds } from './raster';

/*
 * Retained tiles for the infinite (multi-page) stage, the counterpart of RetainedPage for documents whose content is
 * not one page at (0,0). The world is cut into TILE×TILE device-pixel tiles at the current view scale; each tile
 * keeps its composite while the layers that reach it are unchanged (same layer object, same pixel versions), so
 * panning reuses every tile already on screen and a pointer move with no edit composes nothing. Memory is bounded:
 * tiles exist only where the view has been, and they share the editor's cache budget (oldest go first).
 */
export const TILE = 512;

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
  const scale = m.a, T = TILE / scale;
  // Tiles are blitted at whole device pixels; the view's sub-pixel phase is composed into them (and keyed).
  const ex = Math.floor(m.e), ey = Math.floor(m.f), px = Math.round((m.e - ex) * 64) / 64, py = Math.round((m.f - ey) * 64) / 64;
  const boxes = layers.map(paintBox);
  const tx0 = Math.floor(vp.x / T), ty0 = Math.floor(vp.y / T);
  const tx1 = Math.floor((vp.x + vp.w) / T), ty1 = Math.floor((vp.y + vp.h) / T);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const tb = { x: tx * T, y: ty * T, w: T, h: T };
      const inTile: Layer[] = [];
      layers.forEach((l, i) => { const b = boxes[i]; if (!b || overlaps(b, tb)) inTile.push(l); });
      if (!inTile.length) continue;
      const id = `${docId}:${scale}:${px}:${py}:${tx}:${ty}`;
      const key: unknown[] = [hideLayerId, fontEpoch];
      for (const l of inTile) key.push(l, ...rasterBufferIds([l]).map(bufferVersion));
      let tile = tiles.get(id);
      if (tile && sameKey(tile.key, key)) editorCacheBudget.touch(`tile:${id}`);
      else {
        const canvas = tile?.canvas ?? createCanvas(TILE, TILE), c = ctx2d(canvas);
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, TILE, TILE);
        c.setTransform(scale, 0, 0, scale, px - tx * TILE, py - ty * TILE);
        for (const l of inTile) paint(c, l);
        tile = { key, canvas };
        tiles.set(id, tile);
        editorCacheBudget.put(`tile:${id}`, TILE * TILE * 4, () => tiles.delete(id));
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(tile.canvas, ex + tx * TILE, ey + ty * TILE);
      ctx.restore();
    }
  }
  return true;
}
