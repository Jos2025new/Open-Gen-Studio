// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Font, Glyph, Path, parse } from 'opentype.js';

const memBlobs = new Map<string, Blob>();
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: {
    get: async (k: string) => memBlobs.get(k),
    set: async (k: string, v: Blob) => { memBlobs.set(k, v); },
    del: async (k: string) => { memBlobs.delete(k); },
    delMany: async (ks: string[]) => { for (const k of ks) memBlobs.delete(k); },
    hasLocal: async (k: string) => memBlobs.has(k),
  },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { createDoc } from '../src/engine/design/doc';
import * as actions from '../src/engine/design/actions';
import { useStore } from '../src/store/store';
import { run } from '../src/engine/commands';
import type { DesignDoc, VectorLayer } from '../src/engine/types';

import {
  compileParametricFont,
  importFontBuffer,
} from '../src/engine/design/fonts/fontExport';
import {
  createDefaultFontProject,
  DEFAULT_FONT_PARAMS,
  type FontPoint,
  type GlyphDef,
} from '../src/engine/design/fonts/glyphModel';
import { buildGlyphOutline } from '../src/engine/design/fonts/parametricOutline';
import { traceImageDataToGlyphs } from '../src/engine/design/fonts/imageToGlyphs';

import { encodeQr } from '../src/engine/design/codes/qrEncoder';
import { encodeBarcode } from '../src/engine/design/codes/barcodeEncoder';
import {
  DEFAULT_BARCODE_PARAMS,
  DEFAULT_QR_PARAMS,
  renderBarcodeSvg,
  renderQrSvg,
} from '../src/engine/design/codes/codeRender';
import { importSvg } from '../src/engine/design/svgImport';
import type { Rasterizer } from '../src/engine/design/svgImport/rasterize';

function signedArea(pts: FontPoint[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function bboxOf(contours: FontPoint[][]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of contours) {
    for (const p of c) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

function fakeRasterizer(calls: Array<{ reasons: string[]; text: boolean }> = []): Rasterizer {
  return async (item, page) => {
    calls.push({ reasons: item.reasons, text: item.text });
    const w = Math.max(1, Math.ceil(Math.min(item.hint.w || 40, page.width)));
    const h = Math.max(1, Math.ceil(item.hint.h || 20));
    return {
      box: { x: Math.max(0, item.hint.x), y: Math.max(0, item.hint.y), w, h },
      canvas: { width: w, height: h } as HTMLCanvasElement,
      engine: 'browser',
    };
  };
}

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

describe('1. Hard-data Round-Trip (export -> external edit -> re-import)', () => {
  it('OTF round-trip: preserves family, style, edited glyph metrics/contours, and parametric remix on solid & holed glyphs', () => {
    const project = createDefaultFontProject('Adversarial Sans');
    project.styleName = 'Medium Slant';
    project.ascender = 850;
    project.descender = -150;
    project.params = {
      ...DEFAULT_FONT_PARAMS,
      weight: 96,
      width: 1.2,
      slant: 8,
      serifSize: 0.5,
    };

    const otfBytes = compileParametricFont(project);
    const parsed = parse(otfBytes.slice().buffer);
    const parsedNames = parsed.names as unknown as {
      fontFamily?: { en?: string };
      windows?: { fontFamily?: { en?: string }; fontSubfamily?: { en?: string } };
    };
    expect(parsedNames.fontFamily).toBeUndefined();
    expect(parsedNames.windows?.fontFamily?.en).toBe('Adversarial Sans');
    expect(parsedNames.windows?.fontSubfamily?.en).toBe('Medium Slant');

    const editedGlyphs: Glyph[] = [];
    for (let i = 0; i < parsed.glyphs.length; i++) {
      const g = parsed.glyphs.get(i);
      if (g.unicode === 'X'.charCodeAt(0)) {
        const customPath = new Path();
        customPath.moveTo(50, 0);
        customPath.lineTo(50, 700);
        customPath.lineTo(750, 700);
        customPath.lineTo(750, 0);
        customPath.close();
        editedGlyphs.push(new Glyph({
          name: g.name || 'X',
          unicode: g.unicode,
          advanceWidth: 910,
          path: customPath,
        }));
      } else {
        editedGlyphs.push(g);
      }
    }

    const editedFont = new Font({
      familyName: 'Externally Edited Serif',
      styleName: 'Custom Bold',
      unitsPerEm: 2048, // test UPM rescaling on re-import
      ascender: 1700,
      descender: -348,
      glyphs: editedGlyphs.map((g) => {
        if (g.unicode === 'X'.charCodeAt(0)) return g;
        const p = new Path();
        for (const cmd of g.path.commands) {
          const s = 2.048;
          if (cmd.type === 'M') p.moveTo(Math.round(cmd.x! * s), Math.round(cmd.y! * s));
          else if (cmd.type === 'L') p.lineTo(Math.round(cmd.x! * s), Math.round(cmd.y! * s));
          else if (cmd.type === 'C') p.curveTo(Math.round(cmd.x1! * s), Math.round(cmd.y1! * s), Math.round(cmd.x2! * s), Math.round(cmd.y2! * s), Math.round(cmd.x! * s), Math.round(cmd.y! * s));
          else if (cmd.type === 'Q') p.quadraticCurveTo(Math.round(cmd.x1! * s), Math.round(cmd.y1! * s), Math.round(cmd.x! * s), Math.round(cmd.y! * s));
          else if (cmd.type === 'Z') p.close();
        }
        return new Glyph({
          name: g.name,
          unicode: g.unicode,
          advanceWidth: Math.round((g.advanceWidth || 500) * 2.048),
          path: p,
        });
      }),
    });

    const editedBuf = editedFont.toArrayBuffer();
    const reimported = importFontBuffer(editedBuf, 'Fallback');

    expect(reimported.familyName).toBe('Externally Edited Serif');
    expect(reimported.styleName).toBe('Custom Bold');
    expect(reimported.unitsPerEm).toBe(1000);
    expect(reimported.ascender).toBe(Math.round(1700 * (1000 / 2048)));

    const reX = reimported.glyphs['X'];
    expect(reX.contours?.length).toBe(1);
    expect(reX.advanceWidth).toBe(Math.round(910 * (1000 / 2048)));
    const boxX = bboxOf(reX.contours!);
    expect(boxX.minX).toBeCloseTo(50 * (1000 / 2048), 0);
    expect(boxX.maxX).toBeCloseTo(750 * (1000 / 2048), 0);

    const reO = reimported.glyphs['O'];
    expect(reO.contours?.length).toBe(2);
    const areasO = reO.contours!.map(signedArea);
    expect(areasO[0] * areasO[1]).toBeLessThan(0);

    const baseO = buildGlyphOutline(reO, DEFAULT_FONT_PARAMS);
    const bolderO = buildGlyphOutline(reO, { ...DEFAULT_FONT_PARAMS, weight: 96, width: 1.25 });
    const thinnerO = buildGlyphOutline(reO, { ...DEFAULT_FONT_PARAMS, weight: 28 });

    expect(bolderO.contours.length).toBeGreaterThanOrEqual(2);
    expect(thinnerO.contours.length).toBeGreaterThanOrEqual(2);
    expect(bboxOf(bolderO.contours).w).toBeGreaterThan(bboxOf(baseO.contours).w * 1.2);
    expect(bboxOf(thinnerO.contours).w).toBeLessThan(bboxOf(baseO.contours).w);

    expect(reO.isRound).toBe(true);
  });

  it('QR SVG round-trip through external SVG edit + importSvg: square stays editable vector, rounded/long-path edge case', async () => {
    const { svg: sqSvg } = renderQrSvg({
      ...DEFAULT_QR_PARAMS,
      data: 'https://ogs.test/roundtrip',
      moduleStyle: 'square',
      cornerStyle: 'square',
      size: 200,
      quietZone: 4,
      fgColor: '#111827',
      bgColor: '#ffffff',
      showBackground: true,
    });

    const editedSq = sqSvg
      .replace('fill="#111827"', 'fill="#cc2200"')
      .replace('<path ', '<g transform="translate(20, 10) scale(0.5)"><path ')
      .replace('fill-rule="evenodd" />', 'fill-rule="evenodd" /></g>');

    const resSq = await importSvg(editedSq, 'qr-roundtrip-sq', fakeRasterizer());
    expect('error' in resSq).toBe(false);
    if ('error' in resSq) return;

    expect(resSq.report.editable).toBe(2); // rect background + path modules
    expect(resSq.report.rasterized).toBe(0);
    const vecLayer = resSq.doc.layers[0] as VectorLayer;
    expect(vecLayer.type).toBe('vector');
    expect(vecLayer.shapes).toHaveLength(2);
    expect(vecLayer.shapes[0]).toMatchObject({ type: 'rect', fill: '#ffffff' });
    expect(vecLayer.shapes[1]).toMatchObject({ type: 'path', fill: '#cc2200', fillRule: 'evenodd' });
    expect(vecLayer.shapes[1].x).toBeGreaterThanOrEqual(20);
    expect(vecLayer.shapes[1].y).toBeGreaterThanOrEqual(10);
    expect(vecLayer.shapes[1].w).toBeLessThan(120);

    const { svg: rndSvg } = renderQrSvg({
      ...DEFAULT_QR_PARAMS,
      data: 'https://ogs.test/roundtrip',
      moduleStyle: 'rounded',
      cornerStyle: 'rounded',
      size: 200,
      quietZone: 4,
    });
    const editedRnd = rndSvg
      .replace('fill="#111827"', 'fill="#cc2200"')
      .replace('<path ', '<g transform="translate(20, 10) scale(0.5)"><path ')
      .replace('fill-rule="evenodd" />', 'fill-rule="evenodd" /></g>');
    const resRnd = await importSvg(editedRnd, 'qr-roundtrip-rnd', fakeRasterizer());
    expect('error' in resRnd).toBe(false);
    if ('error' in resRnd) return;
    // Chunked SVG paths stay below MAX_PATH_LENGTH so even rounded QRs re-import 100% editable (zero rasterized / zero 'long path')
    expect(resRnd.report.editable).toBeGreaterThanOrEqual(2);
    expect({
      rasterized: resRnd.report.rasterized,
      reasons: resRnd.report.reasons,
      warnings: resRnd.report.warnings,
    }).toEqual({
      rasterized: 0,
      reasons: {},
      warnings: [],
    });
  });

  it('QR SVG with embedded logoDataUrl: path stays editable vector, <image> logo is rasterized by importSvg', async () => {
    const { svg } = renderQrSvg({
      ...DEFAULT_QR_PARAMS,
      data: 'WITH-LOGO',
      ecc: 'H',
      logoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    });

    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'qr-logo', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;

    expect(res.report.editable).toBe(3); // bg rect + qr path + logo backdrop rect
    expect(res.report.rasterized).toBe(1); // <image> logo
    expect(calls[0].reasons).toContain('image');
  });

  it('Barcode SVG round-trip: bars are editable vectors with codeSpec; human-readable <text> stays editable TextLayer linked via textLayerId', async () => {
    const { svg: svgNoText } = renderBarcodeSvg({ ...DEFAULT_BARCODE_PARAMS, showText: false });
    const editedNoText = svgNoText.replace('fill="#111827"', 'fill="#0044aa"');
    const res1 = await importSvg(editedNoText, 'bc-notext', fakeRasterizer());
    expect('error' in res1).toBe(false);
    if ('error' in res1) return;
    expect(res1.report.editable).toBe(2);
    expect(res1.report.rasterized).toBe(0);
    const bcLayer1 = res1.doc.layers[0] as VectorLayer;
    expect(bcLayer1.shapes[1].fill).toBe('#0044aa');
    expect(bcLayer1.codeSpec?.kind).toBe('barcode');

    const { svg: svgWithText } = renderBarcodeSvg({ ...DEFAULT_BARCODE_PARAMS, showText: true });
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res2 = await importSvg(svgWithText, 'bc-withtext', fakeRasterizer(calls));
    expect('error' in res2).toBe(false);
    if ('error' in res2) return;
    expect(res2.report.editable).toBe(3); // bg rect + bars path + editable <text>
    expect(res2.report.rasterized).toBe(0);
    expect(calls).toHaveLength(0);
    const textLayer = res2.doc.layers.find((l) => l.type === 'text');
    expect(textLayer).toBeDefined();
    expect((res2.doc.layers[0] as VectorLayer).codeSpec?.textLayerId).toBe(textLayer!.id);
  });
});

describe('2. Adversarial QR & Barcode Cases', () => {
  it('SVG/XSS injection in QR data, fgColor, bgColor, and logoDataUrl', async () => {
    const xss = '"><script>alert(1)</script><svg onload="alert(2)';
    const { svg } = renderQrSvg({
      ...DEFAULT_QR_PARAMS,
      data: xss,
      fgColor: xss,
      bgColor: '"/><img src=x onerror=alert(3)>',
      logoDataUrl: 'javascript:alert(4)',
    });

    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<img');
    expect(svg).toContain('&quot;&gt;&lt;script&gt;');
    expect(svg).toContain('&quot;/&gt;&lt;img src=x onerror=alert(3)&gt;');

    expect(svg).not.toContain('href="javascript:alert(4)"');

    const imported = await importSvg(svg, 'xss-qr', fakeRasterizer());
    expect('error' in imported).toBe(false);
    if ('error' in imported) return;
    expect(imported.report.reasons['image']).toBeUndefined();
  });

  it('SVG/XSS injection in Barcode data, fgColor, bgColor', async () => {
    const payload = '<script>alert(1)</script>"&';
    const { svg } = renderBarcodeSvg({
      ...DEFAULT_BARCODE_PARAMS,
      symbology: 'code128',
      data: payload,
      fgColor: 'red" onclick="alert(1)',
      bgColor: '"><script>alert(2)</script>',
      showText: true,
    });

    expect(svg).not.toContain('<script>alert(1)</script>');
    expect(svg).not.toContain('<script>alert(2)</script>');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&amp;');

    const imported = await importSvg(svg, 'xss-bc', fakeRasterizer());
    expect('error' in imported).toBe(false);
  });

  it('QR empty, whitespace-only, Unicode/emojis/CJK, and exact version boundaries (v1, v7, v9->v10, v40)', () => {
    const qrEmpty = encodeQr('', 'L');
    expect(qrEmpty.version).toBe(1);
    expect(qrEmpty.byteLength).toBe(0);

    expect(() => renderQrSvg({ ...DEFAULT_QR_PARAMS, data: '' })).toThrow(/cannot be empty/i);

    const qrSpaces = encodeQr('   ', 'M');
    expect(qrSpaces.version).toBe(1);
    expect(qrSpaces.byteLength).toBe(3);

    const unicode = '你好世界🚀✨🎉'.repeat(40);
    const qrUni = encodeQr(unicode, 'M');
    expect(qrUni.byteLength).toBe(new TextEncoder().encode(unicode).length);
    expect(qrUni.version).toBeGreaterThan(10);

    expect(encodeQr('A'.repeat(17), 'L').version).toBe(1);
    expect(encodeQr('A'.repeat(18), 'L').version).toBe(2);

    const qrV7 = encodeQr('A'.repeat(122), 'M');
    expect(qrV7.version).toBe(7);
    expect(qrV7.size).toBe(45);
    for (let y = 0; y < 6; y++) {
      for (let x = qrV7.size - 11; x < qrV7.size - 8; x++) {
        expect(qrV7.isFunction[y][x]).toBe(true);
        expect(qrV7.isFunction[x][y]).toBe(true);
        expect(qrV7.modules[y][x]).toBe(qrV7.modules[x][y]);
      }
    }

    expect(encodeQr('A'.repeat(230), 'L').version).toBe(9);
    expect(encodeQr('A'.repeat(231), 'L').version).toBe(10);

    const qrV40L = encodeQr('A'.repeat(2953), 'L');
    expect(qrV40L.version).toBe(40);
    expect(qrV40L.size).toBe(177);
    expect(() => encodeQr('A'.repeat(2954), 'L')).toThrow(/exceeds maximum capacity/i);

    expect(encodeQr('A'.repeat(1273), 'H').version).toBe(40);
    expect(() => encodeQr('A'.repeat(1274), 'H')).toThrow(/exceeds maximum capacity/i);
  });

  it('Barcodes: malformed digits, boundary lengths, ASCII control chars in Code 128, invalid check digits', () => {
    expect(() => encodeBarcode('code128', '')).toThrow();
    expect(() => encodeBarcode('code128', 'ABC\n123')).toThrow(/printable ASCII/i);
    expect(() => encodeBarcode('code128', 'ABC\t123')).toThrow(/printable ASCII/i);
    expect(() => encodeBarcode('code128', 'ABC\x00123')).toThrow(/printable ASCII/i);
    expect(() => encodeBarcode('code128', 'ABC\x7f123')).toThrow(/printable ASCII/i);
    expect(() => encodeBarcode('code128', 'CAFÉ')).toThrow(/printable ASCII/i);
    expect(encodeBarcode('code128', ' ~').bars.length).toBeGreaterThan(0);
    const c128EvenDigits = encodeBarcode('code128', '12345678');
    const c128OddDigits = encodeBarcode('code128', '1234567');
    expect(c128EvenDigits.totalModules).toBeLessThan(c128OddDigits.totalModules); // Code C compression

    expect(() => encodeBarcode('ean13', '12345678901')).toThrow(/12 digits/i); // 11
    expect(() => encodeBarcode('ean13', '12345678901234')).toThrow(/12 digits/i); // 14
    expect(() => encodeBarcode('ean13', '59012341234A')).toThrow(/12 digits/i);
    expect(() => encodeBarcode('ean13', '5901234123450')).toThrow(/Invalid EAN-13 check digit/i);
    expect(encodeBarcode('ean13', '5901234123457').checkDigit).toBe('7');

    expect(() => encodeBarcode('upca', '0360002914')).toThrow(/11 digits/i); // 10
    expect(() => encodeBarcode('upca', '0360002914520')).toThrow(/11 digits/i); // 13
    expect(() => encodeBarcode('upca', '036000291459')).toThrow(/Invalid UPC-A check digit/i);
    expect(encodeBarcode('upca', '036000291452').checkDigit).toBe('2');

    expect(() => encodeBarcode('itf14', '000123456000')).toThrow(/13 digits/i); // 12
    expect(() => encodeBarcode('itf14', '000123456000100')).toThrow(/13 digits/i); // 15
    expect(() => encodeBarcode('itf14', '00012345600019')).toThrow(/Invalid ITF-14 check digit/i);
    expect(encodeBarcode('itf14', '00012345600012').checkDigit).toBe('2');

    expect(() => encodeBarcode('code39', '')).toThrow();
    expect(() => encodeBarcode('code39', 'AB*CD')).toThrow(/does not support "\*"/i);
    expect(() => encodeBarcode('code39', 'hello_world')).toThrow(/does not support "_"/i);
    expect(encodeBarcode('code39', 'abc-123').displayText).toBe('*ABC-123*');
  });
});

describe('3. Adversarial Parametric Font Cases', () => {
  it('extreme slider combinations produce finite, valid contours and compilable OTF', () => {
    const project = createDefaultFontProject('Extreme Test');
    const extremes = [
      { ...DEFAULT_FONT_PARAMS, weight: 24, width: 0.6, slant: -20, xHeight: 0.75, contrast: 0, roundness: 0, serifSize: 0, tracking: -60 },
      { ...DEFAULT_FONT_PARAMS, weight: 140, width: 1.5, slant: 20, xHeight: 1.25, contrast: 0.75, roundness: 1, serifSize: 1, tracking: 140 },
      { ...DEFAULT_FONT_PARAMS, weight: 140, width: 0.6, slant: -20, contrast: 0.75, serifSize: 1, tracking: -60, monospace: true },
    ];

    for (const params of extremes) {
      for (const ch of ['A', 'B', 'O', 'e', 'g', 'i', 'W', '@']) {
        const out = buildGlyphOutline(project.glyphs[ch], params);
        expect(out.advanceWidth).toBeGreaterThanOrEqual(140);
        for (const poly of out.contours) {
          expect(poly.length).toBeGreaterThanOrEqual(3);
          for (const p of poly) {
            expect(Number.isFinite(p.x)).toBe(true);
            expect(Number.isFinite(p.y)).toBe(true);
          }
        }
      }
      project.params = params;
      const otf = compileParametricFont(project);
      expect(otf.byteLength).toBeGreaterThan(2000);
      const parsed = parse(otf.slice().buffer);
      expect(parsed.glyphs.length).toBeGreaterThan(60);
    }
  });

  it('degenerate glyph strokes: 0 points, 1 point, duplicate identical points, huge/negative coords', () => {
    const makeGlyph = (strokes: GlyphDef['strokes']): GlyphDef => ({
      char: 'Z',
      unicode: 90,
      name: 'Z',
      advanceWidth: 500,
      strokes,
    });

    expect(buildGlyphOutline(makeGlyph([{ points: [] }]), DEFAULT_FONT_PARAMS).contours).toEqual([]);

    expect(buildGlyphOutline(makeGlyph([{ points: [{ x: 200, y: 300 }] }]), DEFAULT_FONT_PARAMS).contours).toEqual([]);

    const dupOut = buildGlyphOutline(
      makeGlyph([{ points: [{ x: 200, y: 300 }, { x: 200, y: 300 }] }]),
      DEFAULT_FONT_PARAMS,
    );
    for (const c of dupOut.contours) {
      for (const p of c) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
      }
    }

    const bigOut = buildGlyphOutline(
      makeGlyph([{ points: [{ x: -50000, y: -50000 }, { x: 50000, y: 50000 }] }]),
      DEFAULT_FONT_PARAMS,
    );
    expect(bigOut.contours.length).toBeGreaterThan(0);
    for (const c of bigOut.contours) {
      for (const p of c) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
      }
    }

    const hugeGlyph = makeGlyph([{ points: [{ x: -1e15, y: -1e15 }, { x: 1e15, y: 1e15 }] }]);
    const hugeOut = buildGlyphOutline(hugeGlyph, DEFAULT_FONT_PARAMS);
    for (const c of hugeOut.contours) {
      for (const p of c) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
      }
    }
  });

  it('traceImageDataToGlyphs: all-white, all-black, 1x1 px, 1px noise, invert=true, empty chars, emoji chars', () => {
    const white = makeSolidRgba(64, 64, 255, 255, 255);
    expect(traceImageDataToGlyphs(white, 64, 64)).toEqual({ glyphs: [], detectedCount: 0 });

    const whiteInv = traceImageDataToGlyphs(white, 64, 64, { invert: true, chars: 'X' });
    expect(whiteInv.detectedCount).toBe(1);
    expect(whiteInv.glyphs).toHaveLength(1);
    expect(whiteInv.glyphs[0].contours?.length).toBe(1);

    const black = makeSolidRgba(64, 64, 0, 0, 0);
    expect(traceImageDataToGlyphs(black, 64, 64, { chars: 'A' }).detectedCount).toBe(1);
    expect(traceImageDataToGlyphs(black, 64, 64, { invert: true, chars: 'A' })).toEqual({ glyphs: [], detectedCount: 0 });

    const oneByOne = makeSolidRgba(1, 1, 0, 0, 0);
    expect(traceImageDataToGlyphs(oneByOne, 1, 1, { chars: 'A' })).toEqual({ glyphs: [], detectedCount: 0 });

    const noisy = makeSolidRgba(100, 100, 255, 255, 255);
    for (const [nx, ny] of [[10, 10], [50, 20], [80, 75]]) {
      const idx = (ny * 100 + nx) * 4;
      noisy[idx] = 0; noisy[idx + 1] = 0; noisy[idx + 2] = 0;
    }
    expect(traceImageDataToGlyphs(noisy, 100, 100)).toEqual({ glyphs: [], detectedCount: 0 });

    const emptyCharsRes = traceImageDataToGlyphs(black, 64, 64, { chars: '   ' });
    expect(emptyCharsRes.glyphs[0].char).toBe('A');

    const emojiRes = traceImageDataToGlyphs(black, 64, 64, { chars: '😀' });
    expect(emojiRes.glyphs[0].char).toBe('😀');
    expect(emojiRes.glyphs[0].unicode).toBe(0x1f600);
  });
});

describe('4. Agent Commands (.strict() schemas & runtime edge cases)', () => {
  const sid = useStore.getState().activeSessionId;
  let doc: DesignDoc;
  const on = () => ({ session: sid, doc: doc.id });

  beforeEach(() => {
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: { ...st.sessions[sid], docs: [], activeDocId: null },
      },
    }));
    doc = createDoc('Adversarial Page', 800, 600);
    actions.addDoc(sid, doc);
  });

  it('rejects extra arguments (.strict()) and invalid bounds on designer.code.insert_qr & insert_barcode & font.create_parametric', async () => {
    const qrExtra = await run({
      cmd: 'designer.code.insert_qr',
      args: { data: 'https://ogs.test', extraEvil: true },
      on: on(),
    }, { caller: 'agent' });
    expect(qrExtra.ok).toBe(false);

    const bcExtra = await run({
      cmd: 'designer.code.insert_barcode',
      args: { symbology: 'code128', data: 'ABC', unknownFlag: 1 },
      on: on(),
    }, { caller: 'agent' });
    expect(bcExtra.ok).toBe(false);

    const fontExtra = await run({
      cmd: 'designer.font.create_parametric',
      args: { familyName: 'Test', sneaky: 'nope' },
      on: on(),
    }, { caller: 'agent' });
    expect(fontExtra.ok).toBe(false);

    expect((await run({ cmd: 'designer.code.insert_qr', args: { data: '' }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.code.insert_qr', args: { data: 'ok', size: 10 }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.code.insert_qr', args: { data: 'ok', fgColor: 'red' }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.code.insert_barcode', args: { symbology: 'ean13', data: '' }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.font.create_parametric', args: { familyName: '   ' }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.font.create_parametric', args: { familyName: 'X', weight: 200 }, on: on() }, { caller: 'agent' })).ok).toBe(false);
    expect((await run({ cmd: 'designer.font.create_parametric', args: { familyName: 'X', contrast: 0.9 }, on: on() }, { caller: 'agent' })).ok).toBe(false);
  });

  it('valid commands execute and create editable layers; schema gaps fail cleanly at runtime', async () => {
    const qrOk = await run({
      cmd: 'designer.code.insert_qr',
      args: { data: 'https://ogs.test', ecc: 'Q', moduleStyle: 'dots', cornerStyle: 'dot' },
      on: on(),
    }, { caller: 'agent' });
    expect(qrOk.ok).toBe(true);

    const qrOverflow = await run({
      cmd: 'designer.code.insert_qr',
      args: { data: 'A'.repeat(2000), ecc: 'H' },
      on: on(),
    }, { caller: 'agent' });
    expect(qrOverflow.ok).toBe(false);

    const qrBadHex = await run({
      cmd: 'designer.code.insert_qr',
      args: { data: 'HEX5', fgColor: '#12345' },
      on: on(),
    }, { caller: 'agent' });
    expect(qrBadHex.ok).toBe(false);

    const bcOk = await run({
      cmd: 'designer.code.insert_barcode',
      args: { symbology: 'ean13', data: '590123412345', showText: true },
      on: on(),
    }, { caller: 'agent' });
    expect(bcOk.ok).toBe(true);

    const bcBadCheck = await run({
      cmd: 'designer.code.insert_barcode',
      args: { symbology: 'ean13', data: '5901234123450' },
      on: on(),
    }, { caller: 'agent' });
    expect(bcBadCheck.ok).toBe(false);

    const origFontFace = globalThis.FontFace;
    vi.stubGlobal('FontFace', class {
      status = 'loaded';
      async load() { return this; }
    });
    try {
      const fontOk = await run({
        cmd: 'designer.font.create_parametric',
        args: { familyName: 'Agent Display', weight: 110, slant: 12, serifSize: 0.6, sampleText: 'HELLO' },
        on: on(),
      }, { caller: 'agent' });
      expect(fontOk.ok).toBe(true);
      const res = fontOk.results?.[0] as { fontId: string; family: string; bytes: number; textLayerId?: string };
      expect(res.family).toBe('Agent Display');
      expect(res.bytes).toBeGreaterThan(2000);
      expect(res.textLayerId).toBeDefined();
    } finally {
      vi.stubGlobal('FontFace', origFontFace);
    }
  });
});
