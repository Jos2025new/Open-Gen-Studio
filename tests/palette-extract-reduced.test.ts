import { describe, expect, it, vi } from 'vitest';

// extractFromAsset runs for real on a mocked asset canvas: it must read at most 256 px a side and give the colours of the whole picture.
type Cv = { width: number; height: number; data: Uint8ClampedArray };
const g = vi.hoisted(() => ({ reads: [] as number[], src: undefined as unknown }));
vi.mock('../src/store/store', async (orig) => ({ ...(await orig<object>()), toast: () => undefined }));
vi.mock('../src/engine/assetRevisions', () => ({ saveAssetEdit: async () => null }));
vi.mock('../src/engine/design/actions', () => ({ assetCanvas: async () => g.src }));
vi.mock('../src/lib/media', () => ({
  createCanvas: (w: number, h: number): Cv => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
  ctx2d: (c: Cv) => ({
    imageSmoothingEnabled: true,
    // box average, like a smoothed downscale
    drawImage(s: Cv, _x: number, _y: number, w: number, h: number) {
      const kx = s.width / w, ky = s.height / h;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let ch = 0; ch < 4; ch++) {
        let sum = 0, n = 0;
        for (let j = 0; j < ky; j++) for (let i = 0; i < kx; i++) { sum += s.data[(((y * ky + j) | 0) * s.width + ((x * kx + i) | 0)) * 4 + ch]; n++; }
        c.data[(y * w + x) * 4 + ch] = Math.round(sum / n);
      }
    },
    getImageData(_x: number, _y: number, w: number, h: number) { g.reads.push(w * h); return { data: c.data }; },
  }),
}));

import { extractPalette } from '../src/engine/design/palettes';
import { extractFromAsset, reducedSize } from '../src/engine/design/palettesAsset';

function picture(w: number, h: number): Cv {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = y < h * 0.9 ? (x < w / 2 ? (y < h * 0.45 ? [220, 30, 30] : [30, 60, 200]) : (y < h * 0.45 ? [240, 200, 20] : [20, 160, 70])) : [Math.round((x / w) * 255), 128, 128];
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { width: w, height: h, data };
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const close = (a: string, list: string[]) => Math.min(...list.map((s) => Math.max(...rgb(a).map((v, i) => Math.abs(v - rgb(s)[i]))))) <= 24;

describe('palette from a Library image', () => {
  it('reducedSize keeps the ratio and never enlarges', () => {
    expect(reducedSize(4000, 2000)).toEqual({ w: 256, h: 128 });
    expect(reducedSize(100, 50)).toEqual({ w: 100, h: 50 });
  });
  it('extractFromAsset reads at most 256 px a side and finds the colours of the full picture', async () => {
    const big = picture(2048, 2048);
    g.src = big; g.reads = [];
    const got = await extractFromAsset('a1', 4);
    expect(g.reads).toEqual([256 * 256]); // 65 536 pixels read, not 4 194 304
    const full = extractPalette(big.data, 4);
    expect(got.length).toBe(full.length);
    for (const c of full) expect(close(c, got)).toBe(true);
  });
  it('a small image is read as it is', async () => {
    g.src = picture(64, 32); g.reads = [];
    await extractFromAsset('a2', 4);
    expect(g.reads).toEqual([64 * 32]);
  });
});
