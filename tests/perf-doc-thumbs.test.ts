import { describe, expect, it, vi } from 'vitest';

// Bench: 30 designs of 5 raster layers 2000x2000 drawn as Library thumbnails. Canvases are plain objects (no pixels), decoding
// costs DECODE_MS; what is measured is how many full-size buffers stay in memory, how many decodes, how many run at once.
const stats = vi.hoisted(() => ({ decodes: 0, live: 0, peakLive: 0, drawn: 0 }));
vi.mock('../src/lib/idb', () => ({ blobDb: { get: async () => new Blob(['x']) }, stateDb: {}, cacheDb: {} }));
vi.mock('../src/lib/media', () => ({
  createCanvas: (w: number, h: number) => ({ width: w, height: h, getContext: () => ({ fillRect() {}, save() {}, restore() {}, scale() {}, beginPath() {}, stroke() {}, moveTo() {}, lineTo() {} }) }),
  blobToCanvas: async () => { stats.decodes++; stats.live++; stats.peakLive = Math.max(stats.peakLive, stats.live); await new Promise((r) => setTimeout(r, 4)); stats.live--; return { width: 2000, height: 2000 }; },
}));
vi.mock('../src/engine/design/rasterSurface', async (orig) => ({ ...(await orig<object>()), cropToContent: (c: unknown) => c }));
vi.mock('../src/engine/design/render', () => ({ drawDoc: () => { stats.drawn++; } }));

import { renderDocThumb } from '../src/engine/design/docThumb';
import { ensureBuffers, snapshotBuffers } from '../src/engine/design/raster';
import type { DesignDoc } from '../src/engine/types';

const mkDoc = (n: number): DesignDoc => ({
  id: `doc${n}`, name: `d${n}`, width: 2000, height: 2000, background: '#fff', activeLayerId: null, createdAt: 1, updatedAt: 1, paintMode: 'design',
  layers: Array.from({ length: 5 }, (_, i) => ({ id: `L${n}_${i}`, name: `l${i}`, type: 'raster', pxWidth: 2000, pxHeight: 2000, x: 0, y: 0, visible: true, opacity: 1 })),
} as unknown as DesignDoc);

describe('Library design thumbnails (30 designs x 5 layers 2000x2000)', () => {
  it('draws them all without keeping decoded rasters, then answers an unchanged document from the cache', async () => {
    const docs = Array.from({ length: 30 }, (_, i) => mkDoc(i));
    const ids = docs.flatMap((d) => d.layers.map((l) => l.id));
    const t0 = performance.now();
    await Promise.all(docs.map((d) => renderDocThumb(d)));
    const first = performance.now() - t0;
    const retained = snapshotBuffers(ids).size;
    const t1 = performance.now();
    await Promise.all(docs.map((d) => renderDocThumb({ ...d, layers: [...d.layers] })));
    const again = performance.now() - t1;
    ((await import('node:fs')) as unknown as { appendFileSync(p: string, d: string): void }).appendFileSync(process.env.BENCH_OUT ?? '/dev/null', `BENCH first=${first.toFixed(0)}ms retainedBuffers=${retained} (${retained * 16}MB) decodes=${stats.decodes} drawn=${stats.drawn} peakConcurrentDecodes=${stats.peakLive} secondPass=${again.toFixed(0)}ms drawnTotal=${stats.drawn}` + '\n');
    expect(retained).toBe(0);
    expect(stats.drawn).toBe(30);
    expect(stats.peakLive).toBeLessThanOrEqual(10); // 2 pictures x 5 layers
  });

  it('never frees buffers an open document already uses', async () => {
    const d = mkDoc(99), ids = d.layers.map((l) => l.id);
    await ensureBuffers(d.layers);
    await renderDocThumb(d);
    expect(snapshotBuffers(ids).size).toBe(5);
  });
});
