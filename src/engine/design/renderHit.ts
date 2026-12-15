import type { DesignDoc, Layer } from '../types';
import type { Box } from './doc';
import { bufferAlpha } from './hitAlpha';
import { vectorLayerHit } from './objectHit';
import { getRasterSurface } from './raster';
import { maskContains } from './vectorMask';

export interface HitDeps {
  layerBox: (l: Layer) => Box | null;
  toLayerSpace: (l: Layer, x: number, y: number) => [number, number];
}

/**
 * The topmost visible layer with something drawn exactly at (x, y): raster layers by their pixels (alpha), others
 * by their box. Big transparent layers (a paint layer the size of the page) no longer catch every click.
 */
export function hitTestPixelWith(doc: DesignDoc, x: number, y: number, deps: HitDeps): Layer | null {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!l.visible) continue;
    const b = deps.layerBox(l);
    if (!b || x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) continue;
    if (l.type === 'vector') {
      if (!maskContains(l, x, y)) continue;
      if (vectorLayerHit(l, x, y)) return l;
      continue;
    }
    if (l.type !== 'raster') return l;
    const surface = getRasterSurface(l.id);
    if (!surface) continue;
    const [lx, ly] = deps.toLayerSpace(l, x, y);
    const px = Math.floor(((lx - l.x) / l.width) * surface.fw);
    const py = Math.floor(((ly - l.y) / l.height) * surface.fh);
    if (px < 0 || py < 0 || px >= surface.fw || py >= surface.fh) continue;
    const buf = surface.canvas, bx = px - surface.x0, by = py - surface.y0;
    const r = Math.max(1, Math.round((surface.fw / Math.max(1, l.width)) * 3));
    const x0 = Math.max(0, bx - r), y0 = Math.max(0, by - r);
    const alpha = bufferAlpha(l.id, buf), x1 = Math.min(buf.width, x0 + r * 2 + 1), y1 = Math.min(buf.height, y0 + r * 2 + 1);
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) if (alpha[yy * buf.width + xx] > 16) return l;
  }
  return null;
}

export function hitTestWith(doc: DesignDoc, x: number, y: number, layerBox: (l: Layer) => Box | null): Layer | null {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!l.visible) continue;
    const b = layerBox(l);
    if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return l;
  }
  return null;
}
