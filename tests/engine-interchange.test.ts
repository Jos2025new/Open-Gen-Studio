// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { TextLayer, VectorLayer } from '../src/engine/types';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined },
  cacheDb: { get: async () => undefined },
  blobDb: { set: async () => undefined },
}));
vi.mock('../src/lib/media', async (orig) => {
  const actual = await orig<typeof import('../src/lib/media')>();
  return {
    ...actual,
    ctx2d: () => ({
      font: '',
      letterSpacing: '0px',
      measureText: (s: string) => ({ width: s.length * 8 }),
    }) as unknown as CanvasRenderingContext2D,
  };
});

import { importSvg } from '../src/engine/design/svgImport';
import type { Rasterizer } from '../src/engine/design/svgImport/rasterize';
import { docToSvg, minifySvg, roundSvgNumbers } from '../src/engine/design/export';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { MAX_PATH_LENGTH } from '../src/engine/design/path';
import { barcodeToShapes, DEFAULT_BARCODE_PARAMS, DEFAULT_QR_PARAMS, qrToShapes } from '../src/engine/design/codes/codeRender';
import { pasteSvgText } from '../src/engine/design/objectClipboard';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { useStore } from '../src/store/store';
import { exportDocToSearchablePdf } from '../src/engine/pdf/pdfSelectableExport';
import { decodeOgsSvgCode } from '../src/engine/design/codes/codeImport';
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { unzlibSync } from 'fflate';

function fakeRasterizer(calls: Array<{ reasons: string[]; text: boolean }> = []): Rasterizer {
  return async (item) => {
    calls.push({ reasons: item.reasons, text: item.text });
    const w = Math.max(1, Math.ceil(item.hint.w || 16));
    const h = Math.max(1, Math.ceil(item.hint.h || 16));
    return { box: item.hint, canvas: { width: w, height: h } as HTMLCanvasElement, engine: 'browser' };
  };
}

const exportDeps = {
  rasterHref: async () => null,
  layout: (l: TextLayer) => ({
    lines: l.text.split('\n'),
    width: l.width > 0 ? l.width : Math.max(40, l.text.length * l.fontSize * 0.6),
    lineHeightPx: l.fontSize * l.lineHeight,
  }),
  ascent: (l: TextLayer) => l.fontSize * 0.8,
};

describe('Engine interchange: editable SVG text & fallbacks', () => {
  it('imports external <text>/<tspan> with runs[], multiline, link, and rotation as editable TextLayer', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">
      <a href="#page:p2">
        <text x="40" y="60" font-family="'DM Sans', sans-serif" font-size="24" font-weight="400" fill="#112233" text-anchor="middle" letter-spacing="1.5">
          <tspan x="40" y="60">Hello <tspan font-weight="700" fill="#ff0055">World</tspan></tspan>
          <tspan x="40" y="96">Second line</tspan>
        </text>
      </a>
      <text x="100" y="200" font-size="18" fill="#000000" transform="rotate(30 100 200)">Tilted</text>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'ext-text', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(calls).toHaveLength(0);
    expect(res.report.rasterized).toBe(0);
    expect(res.report.editable).toBe(2);

    const t1 = res.doc.layers[0] as TextLayer;
    expect(t1.type).toBe('text');
    expect(t1.text).toBe('Hello World\nSecond line');
    expect(t1.fontFamily).toBe('DM Sans');
    expect(t1.fontSize).toBeCloseTo(24, 1);
    expect(t1.align).toBe('center');
    expect(t1.letterSpacing).toBeCloseTo(1.5, 2);
    expect(t1.lineHeight).toBeCloseTo(1.5, 1);
    expect(t1.href).toBe('#page:p2');
    expect(t1.runs?.length).toBe(1);
    expect(t1.runs![0]).toMatchObject({ bold: true, color: '#ff0055' });
    expect(t1.text.slice(t1.runs![0].start, t1.runs![0].end)).toBe('World');

    const t2 = res.doc.layers[1] as TextLayer;
    expect(t2.type).toBe('text');
    expect(t2.text).toBe('Tilted');
    expect(t2.transform).toBeDefined();
  });

  it('falls back to raster only for unrepresentable text (textPath, vertical writing-mode, per-glyph dx, single tspan dx, inline tspan x)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="260">
      <defs><path id="arc" d="M 10 100 Q 150 20 290 100"/></defs>
      <text><textPath href="#arc">Curved</textPath></text>
      <text x="50" y="50" style="writing-mode:vertical-rl">Vertical</text>
      <text x="10" y="150" dx="0 5 10">Kerned</text>
      <text x="10" y="190">AB<tspan dx="80">CD</tspan></text>
      <text x="10" y="230">AB<tspan x="120">CD</tspan></text>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'fallback-text', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(5);
    expect(calls.map((c) => c.reasons[0])).toEqual(['textPath', 'vertical text', 'text', 'text', 'text']);
  });

  it('omits fill="none" text instead of rendering it black (W3C SVG 2 Painting)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">
      <text fill="none" x="10" y="40">Invisible</text>
    </svg>`;
    const res = await importSvg(svg, 'none-text', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.doc.layers).toHaveLength(0);
    expect(res.report.editable).toBe(0);
    expect(res.report.rasterized).toBe(0);
  });

  it('honors external edits to <text> when data-ogs-text metadata is stale', async () => {
    const doc = createDoc('StaleMeta', 400, 200, null);
    doc.layers = [newTextLayer('Label', 'ORIGINAL', { x: 20, y: 30, width: 200 }, { fontSize: 24, color: '#111111' })];
    const svg = await docToSvg(doc, exportDeps);
    const externallyEdited = svg.replace('>ORIGINAL<', '>EDITED<');
    const imported = await importSvg(externallyEdited, 'stale-reimport', fakeRasterizer());
    expect('error' in imported).toBe(false);
    if ('error' in imported) return;
    const tl = imported.doc.layers.find((l): l is TextLayer => l.type === 'text');
    expect(tl?.text).toBe('EDITED');
  });
});

describe('Engine interchange: lossless OGS -> SVG -> OGS round-trip', () => {
  it('round-trips TextLayer (runs, underline/strike without stray rects, align, width, href) and QR/Barcode codeSpec + textLayerId', async () => {
    const doc = createDoc('RT', 800, 600, null);
    const txt = newTextLayer('Headline', 'Alpha Beta', { x: 40, y: 50, width: 260 }, {
      fontFamily: 'Inter',
      fontSize: 28,
      fontWeight: 600,
      lineHeight: 1.4,
      align: 'center',
      underline: true,
      strike: true,
      href: 'https://opengeneration.studio',
      headingLevel: 2,
      runs: [{ id: 'r1', start: 6, end: 10, bold: true, color: '#cc0044' }],
    });

    const { shapes: qrShapes } = qrToShapes({ ...DEFAULT_QR_PARAMS, data: 'https://ogs.test/qr' }, 50, 180);
    const qrLayer: VectorLayer = {
      ...newVectorLayer('QR Code', qrShapes),
      codeSpec: { kind: 'qr', params: { ...DEFAULT_QR_PARAMS, data: 'https://ogs.test/qr' } },
    };

    const bc = barcodeToShapes({ ...DEFAULT_BARCODE_PARAMS, data: 'OGS-2026', showText: true }, 360, 180);
    const bcText = newTextLayer('Barcode Label', bc.barcode.displayText, { x: 360, y: 180 + bc.textY, width: bc.totalW }, { fontSize: bc.textSize, align: 'center' });
    const bcLayer: VectorLayer = {
      ...newVectorLayer('Barcode', bc.shapes),
      codeSpec: { kind: 'barcode', params: { ...DEFAULT_BARCODE_PARAMS, data: 'OGS-2026', showText: true }, textLayerId: bcText.id },
    };

    doc.layers = [txt, qrLayer, bcLayer, bcText];
    const svg = roundSvgNumbers(await docToSvg(doc, exportDeps), 3);

    expect(svg).toContain('data-ogs-text="');
    expect(svg).toContain('data-ogs-code="');
    expect(svg).toContain('data-ogs="text-deco"');

    // DOM-based standalone decoder also reads layer-level data-ogs-code
    const decoded = decodeOgsSvgCode(svg);
    expect(decoded?.mode).toBe('qr');
    expect(decoded?.rawValue).toBe('https://ogs.test/qr');

    // Minify consistently strips all data-ogs* attributes
    const min = minifySvg(svg);
    expect(min).not.toContain('data-ogs-code=');
    expect(min).not.toContain('data-ogs-text=');
    expect(min).not.toContain('data-ogs=');

    const imported = await importSvg(svg, 'RT-reimport', fakeRasterizer());
    expect('error' in imported).toBe(false);
    if ('error' in imported) return;
    expect(imported.report.rasterized).toBe(0);

    // No stray <rect> vector layers were created for underline/strike decoration bars
    expect(imported.doc.layers.map((l) => l.type)).toEqual(['text', 'vector', 'vector', 'text']);

    const rtTxt = imported.doc.layers[0] as TextLayer;
    expect(rtTxt.text).toBe('Alpha Beta');
    expect(rtTxt.width).toBe(260);
    expect(rtTxt.align).toBe('center');
    expect(rtTxt.underline).toBe(true);
    expect(rtTxt.strike).toBe(true);
    expect(rtTxt.href).toBe('https://opengeneration.studio');
    expect(rtTxt.headingLevel).toBe(2);
    expect(rtTxt.runs?.[0]).toMatchObject({ start: 6, end: 10, bold: true, color: '#cc0044' });

    const rtQr = imported.doc.layers[1] as VectorLayer;
    expect(rtQr.codeSpec?.kind).toBe('qr');
    expect(rtQr.codeSpec?.params.data).toBe('https://ogs.test/qr');

    const rtBc = imported.doc.layers[2] as VectorLayer;
    const rtBcText = imported.doc.layers[3] as TextLayer;
    expect(rtBc.codeSpec?.kind).toBe('barcode');
    expect(rtBc.codeSpec?.params.data).toBe('OGS-2026');
    expect(rtBc.codeSpec?.textLayerId).toBe(rtBcText.id);
    expect(rtBcText.id).not.toBe(bcText.id);
  });
});

describe('Engine interchange: long external QR paths & objectBoundingBox gradients', () => {
  it('splits external compound <path> > 20k chars into editable chunks instead of rasterizing', async () => {
    const parts: string[] = [];
    for (let r = 0; r < 25; r++) {
      for (let c = 0; c < 25; c++) {
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const bigD = parts.join(' ');
    expect(bigD.length).toBeGreaterThan(MAX_PATH_LENGTH);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><path d="${bigD}" fill="#000000"/></svg>`;
    const res = await importSvg(svg, 'ext-qr', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    const vec = res.doc.layers[0] as VectorLayer;
    expect(vec.shapes.length).toBeGreaterThan(1);
    for (const s of vec.shapes) {
      expect(s.type).toBe('path');
      expect((s.d ?? '').length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
    }
  });

  it('keeps nonzero opposite-winding outer+hole subpaths atomic when splitting > 20k compound paths', async () => {
    // Outer square at (0,0)-(40,40), 600 disjoint filler squares to exceed 20k chars, then opposite-winding hole at (10,10)-(30,30)
    const parts: string[] = ['M 0 0 L 40 0 L 40 40 L 0 40 Z'];
    for (let i = 0; i < 600; i++) {
      const x = 60 + (i % 30) * 12;
      const y = Math.floor(i / 30) * 12;
      parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
    }
    const hole = 'M 10 10 L 10 30 L 30 30 L 30 10 Z';
    parts.push(hole);
    const bigD = parts.join(' ');
    expect(bigD.length).toBeGreaterThan(MAX_PATH_LENGTH);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><path d="${bigD}" fill="#000000"/></svg>`;
    const res = await importSvg(svg, 'nonzero-hole', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    const vec = res.doc.layers[0] as VectorLayer;
    expect(vec.shapes.length).toBeGreaterThan(1);
    // Outer contour and its opposite-winding hole MUST live in the exact same chunk
    const outerChunk = vec.shapes.find((s) => (s.d ?? '').includes('M 0 0 L 40 0'));
    expect(outerChunk).toBeDefined();
    expect(outerChunk!.d).toContain('M 10 10 L 10 30 L 30 30 L 30 10 Z');
  });

  it('handles large evenodd QR (> 100 KB, ~2500 subpaths + concentric finders) quickly in O(n log n)', async () => {
    const parts: string[] = [
      // Concentric finder pattern
      'M 0 0 L 70 0 L 70 70 L 0 70 Z',
      'M 10 10 L 60 10 L 60 60 L 10 60 Z',
      'M 20 20 L 50 20 L 50 50 L 20 50 Z',
    ];
    for (let r = 0; r < 52; r++) {
      for (let c = 0; c < 52; c++) {
        if (r < 8 && c < 8) continue;
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const hugeD = parts.join(' ');
    expect(hugeD.length).toBeGreaterThan(100_000);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="520"><path d="${hugeD}" fill="#000000" fill-rule="evenodd"/></svg>`;
    const t0 = performance.now();
    const res = await importSvg(svg, 'huge-evenodd-qr', fakeRasterizer());
    const elapsedMs = performance.now() - t0;
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    expect(elapsedMs).toBeLessThan(500);
    const vec = res.doc.layers[0] as VectorLayer;
    const finderChunk = vec.shapes.find((s) => (s.d ?? '').includes('M 0 0 L 70 0'));
    expect(finderChunk?.d).toContain('M 10 10 L 60 10');
    expect(finderChunk?.d).toContain('M 20 20 L 50 20');
  });

  it('imports objectBoundingBox linear (including diagonal on non-square) and square radial gradients as editable', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="300">
      <defs>
        <linearGradient id="lg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ff0000"/>
          <stop offset="100%" stop-color="#0000ff"/>
        </linearGradient>
        <radialGradient id="rg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#000000"/>
        </radialGradient>
      </defs>
      <rect x="20" y="30" width="400" height="100" fill="url(#lg)"/>
      <rect x="20" y="150" width="100" height="100" fill="url(#rg)"/>
      <rect x="150" y="150" width="200" height="80" fill="url(#rg)"/>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'obb-grad', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    // First two are editable; non-square radial falls back to raster
    expect(res.report.editable).toBe(2);
    expect(res.report.rasterized).toBe(1);
    expect(calls[0].reasons).toEqual(['gradient']);

    const vec = res.doc.layers[0] as VectorLayer;
    const lin = vec.shapes[0].fillGradient!;
    expect(lin.kind).toBe('linear');
    expect(lin.x1).toBeCloseTo(20, 1);
    expect(lin.y1).toBeCloseTo(30, 1);
    // Diagonal on 400x100: isoline normal steeper in Y than naive (420, 130)
    expect(lin.y2 - lin.y1).toBeGreaterThan(lin.x2 - lin.x1);

    const rad = vec.shapes[1].fillGradient!;
    expect(rad.kind).toBe('radial');
    expect(rad.x1).toBeCloseTo(70, 1);
    expect(rad.y1).toBeCloseTo(200, 1);
    expect(Math.hypot(rad.x2 - rad.x1, rad.y2 - rad.y1)).toBeCloseTo(50, 1);
  });
});

describe('Engine interchange: clipboard paste & selectable PDF pathTransform', () => {
  it('pasteSvgText preserves editable TextLayer instead of discarding it', async () => {
    const sid = useStore.getState().activeSessionId;
    const hostDoc = createDoc('PasteHost', 500, 400, '#ffffff');
    addDoc(sid, hostDoc);
    const pastedIds = await pasteSvgText(
      sid,
      hostDoc.id,
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><text x="20" y="50" font-size="20" fill="#222222">Pasted Copy</text></svg>',
      { inPlace: true },
    );
    expect(pastedIds).not.toBeNull();
    expect(pastedIds!.length).toBe(1);
    const updated = getDoc(sid, hostDoc.id)!;
    const textLayer = updated.layers.find((l): l is TextLayer => l.type === 'text');
    expect(textLayer?.text).toBe('Pasted Copy');
  });

  it('exportDocToSearchablePdf emits transformed path coordinates, rotated rounded rect curves, dash array, and round cap', async () => {
    const doc = createDoc('PdfPath', 400, 300, '#ffffff');
    const deg45 = Math.SQRT1_2;
    const vec = newVectorLayer('PdfGeom', [
      // Moved & scaled path: box0 at (0,0,50,50), actual placement at (120, 80, 100, 100)
      {
        type: 'path',
        d: 'M 0 0 L 50 0 L 50 50 L 0 50 Z',
        box0: { x: 0, y: 0, w: 50, h: 50 },
        x: 120,
        y: 80,
        w: 100,
        h: 100,
        fill: '#111827',
        stroke: '#ef4444',
        strokeWidth: 2,
        dash: [4, 2],
        cap: 'round',
        radius: 0,
      },
      // Rotated rounded rectangle (45 deg, rx=12)
      {
        type: 'rect',
        x: 240,
        y: 60,
        w: 80,
        h: 50,
        rx: 12,
        ry: 12,
        rot: [deg45, deg45, -deg45, deg45],
        fill: '#2563eb',
        stroke: null,
        strokeWidth: 0,
        radius: 0,
      },
    ]);
    doc.layers = [vec];
    const pdfRes = await exportDocToSearchablePdf(doc);
    expect(pdfRes.bytes.byteLength).toBeGreaterThan(400);
    expect(new TextDecoder('latin1').decode(pdfRes.bytes.slice(0, 5))).toBe('%PDF-');

    // Decode PDF page content stream(s) and verify real PDF operators
    const loaded = await PDFDocument.load(pdfRes.bytes);
    const page = loaded.getPage(0);
    const contentsObj = page.node.lookup(PDFName.of('Contents'));
    const streams: PDFRawStream[] = [];
    if (contentsObj instanceof PDFRawStream) {
      streams.push(contentsObj);
    } else if (contentsObj instanceof PDFArray) {
      for (let i = 0; i < contentsObj.size(); i++) {
        const s = contentsObj.lookup(i);
        if (s instanceof PDFRawStream) streams.push(s);
      }
    }
    expect(streams.length).toBeGreaterThan(0);
    const ops = streams.map((st) => {
      const isFlate = st.dict.get(PDFName.of('Filter'))?.toString().includes('FlateDecode');
      return new TextDecoder('latin1').decode(isFlate ? unzlibSync(st.contents) : st.contents);
    }).join('\n');
    // Transformed path coordinates: x=120px, y=80px..180px, width 100px (scaled by PX_TO_PT inside pdf-lib's cm)
    expect(ops).toContain('120');
    expect(ops).toContain('220');
    // Dash array [4*1.5, 2*1.5] = [6, 3] and round line cap (1 J)
    expect(ops).toMatch(/\[\s*6(?:\.0+)?\s+3(?:\.0+)?\s*\]\s+0\s+d/);
    expect(ops).toMatch(/\b1\s+J\b/);
    // Rounded rotated rect emits cubic Bézier curves ('c' operator)
    expect(ops).toMatch(/\bc\b/);
  });
});
