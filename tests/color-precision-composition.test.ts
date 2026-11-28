import { describe, expect, it } from 'vitest';
import { decodeExr } from '../src/engine/color/exrCodec';
import { setHighPrecisionBuffer, deleteHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { TiledBuffer } from '../src/engine/color/tiledBuffer';
import { exportDocHighPrecision } from '../src/engine/design/highPrecisionExport';
import type { DesignDoc, RasterLayer } from '../src/engine/types';

describe('high precision document export', () => {
  it('exports the page and composites an offset translucent HDR layer', async () => {
    const layer: RasterLayer = { id: 'hdr-test', name: 'HDR', type: 'raster', visible: true, locked: false, opacity: 0.5, blend: 'normal', x: 10, y: 12, width: 2, height: 1, pxWidth: 2, pxHeight: 1, rev: 0 };
    const doc: DesignDoc = { id: 'doc', name: 'test', width: 180, height: 80, background: null, layers: [layer], activeLayerId: layer.id, createdAt: 0, updatedAt: 0 };
    const buffer = new TiledBuffer(2, 1, '32-bit-float');
    buffer.setPixel(0, 0, 2.5, 0.5, 0.25, 1);
    buffer.setPixel(1, 0, 0, 1, 0, 1);
    setHighPrecisionBuffer(layer.id, buffer);
    try {
      const result = await exportDocHighPrecision(doc, { format: 'exr-float' });
      const decoded = decodeExr(result.bytes);
      expect([decoded.width, decoded.height]).toEqual([180, 80]);
      const at = (x: number, y: number) => Array.from(decoded.rgba.slice((y * 180 + x) * 4, (y * 180 + x + 1) * 4));
      expect(at(0, 0)).toEqual([0, 0, 0, 0]);
      expect(at(10, 12)).toEqual([2.5, 0.5, 0.25, 0.5]);
      expect(at(11, 12)).toEqual([0, 1, 0, 0.5]);
    } finally { deleteHighPrecisionBuffer(layer.id); }
  });
});

it('reports the backend of the last rendered document instead of a capability probe', async () => {
  const { recordPrecisionRender } = await import('../src/engine/design/precisionCompositionStage');
  await import('../src/engine/commands/index');
  const { run } = await import('../src/engine/commands/run');
  recordPrecisionRender('rendered-doc', 'cpu-float', 'GPU unavailable');
  const result = await run({ cmd: 'designer.compositor.info', args: { doc: 'rendered-doc' } }, { caller: 'agent' });
  expect(result.ok).toBe(true);
  expect(result.results[0]).toMatchObject({ backend: 'cpu-float', document_id: 'rendered-doc', fallback_reason: 'GPU unavailable' });
});
