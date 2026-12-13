// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer, shapeBox } from '../src/engine/design/doc';
import { docToSvg } from '../src/engine/design/export';
import { addPage } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { importSvg } from '../src/engine/design/svgImport';
import { newFxLayer, newFxOp } from '../src/engine/fx/fxCommands';
import type { VectorLayer } from '../src/engine/types';

const deps = { rasterHref: async () => null, layout: () => ({ lines: [], width: 0, lineHeightPx: 16 }), ascent: () => 12 };
const MM = 96 / 25.4;
async function imp(svg: string) {
  const r = await importSvg(svg, 'T', async () => null);
  if ('error' in r) throw new Error(r.error);
  return r.doc;
}

describe('SVG pages import: same viewBox→page matrix as the layers', () => {
  it('mm units: Inkscape pages scale with the layers', async () => {
    const doc = await imp(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="100mm" height="50mm" viewBox="0 0 100 50">
<sodipodi:namedview><inkscape:page x="0" y="0" width="100" height="50" id="p1"/><inkscape:page x="110" y="0" width="100" height="50" id="p2"/></sodipodi:namedview>
<rect x="120" y="10" width="20" height="20" fill="#f00"/></svg>`);
    const pages = pagesOf(doc);
    expect(pages[1].x).toBeCloseTo(110 * MM, 1);
    expect(pages[1].width).toBe(Math.round(100 * MM));
    const b = shapeBox((doc.layers[0] as VectorLayer).shapes[0])!;
    // The rect sits inside page 2, as in the file.
    expect(b.x).toBeGreaterThanOrEqual(pages[1].x);
    expect(b.x + b.w).toBeLessThanOrEqual(pages[1].x + pages[1].width);
  });

  it('round trip with a viewBox origin ≠ 0 (page 1 moved): shapes stay on their page', async () => {
    let d = createDoc('RT', 200, 100, null);
    d = addPage(d, { x: 300, y: 0 }).doc;
    d = { ...d, page1: { x: -100, y: 0 } } as typeof d;
    const p2 = pagesOf(d)[1];
    d.layers = [newVectorLayer('V', [{ type: 'rect', x: p2.x + 10, y: 10, w: 20, h: 20, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 }])];
    const svg = await docToSvg(d, deps);
    const back = await imp(svg);
    const bp = pagesOf(back), b = shapeBox((back.layers[0] as VectorLayer).shapes[0])!;
    expect(bp).toHaveLength(2);
    expect(b.x - bp[1].x).toBeCloseTo(10, 3);
    expect(bp[1].x - bp[0].x).toBeCloseTo(p2.x - pagesOf(d)[0].x, 3);
  });

  it("Illustrator's artboard rect is a page, not an object as well", async () => {
    const doc = await imp(`<!-- Generator: Adobe Illustrator 28.0.0, SVG Export Plug-In -->
<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
<rect id="Artboard_1" x="0" y="0" width="200" height="100" fill="#fff"/><rect x="10" y="10" width="20" height="20" fill="#f00"/></svg>`);
    expect(pagesOf(doc)).toHaveLength(1);
    const shapes = doc.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
    expect(shapes).toHaveLength(1);
  });
  it('a Figma or Sketch «Artboard» rect stays an object; an Illustrator one with a stroke too (R4 fix 7)', async () => {
    const figma = await imp(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">
<rect id="Artboard" x="0" y="0" width="200" height="100" fill="#fff"/><rect x="10" y="10" width="20" height="20" fill="#f00"/></svg>`);
    expect(pagesOf(figma)).toHaveLength(1);
    expect(figma.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []))).toHaveLength(2);
    const stroked = await imp(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="adobe:ns:meta/" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/" width="200" height="100" viewBox="0 0 200 100">
<rect id="Artboard_1" x="0" y="0" width="200" height="100" fill="#fff" stroke="#000" stroke-width="4"/><rect x="10" y="10" width="20" height="20" fill="#f00"/></svg>`);
    expect(stroked.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []))).toHaveLength(2);
  });
});

describe('multi-page SVG export', () => {
  it('the FX filter region covers every page and off-page objects are kept, as Inkscape saves them', async () => {
    let d = createDoc('FX', 200, 100, null);
    d = addPage(d, { x: 300, y: 0 }).doc;
    d.layers = [newVectorLayer('V', [{ type: 'rect', x: 310, y: 10, w: 20, h: 20, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 }]), newFxLayer('filter', { scope: 'below', ops: [newFxOp('blur', { radius: 3 })] })];
    const svg = await docToSvg(d, deps);
    const filter = svg.match(/<filter [^>]*>/)![0];
    expect(filter).toContain('width="500"');
    expect(svg).toMatch(/<clipPath id="page"><rect x="0" y="0" width="200" height="100"\/><rect x="300" y="0" width="200" height="100"\/><\/clipPath>/);
    expect(svg).not.toContain('<g clip-path="url(#page)">');
  });

  it('an object off every page survives the multi-page SVG (no silent loss)', async () => {
    let d = createDoc('Off', 200, 100, null);
    d = addPage(d, { x: 300, y: 0 }).doc;
    d.layers = [newVectorLayer('V', [{ type: 'rect', x: 900, y: 500, w: 20, h: 20, fill: '#0f0', stroke: null, strokeWidth: 0, radius: 0 }])];
    const svg = await docToSvg(d, deps);
    expect(svg).toContain('#0f0');
    expect(svg).not.toContain('<g clip-path="url(#page)">');
  });
});
