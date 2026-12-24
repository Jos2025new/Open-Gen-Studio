import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createDoc } from '../src/engine/design/doc';
import { exportFileNames, exportPlan, validateExport } from '../src/engine/design/exportJob';
import { DEFAULT_EXPORT } from '../src/engine/design/exportSettings';

vi.mock('../src/engine/design/highPrecisionExport', () => ({
  exportDocHighPrecision: vi.fn(async (_doc, opts) => ({ bytes: new Uint8Array([0x76, 0x2f]), mime: 'image/x-exr', format: opts.format })),
}));
vi.mock('../src/engine/color/pdfx4', () => ({
  exportDocToPdfX4: vi.fn(async () => ({ pdf: new Uint8Array([0x25, 0x50]), preflight: { ok: true }, preflightJson: '{}', filename: 'ignored.pdf' })),
}));

const doc = createDoc('Page', 20, 10);
const deps = { rasterHref: async () => null, layout: () => ({ lines: [], width: 0, lineHeightPx: 0 }), ascent: () => 0 };

describe('professional exports in the normal job', () => {
  it('delivers codec bytes and a correct filename at native canvas size', async () => {
    const settings = { ...DEFAULT_EXPORT, format: 'exr-float' as const, renderMode: 'master' as const };
    expect(exportFileNames(settings, 'My page')).toEqual(['My-page.exr']);
    const [file] = await exportPlan(doc, settings, {}, deps, undefined, undefined, 'My page');
    expect(file.name).toBe('My-page.exr');
    expect(Array.from(new Uint8Array(await file.bytes.arrayBuffer()))).toEqual([0x76, 0x2f]);
  });
  it('allows area and scaling for high-precision raster formats while keeping PDF/X-4 native-canvas-only and rejecting multi-row pro outputs', () => {
    const png16Base = { ...DEFAULT_EXPORT, format: 'png16' as const };
    expect(() => validateExport(doc, { ...png16Base, size: 2 }, {})).not.toThrow();
    expect(() => validateExport(doc, { ...png16Base, outputs: [{ format: 'png16' as const, scale: 1, suffix: '' }] }, {})).toThrow(/Professional/i);
    const pdfxBase = { ...DEFAULT_EXPORT, format: 'pdfx4' as const };
    for (const settings of [{ ...pdfxBase, area: 'layer' as const }, { ...pdfxBase, size: 2 }]) {
      expect(() => validateExport(doc, settings, {})).toThrow(/canvas.*native.*single/i);
    }
    expect(() => validateExport(doc, { ...pdfxBase, outputs: [{ format: 'pdfx4' as const, scale: 1, suffix: '' }] }, {})).toThrow(/single file/i);
    expect(() => validateExport(doc, { ...DEFAULT_EXPORT, format: 'tiff16' as const, tiffCompression: 'jpeg' }, {})).toThrow(/16-bit RGB TIFF/i);
    expect(() => validateExport(doc, { ...DEFAULT_EXPORT, format: 'tiff16' as const, size: 500 }, {})).toThrow(/512 MiB|8192/);
  });
  it('returns PDF/X bytes using the normal download job', async () => {
    const settings = { ...DEFAULT_EXPORT, format: 'pdfx4' as const };
    const [file] = await exportPlan(doc, settings, {}, deps);
    expect(file.name).toBe('Page.pdf');
    expect(Array.from(new Uint8Array(await file.bytes.arrayBuffer()))).toEqual([0x25, 0x50]);
  });
});
