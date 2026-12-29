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
import { hasStyledRuns } from '../src/engine/design/textLayout';
import { formatListParagraph } from '../src/engine/design/richText';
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
    lines: l.text.split('\n').map((p, idx) => (l.listStyle && l.listStyle !== 'none' ? formatListParagraph(p, l.listStyle, idx) : p)),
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

  it('honors external edits to <text> (characters, fill, font-size, transform) when data-ogs-text is stale, and round-trips listStyle', async () => {
    const doc = createDoc('StaleMeta', 400, 200, null);
    doc.layers = [
      newTextLayer('Label', 'ORIGINAL', { x: 20, y: 30, width: 200 }, { fontSize: 24, color: '#111111' }),
      newTextLayer('Bullets', 'Item A\nItem B', { x: 20, y: 100, width: 200 }, { fontSize: 16, color: '#222222', listStyle: 'bullet' }),
    ];
    const svg = await docToSvg(doc, exportDeps);

    // 1. Intact round-trip preserves listStyle: 'bullet'
    const intact = await importSvg(svg, 'intact-list', fakeRasterizer());
    expect('error' in intact).toBe(false);
    if ('error' in intact) return;
    const rtList = intact.doc.layers[1] as TextLayer;
    expect(rtList.listStyle).toBe('bullet');
    expect(rtList.text).toBe('Item A\nItem B');

    // 2. External character edit
    const charEdited = svg.replace('>ORIGINAL<', '>EDITED<');
    const impChar = await importSvg(charEdited, 'char-edit', fakeRasterizer());
    expect('error' in impChar).toBe(false);
    if ('error' in impChar) return;
    expect((impChar.doc.layers[0] as TextLayer).text).toBe('EDITED');

    // 3. External style/size/transform edit without changing characters
    const styleEdited = svg
      .replace('fill="#111111"', 'fill="#ff0000"')
      .replace('font-size="24"', 'font-size="64"')
      .replace('<text xml:space="preserve"', '<text transform="translate(100 80) rotate(45)" xml:space="preserve"');
    const impStyle = await importSvg(styleEdited, 'style-edit', fakeRasterizer());
    expect('error' in impStyle).toBe(false);
    if ('error' in impStyle) return;
    const tl = impStyle.doc.layers[0] as TextLayer;
    expect(tl.color).toBe('#ff0000');
    expect(tl.fontSize).toBeCloseTo(64, 1);
    expect(tl.transform).toBeDefined();
  });

  it('handles SVG 2 text units (% font-size/x), hidden tspans, CSS writing-mode/text-decoration, dy staircase, and fill=none + visible tspan', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600">
      <style>.vert { writing-mode: vertical-rl; }</style>
      <text x="50%" y="50" font-size="100%" text-decoration="underline line-through" fill="#111111">Visible<tspan display="none">SECRET</tspan><tspan visibility="hidden">HIDDEN</tspan></text>
      <text class="vert" x="50" y="100">VertCSS</text>
      <text x="20" y="200">Hello <tspan dy="30">Stair</tspan></text>
      <text fill="none" x="20" y="260">Ghost<tspan fill="#000000">Ink</tspan></text>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'svg2-text-edges', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    // vert CSS + dy staircase rasterize; first and last stay editable
    expect(res.report.rasterized).toBe(2);
    expect(calls.map((c) => c.reasons[0])).toEqual(['vertical text', 'text']);

    const t1 = res.doc.layers[0] as TextLayer;
    expect(t1.text).toBe('Visible');
    expect(t1.fontSize).toBeCloseTo(16, 1);
    expect(t1.x).toBeCloseTo(300, 1);
    expect(t1.underline).toBe(true);
    expect(t1.strike).toBe(true);

    const t4 = res.doc.layers[3] as TextLayer;
    expect(t4.colorOpacity).toBe(0);
    expect(t4.runs?.[0]).toMatchObject({ colorOpacity: 1 });
    expect(hasStyledRuns(t4)).toBe(true);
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

    // Even if the barcode label <text> is edited externally (stale data-ogs-text), textLayerId STILL remaps!
    const editedLabelSvg = svg.replace(`>${bc.barcode.displayText}<`, '>EDITED-LABEL<');
    const impEdited = await importSvg(editedLabelSvg, 'RT-edited-label', fakeRasterizer());
    expect('error' in impEdited).toBe(false);
    if ('error' in impEdited) return;
    const impBc = impEdited.doc.layers[2] as VectorLayer;
    const impBcTxt = impEdited.doc.layers[3] as TextLayer;
    expect(impBcTxt.text).toBe('EDITED-LABEL');
    expect(impBc.codeSpec?.textLayerId).toBe(impBcTxt.id);
  });

  it('pure-Node decodeOgsSvgCode scopes color/logo extraction strictly to the data-ogs-code element', () => {
    const origDomParser = globalThis.DOMParser;
    // @ts-expect-error simulating pure-Node environment without DOMParser
    globalThis.DOMParser = undefined;
    try {
      const multiLayerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">
        <g id="layer1"><rect width="400" height="400" fill="#ff0000"/><path d="M0 0 L10 10" fill="#ff0000"/><image href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" width="10" height="10"/></g>
        <g id="qrLayer" data-ogs-code="{&quot;mode&quot;:&quot;qr&quot;,&quot;qr&quot;:{&quot;data&quot;:&quot;SCOPED&quot;,&quot;fgColor&quot;:&quot;#111111&quot;,&quot;bgColor&quot;:&quot;#ffffff&quot;,&quot;showBackground&quot;:true}}"><rect width="100" height="100" fill="#eeeeee"/><path d="M0 0 L5 5" fill="#123456"/></g>
      </svg>`;
      const decoded = decodeOgsSvgCode(multiLayerSvg);
      expect(decoded?.mode).toBe('qr');
      expect(decoded?.qrParams?.fgColor).toBe('#123456');
      expect(decoded?.qrParams?.bgColor).toBe('#eeeeee');
      expect(decoded?.qrParams?.logoDataUrl).toBeUndefined();
    } finally {
      globalThis.DOMParser = origDomParser;
    }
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

  it('preserves full raster hint box when a > 20k compound path has a clip-path', async () => {
    const parts: string[] = [];
    for (let r = 0; r < 25; r++) {
      for (let c = 0; c < 25; c++) {
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const bigD = parts.join(' ');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300">
      <defs><clipPath id="cp"><circle cx="125" cy="125" r="120"/></clipPath></defs>
      <path d="${bigD}" fill="#000000" clip-path="url(#cp)"/>
    </svg>`;
    const boxes: Array<{ w: number; h: number }> = [];
    const res = await importSvg(svg, 'clipped-big-path', async (item) => {
      boxes.push({ w: item.hint.w, h: item.hint.h });
      return { box: item.hint, canvas: { width: 16, height: 16 } as HTMLCanvasElement, engine: 'browser' };
    });
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(1);
    // Full path is 248x248 (+ stroke margin >= 248), never truncated to chunks[0] (~210)
    expect(boxes[0].w).toBeGreaterThanOrEqual(248);
    expect(boxes[0].h).toBeGreaterThanOrEqual(248);
  });

  it('computes exact objectBoundingBox linear gradient angle under non-uniform ctm scale(4 1)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="200">
      <defs>
        <linearGradient id="diag" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ff0000"/>
          <stop offset="100%" stop-color="#0000ff"/>
        </linearGradient>
      </defs>
      <rect width="100" height="100" transform="scale(4 1)" fill="url(#diag)"/>
    </svg>`;
    const res = await importSvg(svg, 'obb-ctm-scale', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    const g = (res.doc.layers[0] as VectorLayer).shapes[0].fillGradient!;
    expect(g.kind).toBe('linear');
    expect(g.x1).toBeCloseTo(0, 2);
    expect(g.y1).toBeCloseTo(0, 2);
    expect(g.x2).toBeCloseTo(800 / 17, 1); // 47.06
    expect(g.y2).toBeCloseTo(3200 / 17, 1); // 188.24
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
    // drawSvgPath must NOT emit 0.75 scaling in cm (prevents double-scaling w and d by 0.75^2)
    expect(ops).not.toMatch(/0\.75\s+0\s+0\s+-0\.75\s+0\s+0\s+cm/);
    // Pre-scaled transformed path vertices in PDF points: (120px, 80px) -> (90pt, 60pt); (220px, 180px) -> (165pt, 135pt)
    expect(ops).toMatch(/\b90\s+60\s+m\b/);
    expect(ops).toMatch(/\b165\s+60\s+l\b/);
    expect(ops).toMatch(/\b165\s+135\s+l\b/);
    // Exact stroke width 2px * 0.75 = 1.5pt, dash array [4*1.5, 2*1.5] = [6, 3] pt, and round cap (1 J)
    expect(ops).toMatch(/\b1\.5\s+w\b/);
    expect(ops).toMatch(/\[\s*6(?:\.0+)?\s+3(?:\.0+)?\s*\]\s+0\s+d/);
    expect(ops).toMatch(/\b1\s+J\b/);
    // Rounded rotated rect emits cubic Bézier curves ('c' operator with 6 numeric args)
    expect(ops).toMatch(/-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+c\b/);
  });
});
