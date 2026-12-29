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
import { barcodeToShapes, DEFAULT_BARCODE_PARAMS, DEFAULT_QR_PARAMS, qrToShapes } from '../src/engine/design/codes/codeRender';
import { exportDocToSearchablePdf } from '../src/engine/pdf/pdfSelectableExport';
import { decodeOgsSvgCode } from '../src/engine/design/codes/codeImport';
import { decodeLayerTextMeta } from '../src/engine/design/svgImport/textMeta';
import { hasStyledRuns } from '../src/engine/design/textLayout';
import { formatListParagraph } from '../src/engine/design/richText';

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

    // Re-exporting fill="none" + visible tspan to SVG and searchable PDF preserves the visible run
    const reDoc = createDoc('ReExportNone', 400, 300, null);
    reDoc.layers = [t4];
    const reSvg = await docToSvg(reDoc, exportDeps);
    expect(reSvg).toContain('fill-opacity="1"');
    const rePdf = await exportDocToSearchablePdf(reDoc);
    expect(rePdf.textLayersExported).toBe(1);
  });

  it('handles canonical fp round-trip (mixed runs, adjacent runs, scaled viewBox) + inherited %/em font-size + y/dy staircases', async () => {
    // 1. Mixed runs & adjacent runs survive intact round-trip AND scaled viewBox
    const doc = createDoc('RunsAndScale', 400, 200, null);
    doc.layers = [
      newTextLayer('MixedRuns', 'Hello bold and italic world', { x: 20, y: 30, width: 320 }, {
        fontSize: 20,
        headingLevel: 2,
        runs: [
          { id: 'r1', start: 6, end: 10, bold: true },
          { id: 'r2', start: 15, end: 21, italic: true },
        ],
      }),
      newTextLayer('AdjacentRuns', 'FOOBAR', { x: 20, y: 90, width: 250 }, {
        fontSize: 18,
        headingLevel: 3,
        runs: [
          { id: 'a1', start: 0, end: 3, color: '#ff0000' },
          { id: 'a2', start: 3, end: 6, color: '#0000ff' },
        ],
      }),
    ];
    const svg = await docToSvg(doc, exportDeps);
    const scaledSvg = svg.replace('width="400" height="200"', 'width="800" height="400"');
    const imp = await importSvg(scaledSvg, 'scaled-runs', fakeRasterizer());
    expect('error' in imp).toBe(false);
    if ('error' in imp) return;
    const rtMixed = imp.doc.layers[0] as TextLayer;
    const rtAdj = imp.doc.layers[1] as TextLayer;
    expect(rtMixed.width).toBe(640);
    expect(rtMixed.headingLevel).toBe(2);
    expect(rtMixed.runs?.length).toBe(2);
    expect(rtAdj.width).toBe(500);
    expect(rtAdj.headingLevel).toBe(3);

    // Inkscape-style <tspan style="fill:#ff0000"> edit invalidates fp and applies new color
    const tspanEdited = svg.replace('>FOO<', ' style="fill:#00aa00">FOO<');
    const impTspanEdit = await importSvg(tspanEdited, 'tspan-edit', fakeRasterizer());
    expect('error' in impTspanEdit).toBe(false);
    if ('error' in impTspanEdit) return;
    expect((impTspanEdit.doc.layers[1] as TextLayer).runs?.[0]?.color).toBe('#00aa00');

    // 2. Inherited %/em font-size must NOT double-multiply, and y-staircase / negative dy must rasterize
    const edgeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="400">
      <g font-size="200%"><text x="10" y="60">InheritedPct</text></g>
      <text font-size="200%" x="10" y="120">Hello <tspan font-weight="700">Bold</tspan></text>
      <text x="10" y="180"><tspan dy="20">ShiftedFirst</tspan></text>
      <text x="20" y="240">Hello <tspan y="280">StairByY</tspan></text>
      <text x="20" y="340">Line1<tspan x="20" dy="-30">Above</tspan></text>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const resEdge = await importSvg(edgeSvg, 'edge-pct-stair', fakeRasterizer(calls));
    expect('error' in resEdge).toBe(false);
    if ('error' in resEdge) return;
    expect(resEdge.report.editable).toBe(3);
    expect(resEdge.report.rasterized).toBe(2);
    expect((resEdge.doc.layers[0] as TextLayer).fontSize).toBeCloseTo(32, 1);
    expect((resEdge.doc.layers[1] as TextLayer).fontSize).toBeCloseTo(32, 1);
    expect((resEdge.doc.layers[2] as TextLayer).lineHeight).toBeCloseTo(1.3, 2);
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

  it('covers all 4 precision notes: runBars opacity on fill=none+underline, tspan y+dy, decimals=0/1 fp match, and bold:false in bold text', async () => {
    // 1 & 4: fill=none + underline with visible run + bold:false inside fontWeight=700
    const doc = createDoc('Notes', 400, 200, null);
    doc.layers = [
      newTextLayer('BoldWithNormal', 'Heavy Light', { x: 20.34, y: 30.67, width: 220 }, {
        fontSize: 20,
        fontWeight: 700,
        color: '#111111',
        colorOpacity: 0,
        underline: true,
        runs: [{ id: 'n1', start: 6, end: 11, bold: false, colorOpacity: 1 }],
      }),
    ];
    // 3: decimals=0 and decimals=1 preserve exact fp round-trip
    for (const decimals of [0, 1]) {
      const svg = await docToSvg(doc, exportDeps, undefined, { decimals });
      expect(svg).toContain('font-weight="400"');
      // Underline bar for visible run (start=6..11) must NOT have fill-opacity="0"
      const decoRects = [...svg.matchAll(/<rect data-ogs="text-deco"[^>]*>/g)].map((m) => m[0]);
      expect(decoRects.some((r) => !r.includes('fill-opacity="0"'))).toBe(true);
      const imp = await importSvg(svg, `dec-${decimals}`, fakeRasterizer());
      expect('error' in imp).toBe(false);
      if ('error' in imp) return;
      const rt = imp.doc.layers[0] as TextLayer;
      expect(rt.width).toBe(220);
      expect(rt.runs?.[0]).toMatchObject({ bold: false, colorOpacity: 1 });
    }

    // 2: <tspan y="100" dy="30"> combines y and dy (baseline 130 vs baseline 100)
    const yDySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200">
      <text x="20" y="100" font-size="20" fill="#000000">Base</text>
      <text x="20" font-size="20" fill="#000000"><tspan y="100" dy="30">Combined</tspan></text>
    </svg>`;
    const impYdy = await importSvg(yDySvg, 'ydy', fakeRasterizer());
    expect('error' in impYdy).toBe(false);
    if ('error' in impYdy) return;
    const tBase = impYdy.doc.layers[0] as TextLayer;
    const tComb = impYdy.doc.layers[1] as TextLayer;
    expect(tComb.y - tBase.y).toBeCloseTo(30, 1);
  });

  it('hardens adversarial red-team vectors (XML comment before data-ogs-code, self/vector textLayerId, 1e308 font-size, deep tspan, unsafe colors)', async () => {
    // 1. Pure-Node XML comment containing fake data-ogs-code before real element
    const origDomParser = globalThis.DOMParser;
    // @ts-expect-error simulating pure-Node without DOMParser
    globalThis.DOMParser = undefined;
    try {
      const commentSvg = `<svg xmlns="http://www.w3.org/2000/svg"><!-- data-ogs-code="fake" --><g data-ogs-code='{"v":1,"mode":"qr","qr":{"data":"REAL_DATA"}}'><rect fill="#ffffff"/><path fill="#000000"/></g></svg>`;
      expect(decodeOgsSvgCode(commentSvg)?.rawValue).toBe('REAL_DATA');
    } finally {
      globalThis.DOMParser = origDomParser;
    }

    // 2. codeSpec.textLayerId pointing to self or vector layer is never remapped to non-text
    const selfLinkSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
      <g id="bc1" data-name="Barcode" data-ogs-code='{"v":1,"mode":"barcode","barcode":{"symbology":"code128","data":"12345"},"textLayerId":"bc1"}'><rect width="100" height="40" fill="#000"/></g>
      <g id="vec2" data-name="Vector"><rect width="20" height="20" fill="#f00"/></g>
      <g id="bc2" data-name="Barcode2" data-ogs-code='{"v":1,"mode":"barcode","barcode":{"symbology":"code128","data":"67890"},"textLayerId":"vec2"}'><rect width="100" height="40" fill="#000"/></g>
    </svg>`;
    const impLinks = await importSvg(selfLinkSvg, 'self-link', fakeRasterizer());
    expect('error' in impLinks).toBe(false);
    if ('error' in impLinks) return;
    expect((impLinks.doc.layers[0] as VectorLayer).codeSpec?.textLayerId).toBeUndefined();
    expect((impLinks.doc.layers[2] as VectorLayer).codeSpec?.textLayerId).toBeUndefined();

    // 3. Extreme font-size="1e308" clamped to finite bounds; 4. Deep >16 nested <tspan> falls back to raster
    const deepOpen = '<tspan>'.repeat(22);
    const deepClose = '</tspan>'.repeat(22);
    const advTextSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
      <text x="10" y="50" font-size="1e308" fill="#000">Huge</text>
      <text x="10" y="100" font-size="16" fill="#000">${deepOpen}DEEP${deepClose}</text>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const impAdv = await importSvg(advTextSvg, 'adv-text', fakeRasterizer(calls));
    expect('error' in impAdv).toBe(false);
    if ('error' in impAdv) return;
    const huge = impAdv.doc.layers[0] as TextLayer;
    expect(Number.isFinite(huge.fontSize) && huge.fontSize <= 10_000).toBe(true);
    expect(impAdv.report.rasterized).toBe(1);
    expect(calls[0].reasons).toEqual(['text']);

    // 5. decodeLayerTextMeta sanitizes CSS-injection / javascript: colors
    const dec = decodeLayerTextMeta(JSON.stringify({
      text: 'Safe',
      color: 'red; background:url(javascript:1)',
      runs: [{ start: 0, end: 4, color: 'url(javascript:alert(1))' }],
    }), [1, 0, 0, 1, 0, 0]);
    expect(dec?.layer.color).toBe('#111115');
    expect(dec?.layer.runs?.[0]?.color).toBeUndefined();
  });
});
