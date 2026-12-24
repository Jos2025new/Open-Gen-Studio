import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/engine/design/doc';
import { exportFileNames, exportGeometry, validateExport } from '../src/engine/design/exportJob';
import { DEFAULT_EXPORT, row, type ExportSettings } from '../src/engine/design/exportSettings';

const doc = () => createDoc('Adv', 400, 300, '#ffffff');
const base = (over: Partial<ExportSettings> = {}): ExportSettings => ({ ...DEFAULT_EXPORT, ...over });
const T = {};

describe('export adversarial: file names', () => {
  it('strips path traversal and separators from the base name', () => {
    for (const n of ['../../etc/passwd', 'a/b\\c', 'con:*?"<>|', '   ', '...', '\u0000x']) {
      const [name] = exportFileNames(base(), n);
      expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
      expect(name.startsWith('.')).toBe(false);
      expect(name).toMatch(/\.png$/);
    }
  });

  it('falls back to "design" for empty/symbol-only names', () => {
    expect(exportFileNames(base(), '!!!')[0]).toBe('design.png');
    expect(exportFileNames(base(), '')[0]).toBe('design.png');
  });

  it('caps very long names and prefixes', () => {
    const [name] = exportFileNames(base({ prefix: 'p'.repeat(500) }), 'n'.repeat(5000));
    expect(name.length).toBeLessThanOrEqual(40 + 120 + 5);
  });

  it('sanitises hostile suffixes and keeps names unique case-insensitively', () => {
    const names = exportFileNames(
      base({ outputs: [row(1, 'png', '../x'), row(1, 'png', '..\\x'), row(1, 'png', '..-X')] }),
      'Doc',
    );
    for (const n of names) expect(n).not.toMatch(/[\\/]/);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
  });

  it('handles unicode and emoji names without throwing', () => {
    expect(() => exportFileNames(base(), '日本語 🎨 café')).not.toThrow();
    expect(exportFileNames(base(), '日本語 🎨 café')[0]).toContain('日本語');
  });
});

describe('export adversarial: geometry and validation', () => {
  it.each([0, -1, NaN, Infinity, -Infinity])('rejects numeric scale %s', (size) => {
    expect(() => exportGeometry(doc(), base({ size }), T)).toThrow();
  });

  it.each([0, -5, NaN, 1.5, Infinity, undefined, Number.MAX_SAFE_INTEGER + 2])(
    'rejects width pixels %s',
    (pixels) => {
      expect(() => exportGeometry(doc(), base({ size: 'width', pixels: pixels as number }), T)).toThrow();
    },
  );

  it('never yields a zero-sized output for tiny scales', () => {
    const g = exportGeometry(doc(), base({ size: 0.00001 }), T);
    expect(g.width).toBeGreaterThanOrEqual(1);
    expect(g.height).toBeGreaterThanOrEqual(1);
  });

  it('rejects absurdly large raster exports instead of allocating them', () => {
    expect(() => validateExport(doc(), base({ size: 1e6 }), T)).toThrow();
    expect(() => validateExport(doc(), base({ size: 'long-side', pixels: 10_000_000 }), T)).toThrow();
  });

  it.each([0, -1, NaN, Infinity])('rejects maxKb=%s on jpg/webp', (maxKb) => {
    expect(() => validateExport(doc(), base({ format: 'jpg', maxKb }), T)).toThrow(/size limit/);
    expect(() => validateExport(doc(), base({ format: 'webp', maxKb }), T)).toThrow(/size limit/);
  });

  it('does not apply maxKb validation to png', () => {
    expect(() => validateExport(doc(), base({ format: 'png', maxKb: -1 }), T)).not.toThrow();
  });

  it('rejects maxKb when jpg is hidden inside outputs', () => {
    expect(() => validateExport(doc(), base({ maxKb: 0, outputs: [row(1, 'png'), row(1, 'jpg')] }), T)).toThrow();
  });

  it('PDF/X-4 refuses non-native scale and non-canvas area, multi-outputs refuse pro formats, and high-precision raster enforces 512 MiB / JPEG rules', () => {
    expect(() => validateExport(doc(), base({ format: 'pdfx4', size: 2 }), T)).toThrow(/Professional/);
    expect(() => validateExport(doc(), base({ format: 'pdfx4', area: 'content' }), T)).toThrow(/Professional/);
    expect(() => validateExport(doc(), base({ format: 'png', outputs: [row(1, 'tiff16')] }), T)).toThrow(/Professional/);
    expect(() => validateExport(doc(), base({ format: 'tiff16', size: 2 }), T)).not.toThrow();
    expect(() => validateExport(doc(), base({ format: 'tiff16', tiffCompression: 'jpeg' }), T)).toThrow(/CMYK TIFF/);
    expect(() => validateExport(doc(), base({ format: 'tiff16', size: 30 }), T)).toThrow(/8192|512 MiB/);
  });

  it('rejects an oversized PDF page at screen size', () => {
    expect(() => validateExport(doc(), base({ format: 'pdf', pdf: 'screen', size: 100 }), T)).toThrow();
  });

  it('Instagram fit keeps a 4:5 frame and finite offsets for extreme aspect docs', () => {
    for (const [w, h] of [[1, 5000], [5000, 1], [400, 300]] as const) {
      const d = createDoc('x', w, h, null);
      for (const fitMode of ['contain', 'cover'] as const) {
        const g = exportGeometry(d, base({ preset: 'instagram', fitInstagram: true, fitMode, size: 1 }), T);
        expect(g.height).toBe(Math.round(g.width * 5 / 4));
        expect(Number.isFinite(g.offsetX) && Number.isFinite(g.offsetY) && Number.isFinite(g.scale)).toBe(true);
      }
    }
  });
});
