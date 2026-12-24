import { describe, expect, it } from 'vitest';
import {
  applyAutoMarkdown,
  extractDocumentOutline,
  indentSelectedLines,
  normalizeHref,
  toggleChecklistAtPoint,
} from '../src/engine/design/richText';
import { PdfWriter, pdfEscape, pdfTextString } from '../src/engine/color/pdfx4Objects';
import { clampFxScale, fxRasterMargin, shapePathOps } from '../src/engine/color/pdfx4Geometry';
import { buildObjectsExportDoc } from '../src/engine/design/pagesExport';
import { parseSvgPages } from '../src/engine/design/pagesSvg';
import { buildPageLinkAnnots } from '../src/engine/color/pdfInteractive';
import { addPage, movePage, reorderPage, resizePage } from '../src/engine/design/pageOps';
import { PAGE_1_ID } from '../src/engine/design/pages';
import type { DesignDoc, Layer, TextLayer, VectorLayer, VectorShape } from '../src/engine/types';
type FxLayer = Extract<Layer, { type: 'fx' }>;

function makeDoc(overrides: Partial<DesignDoc> = {}): DesignDoc {
  return {
    id: 'doc-1',
    name: 'Test',
    width: 800,
    height: 600,
    background: '#ffffff',
    layers: [],
    activeLayerId: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeTextLayer(overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: 't-1',
    type: 'text',
    name: 'Text',
    visible: true,
    locked: false,
    opacity: 1,
    blend: 'normal',
    text: 'Hello',
    x: 10,
    y: 10,
    width: 200,
    fontSize: 20,
    fontFamily: 'Inter',
    fontWeight: 400,
    italic: false,
    underline: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color: '#000000',
    ...overrides,
  };
}

describe('Bloque 3 — RichText / PDF / Pages audit fixes', () => {
  it('indentSelectedLines handles s0=0 on text starting with newline without duplicating text', () => {
    const res = indentSelectedLines('\nsecond', 0, 0, 1);
    expect(res.text).toBe('\u2003\nsecond');
    expect(res.start).toBe(1);
    expect(res.end).toBe(1);
  });

  it('normalizeHref rejects control characters, whitespace, and empty hostnames', () => {
    expect(normalizeHref('https://example.com/ok')).toBe('https://example.com/ok');
    expect(normalizeHref('mailto:user@example.com')).toBe('mailto:user@example.com');
    expect(normalizeHref('#page:pg_2')).toBe('#page:pg_2');
    expect(normalizeHref('https://example.com/a\r\n/URI (evil)')).toBeUndefined();
    expect(normalizeHref('https://example.com/a b')).toBeUndefined();
    expect(normalizeHref('https://')).toBeUndefined();
    expect(normalizeHref('mailto:')).toBeUndefined();
  });

  it('applyAutoMarkdown preserves existing runs when adding new inline markdown', () => {
    const first = applyAutoMarkdown('**hola** mundo');
    expect(first.text).toBe('hola mundo');
    expect(first.patch.runs?.length).toBe(1);

    const second = applyAutoMarkdown(`${first.text} *bien*`, { runs: first.patch.runs });
    expect(second.text).toBe('hola mundo bien');
    expect(second.patch.runs?.length).toBe(2);
    expect(second.patch.runs?.[0]).toMatchObject({ start: 0, end: 4, bold: true });
    expect(second.patch.runs?.[1]).toMatchObject({ start: 11, end: 15, italic: true });
  });

  it('toggleChecklistAtPoint handles indented checkboxes in mixed text and guards fontSize <= 0', () => {
    const indented = makeTextLayer({ text: 'Title\n\u2003☐ Task 1', x: 0, y: 0, fontSize: 20 });
    const toggled = toggleChecklistAtPoint(indented, 25, 30);
    expect(toggled).toBe('Title\n\u2003☑ Task 1');

    const zeroFont = makeTextLayer({ text: '☐ Broken', fontSize: 0 });
    expect(toggleChecklistAtPoint(zeroFont, 5, 5)).toBeNull();
  });

  it('extractDocumentOutline assigns headings near left edge of page 2 to page 2, not page 1', () => {
    const doc = makeDoc({
      width: 800,
      height: 600,
      pages: [{ id: 'pg-2', name: 'Page 2', x: 820, y: 0, width: 800, height: 600, background: '#ffffff' }],
      layers: [
        makeTextLayer({ id: 'h2', text: 'Chapter 2', headingLevel: 1, x: 820, y: 40 }),
      ],
    });
    const outline = extractDocumentOutline(doc);
    expect(outline).toHaveLength(1);
    expect(outline[0].pageId).toBe('pg-2');
    expect(outline[0].pageIndex).toBe(1);
  });

  it('pdfEscape escapes CR/LF/TAB and strips control chars; pdfTextString encodes Unicode as UTF-16BE', () => {
    expect(pdfEscape('a(b)\\c\r\n\t\x00')).toBe('a\\(b\\)\\\\c\\r\\n\\t');
    expect(pdfTextString('Plain ASCII')).toBe('(Plain ASCII)');
    expect(pdfTextString('Diseño ñ')).toMatch(/^<FEFF[0-9A-F]+>$/);

    const writer = new PdfWriter();
    const id = writer.addXmpMetadata('Title\x00\x0b <ok>', '2026-12-24T00:00:00Z');
    const bytes = writer.finish(id, id, '0'.repeat(32));
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('Title &lt;ok&gt;');
    expect(text).not.toContain('\x00');
  });

  it('shapePathOps applies rotation to rect, ellipse, and line shapes', () => {
    const rot90: [number, number, number, number] = [0, 1, -1, 0];
    const rect: VectorShape = { id: 'r1', type: 'rect', x: 100, y: 100, w: 100, h: 50, radius: 0, rot: rot90, fill: '#000', stroke: 'none', strokeWidth: 0 };
    const ops = shapePathOps(rect, 600);
    expect(ops).not.toContain(' re');
    expect(ops).toContain(' m\n');
    expect(ops).toContain(' l h');

    const line: VectorShape = { id: 'l1', type: 'line', x: 0, y: 0, w: 100, h: 0, radius: 0, rot: rot90, fill: 'none', stroke: '#000', strokeWidth: 2 };
    const lineOps = shapePathOps(line, 600);
    expect(lineOps).not.toBe('0 600 m 100 600 l');
  });

  it('fxRasterMargin and clampFxScale guard against NaN parameters', () => {
    const fx = {
      id: 'fx-1',
      type: 'fx',
      name: 'FX',
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      scope: 'layer',
      ops: [
        { id: 'op1', kind: 'blur', enabled: true, params: { radius: Number.NaN } },
        { id: 'op2', kind: 'shadow', enabled: true, params: { blur: 'bad' as unknown as number, x: Number.NaN, y: 4 } },
      ],
    } as unknown as FxLayer;
    const margin = fxRasterMargin([fx]);
    expect(Number.isFinite(margin)).toBe(true);
    expect(margin).toBeGreaterThan(0);

    const scaled = clampFxScale(100, 100, Number.NaN);
    expect(Number.isFinite(scaled.scale)).toBe(true);
    expect(Number.isFinite(scaled.effectiveDpi)).toBe(true);
  });

  it('buildObjectsExportDoc merges multiple ObjectPicks targeting the same vector layer', () => {
    const vLayer: VectorLayer = {
      id: 'v-1',
      type: 'vector',
      name: 'Vectors',
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      shapes: [
        { id: 's1', type: 'rect', x: 0, y: 0, w: 20, h: 20, radius: 0, fill: '#f00', stroke: 'none', strokeWidth: 0 },
        { id: 's2', type: 'rect', x: 40, y: 0, w: 20, h: 20, radius: 0, fill: '#0f0', stroke: 'none', strokeWidth: 0 },
      ],
    };
    const doc = makeDoc({ layers: [vLayer] });
    const built = buildObjectsExportDoc(doc, [
      { layerId: 'v-1', ids: ['s1'] },
      { layerId: 'v-1', ids: ['s2'] },
    ]);
    expect(built).not.toBeNull();
    const outVec = built!.doc.layers[0] as VectorLayer;
    expect(outVec.shapes.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('parseSvgPages clamps sub-pixel sizes to >= 1 and deduplicates page ids', () => {
    const svg = `<svg><sodipodi:namedview>
      <inkscape:page x="0" y="0" width="0.4" height="0.4" id="page-1" />
      <inkscape:page x="100" y="0" width="200" height="200" id="page-1" />
      <inkscape:page x="320" y="0" width="200" height="200" id="dup" />
      <inkscape:page x="540" y="0" width="200" height="200" id="dup" />
    </sodipodi:namedview></svg>`;
    const pages = parseSvgPages(svg);
    expect(pages).toHaveLength(4);
    expect(pages[0].width).toBe(1);
    expect(pages[0].height).toBe(1);
    expect(new Set(pages.map((p) => p.id)).size).toBe(4);
    expect(pages[0].id).toBe(PAGE_1_ID);
  });

  it('reorderPage follows implicit Page 1 active selection when Page 1 is moved', () => {
    const doc = makeDoc({
      activePageId: undefined,
      pages: [{ id: 'pg-2', name: 'Page 2', x: 820, y: 0, width: 800, height: 600, background: '#ffffff' }],
    });
    const reordered = reorderPage(doc, PAGE_1_ID, 1);
    expect(reordered.activePageId).toBeDefined();
    expect(reordered.activePageId).not.toBe(PAGE_1_ID);
  });

  it('ENG-1/ENG-2: applyAutoMarkdown leaves math `2 * 3 * 4` untouched, handles 10k unclosed brackets in linear time, and remaps runs inside **bold** delimiters', () => {
    const math = applyAutoMarkdown('2 * 3 * 4');
    expect(math.changed).toBe(false);
    expect(math.text).toBe('2 * 3 * 4');

    const pathological = '['.repeat(90_000) + '~'.repeat(10_000);
    const t0 = performance.now();
    const res = applyAutoMarkdown(pathological);
    expect(res.changed).toBe(false);
    expect(performance.now() - t0).toBeLessThan(100);

    // URLs containing asterisks must not trigger italic parsing
    const urlWithStars = applyAutoMarkdown('See https://a.com/*x*/y for details');
    expect(urlWithStars.changed).toBe(false);
    expect(urlWithStars.text).toBe('See https://a.com/*x*/y for details');

    // Existing run spanning across the opening delimiter of **bold** remaps cleanly to 'bold'
    const mapped = applyAutoMarkdown('a **bold** b', {
      runs: [{ id: 'r1', start: 2, end: 10, italic: true }],
    });
    expect(mapped.changed).toBe(true);
    expect(mapped.text).toBe('a bold b');
    const r1 = mapped.patch.runs?.find((r) => r.id === 'r1');
    expect(r1).toEqual({ id: 'r1', start: 2, end: 6, italic: true });
  });

  it('ENG-3: buildPageLinkAnnots percent-encodes non-ASCII URIs and emits distinct /Rect per run.href', () => {
    const writer = new PdfWriter();
    const textLayer: TextLayer = {
      id: 't-links',
      name: 'Links',
      type: 'text',
      visible: true,
      opacity: 1,
      blend: 'normal',
      text: 'Alpha and Beta',
      x: 20,
      y: 40,
      width: 280,
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 400,
      color: '#000000',
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      locked: false,
      runs: [
        { id: 'r1', start: 0, end: 5, href: 'https://example.com/café' },
        { id: 'r2', start: 10, end: 14, href: 'https://example.com/beta' },
      ],
    };
    const doc = makeDoc({ layers: [textLayer] });
    const pageSpec = { id: PAGE_1_ID, name: 'Page 1', x: 0, y: 0, width: 800, height: 600, background: '#ffffff' };
    const ids = buildPageLinkAnnots(writer, doc, { page: pageSpec, pageObjId: 1, marginPt: 0, scalePt: 1 }, new Map([[PAGE_1_ID, 1]]));
    expect(ids).toHaveLength(2);
    const pdf = new TextDecoder().decode(writer.finish(1, 1, '0'.repeat(32)));
    expect(pdf).toContain('https://example.com/caf%C3%A9');
    const rects = [...pdf.matchAll(/\/Rect (\[[^\]]+\])/g)].map((m) => m[1]);
    expect(rects).toHaveLength(2);
    expect(rects[0]).not.toBe(rects[1]);
  });

  it('ENG-4: addPage, resizePage, movePage, and reorderPage ignore NaN/Infinity inputs safely', () => {
    const doc = makeDoc({
      pages: [{ id: 'pg-2', name: 'Page 2', x: 820, y: 0, width: 800, height: 600, background: '#ffffff' }],
    });
    const added = addPage(doc, { width: Number.NaN, height: Infinity, x: Number.NaN, y: -Infinity });
    expect(added.page.width).toBe(800);
    expect(added.page.height).toBe(600);
    expect(Number.isFinite(added.page.x)).toBe(true);
    expect(Number.isFinite(added.page.y)).toBe(true);

    expect(resizePage(doc, PAGE_1_ID, Number.NaN, 500)).toBe(doc);
    expect(movePage(doc, PAGE_1_ID, Number.NaN, 10)).toBe(doc);
    expect(reorderPage(doc, 'pg-2', Number.NaN)).toBe(doc);
  });

  it('ENG-5: extractDocumentOutline skips leading empty lines when extracting heading title', () => {
    const heading: TextLayer = {
      id: 'h-empty-first',
      name: 'Fallback Name',
      type: 'text',
      visible: true,
      opacity: 1,
      blend: 'normal',
      text: '\n   \nActual Heading\nBody',
      headingLevel: 2,
      x: 10,
      y: 10,
      width: 200,
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 700,
      color: '#000000',
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
      locked: false,
    };
    const outline = extractDocumentOutline(makeDoc({ layers: [heading] }));
    expect(outline).toHaveLength(1);
    expect(outline[0].title).toBe('Actual Heading');
  });
});
