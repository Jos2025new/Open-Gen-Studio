import { describe, expect, it, vi } from 'vitest';

// Bench: 30 designs of 5 raster layers 2000x2000 drawn as Library thumbnails. Canvases are plain objects (no pixels).
// Measured: full-size buffers left in the global map, pixels decoded per thumbnail, decodes running at once.
const stats = vi.hoisted(() => ({ decoded: 0, bitmaps: 0, live: 0, peak: 0, drawn: 0, surfaces: [] as Array<[string, number]>, probe: (_id: string): { canvas: { width: number } } | undefined => undefined }));
vi.mock('../src/lib/idb', () => ({ blobDb: { get: async () => new Blob(['x']) }, stateDb: {}, cacheDb: {} }));
vi.mock('../src/lib/media', () => ({
  createCanvas: (w: number, h: number) => ({ width: w, height: h, getContext: () => ({ fillRect() {}, save() {}, restore() {}, scale() {}, beginPath() {}, stroke() {}, moveTo() {}, lineTo() {}, drawImage() {} }) }),
  blobToCanvas: async () => ({ width: 2000, height: 2000 }),
}));
vi.mock('../src/engine/design/rasterSurface', async (orig) => ({ ...(await orig<object>()), cropToContent: (c: unknown) => c }));
vi.mock('../src/engine/design/render', () => ({
  drawDoc: (_c: unknown, doc: { layers: Array<{ id: string; type: string }> }) => { stats.drawn++; for (const l of doc.layers) if (l.type === 'raster') stats.surfaces.push([l.id, stats.probe(l.id)?.canvas.width ?? 0]); },
}));
vi.stubGlobal('createImageBitmap', async (_b: Blob, o: { resizeWidth: number; resizeHeight: number }) => {
  stats.bitmaps++; stats.live++; stats.peak = Math.max(stats.peak, stats.live); stats.decoded += o.resizeWidth * o.resizeHeight;
  await new Promise((r) => setTimeout(r, 4));
  return { width: o.resizeWidth, height: o.resizeHeight, close: () => { stats.live--; } };
});

import { renderDocThumb } from '../src/engine/design/docThumb';
import { ensureBuffers, getRasterSurface, snapshotBuffers } from '../src/engine/design/raster';
import { surfaceFor } from '../src/engine/design/thumbSurface';
import type { DesignDoc } from '../src/engine/types';

stats.probe = (id) => surfaceFor(id, getRasterSurface);
const mkDoc = (n: number): DesignDoc => ({
  id: `doc${n}`, name: `d${n}`, width: 2000, height: 2000, background: '#fff', activeLayerId: null, createdAt: 1, updatedAt: 1, paintMode: 'design',
  layers: Array.from({ length: 5 }, (_, i) => ({ id: `L${n}_${i}`, name: `l${i}`, type: 'raster', pxWidth: 2000, pxHeight: 2000, width: 2000, height: 2000, x: 0, y: 0, visible: true, opacity: 1 })),
} as unknown as DesignDoc);

describe('Library design thumbnails (30 designs x 5 layers 2000x2000)', () => {
  it('draws them without touching the global buffers, decoding at thumbnail size', async () => {
    const docs = Array.from({ length: 30 }, (_, i) => mkDoc(i));
    const ids = docs.flatMap((d) => d.layers.map((l) => l.id));
    const t0 = performance.now();
    await Promise.all(docs.map((d) => renderDocThumb(d)));
    const first = performance.now() - t0;
    const retained = snapshotBuffers(ids).size;
    await Promise.all(docs.map((d) => renderDocThumb(d))); // the same objects: answered from the cache
    const perThumb = stats.decoded / 30, full = 5 * 2000 * 2000;
    ((await import('node:fs')) as unknown as { appendFileSync(p: string, d: string): void }).appendFileSync(process.env.BENCH_OUT ?? '/dev/null',
      `BENCH first=${first.toFixed(0)}ms retainedBuffers=${retained} decodedPixelsPerThumb=${perThumb} (full size would be ${full}) bitmaps=${stats.bitmaps} peakConcurrentDecodes=${stats.peak} drawn=${stats.drawn}\n`);
    expect(retained).toBe(0);
    expect(perThumb).toBeLessThanOrEqual(5 * 192 * 192);
    expect(stats.drawn).toBe(30);
    expect(stats.peak).toBeLessThanOrEqual(2); // one layer at a time per picture, two pictures
  });

  it('a layer whose buffer is in memory is drawn from it, and the map is left as it was', async () => {
    const d = mkDoc(99), ids = d.layers.map((l) => l.id);
    await ensureBuffers(d.layers);
    const before = snapshotBuffers(ids);
    stats.surfaces.length = 0; const bitmaps = stats.bitmaps;
    await renderDocThumb(d);
    const after = snapshotBuffers(ids);
    expect(stats.bitmaps).toBe(bitmaps); // nothing decoded: the buffers were used
    expect(stats.surfaces.every(([, w]) => w === 2000)).toBe(true);
    expect(after.size).toBe(5);
    for (const [id, c] of before) expect(after.get(id)).toBe(c);
  });
});
