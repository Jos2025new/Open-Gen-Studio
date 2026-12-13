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
  it('renderDocThumb resolves pixelMask surfaces for a document that is not open', async () => {
    const seen: string[] = [];
    const doc = { id: 'dm', width: 100, height: 100, layers: [vec], updatedAt: 1 } as unknown as DesignDoc;
    const probe: { f?: (id: string) => unknown } = {};
    vi.doMock('../src/engine/design/render', () => ({ drawDoc: () => seen.push(probe.f?.('M1') ? 'mask' : 'none') }));
    vi.resetModules();
    const { renderDocThumb: fresh } = await import('../src/engine/design/docThumb');
    const { surfaceFor: fresher } = await import('../src/engine/design/thumbSurface');
    probe.f = fresher;
    await fresh(doc);
    expect(seen).toEqual(['mask']);
  });
});
