import { describe, expect, it, vi } from 'vitest';

// A thumbnail of a document that is not open: the masked vector layer's mask pixels come from the thumbnail's own surfaces.
vi.mock('../src/lib/idb', () => ({ blobDb: { get: async () => new Blob(['x']) }, stateDb: {}, cacheDb: {} }));
vi.mock('../src/lib/media', () => {
  const c = (w: number, h: number) => ({ width: w, height: h, getContext: () => ({ fillRect() {}, save() {}, restore() {}, scale() {}, drawImage() {}, setTransform() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }) });
  return { createCanvas: c, ctx2d: (x: { getContext: () => unknown }) => x.getContext() };
});
vi.stubGlobal('createImageBitmap', async (_b: Blob, o: { resizeWidth: number; resizeHeight: number }) => ({ width: o.resizeWidth, height: o.resizeHeight, close() {} }));

import { drawMaskedVector } from '../src/engine/design/vectorMask';
import { withSurfaces } from '../src/engine/design/thumbSurface';
import type { DesignDoc, VectorLayer } from '../src/engine/types';

const mask = { id: 'M1', type: 'raster', pxWidth: 100, pxHeight: 100, width: 100, height: 100, x: 0, y: 0, visible: true, opacity: 1 };
const vec = { id: 'V1', type: 'vector', visible: true, opacity: 1, blend: 'normal', shapes: [], pixelMask: mask } as unknown as VectorLayer;

describe('masked vector layer in a thumbnail', () => {
  it('drawMaskedVector reads the mask through the surface override, not only the global buffers', () => {
    const paint = vi.fn();
    const draws: unknown[] = [];
    const ctx = { save() {}, restore() {}, transform() {}, drawImage: (...a: unknown[]) => draws.push(a), setTransform() {}, globalCompositeOperation: '' } as never;
    const small = { width: 50, height: 50, getContext: () => ({ setTransform() {}, drawImage() {}, globalCompositeOperation: '' }) };
    const surface = { canvas: small, x0: 0, y0: 0, fw: 50, fh: 50 } as never;
    drawMaskedVector(ctx, vec, paint); // nothing loaded, no override: nothing is drawn
    expect(paint).not.toHaveBeenCalled();
    withSurfaces((id) => (id === 'M1' ? surface : undefined), () => drawMaskedVector(ctx, vec, paint));
    expect(paint).toHaveBeenCalled();
  });
  it('a mask reduced to 200 px covers the layer\'s full mask frame (2000 px)', () => {
    const calls: Array<[string, unknown[]]> = [];
    let m = [1, 0, 0, 1, 0, 0];
    const ctx = { save() {}, restore() {}, transform: (...a: number[]) => { m = a; calls.push(['transform', a]); }, drawImage: (...a: unknown[]) => calls.push(['drawImage', a]) } as never;
    const out = { width: 200, height: 200, getContext: () => ({ setTransform() {}, drawImage() {}, globalCompositeOperation: '' }) };
    const big = { ...vec, id: 'V2', pixelMask: { ...mask, id: 'M2', pxWidth: 2000, pxHeight: 2000, width: 400, height: 400 } } as unknown as VectorLayer;
    const reduced = { canvas: out, x0: 0, y0: 0, fw: 200, fh: 200 } as never;
    withSurfaces((id) => (id === 'M2' ? reduced : undefined), () => drawMaskedVector(ctx, big, () => undefined));
    // 200 reduced px -> 2000 full px -> 400 layer units: 2 units per reduced pixel, so the drawn mask spans 400 units.
    expect(m[0] * 200).toBeCloseTo(400);
    expect(m[3] * 200).toBeCloseTo(400);
    expect(calls.map((c) => c[0])).toEqual(['transform', 'drawImage']);
  });
  it('renderDocThumb resolves pixelMask surfaces for a document that is not open', async () => {
    const seen: string[] = [];
    const doc = { id: 'dm', width: 100, height: 100, layers: [vec], updatedAt: 1 } as unknown as DesignDoc;
    const probe: { f?: (id: string) => unknown } = {};
    vi.doMock('../src/engine/design/render', () => ({ drawDoc: () => seen.push(probe.f?.('M1') ? 'mask' : 'none') }));
    vi.resetModules();
    const { renderDocThumb: fresh } = await import('../src/engine/design/docThumb');
    const { surfaceFor: fresher } = await import('../src/engine/design/thumbSurface');
    probe.f = (id) => fresher(id, () => undefined);
    await fresh(doc);
    expect(seen).toEqual(['mask']);
  });
});
