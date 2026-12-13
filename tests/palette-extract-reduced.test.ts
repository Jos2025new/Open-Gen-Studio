import { describe, expect, it } from 'vitest';
import { extractPalette } from '../src/engine/design/palettes';
import { reducedSize } from '../src/engine/design/palettesAsset';

// A big picture with four colour regions (plus a soft gradient strip) and its box-averaged reduction.
function picture(w: number, h: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = y < h * 0.9 ? (x < w / 2 ? (y < h * 0.45 ? [220, 30, 30] : [30, 60, 200]) : (y < h * 0.45 ? [240, 200, 20] : [20, 160, 70])) : [Math.round((x / w) * 255), 128, 128];
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  return d;
}
function box(d: Uint8ClampedArray, w: number, h: number, k: number): Uint8ClampedArray {
  const w2 = Math.floor(w / k), h2 = Math.floor(h / k), o = new Uint8ClampedArray(w2 * h2 * 4);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) for (let ch = 0; ch < 4; ch++) {
    let s = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += d[((y * k + j) * w + x * k + i) * 4 + ch];
    o[(y * w2 + x) * 4 + ch] = Math.round(s / (k * k));
  }
  return o;
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

describe('palette from a big image', () => {
  it('reducedSize keeps the ratio and never enlarges', () => {
    expect(reducedSize(4000, 2000)).toEqual({ w: 256, h: 128 });
    expect(reducedSize(100, 50)).toEqual({ w: 100, h: 50 });
  });
  it('the colours of the full picture match those of its 256 px reduction', () => {
    const big = extractPalette(picture(2048, 2048), 4);
    const small = extractPalette(box(picture(2048, 2048), 2048, 2048, 8), 4);
    expect(big.length).toBe(small.length);
    for (const c of big) {
      const best = Math.min(...small.map((s) => Math.max(...rgb(c).map((v, i) => Math.abs(v - rgb(s)[i])))));
      expect(best).toBeLessThanOrEqual(24);
    }
  });
  it('reads about 250 times fewer bytes', () => {
    const r = reducedSize(4000, 4000);
    expect((4000 * 4000) / (r.w * r.h)).toBeGreaterThan(200);
  });
});
