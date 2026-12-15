// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { docToSvg } from '../src/engine/design/export';
import { addPage } from '../src/engine/design/pageOps';
import { PAGE_1_ID, pagesOf } from '../src/engine/design/pages';
import { buildObjectsExportDoc, exportAllPages, exportSinglePage, syntheticExportDoc } from '../src/engine/design/pagesExport';
import { parseSvgPages } from '../src/engine/design/pagesSvg';
import { importSvg } from '../src/engine/design/svgImport';

describe('Pages export & SVG interop (Inkscape + Illustrator)', () => {
  it('builds temporary single-page export docs with/without background and unclamped object bounds', async () => {
    let doc = createDoc('Poster', 800, 600, '#ffffff');
    const added = addPage(doc, { name: 'Back', background: '#112233' });
    doc = added.doc;
    const offLayer = newVectorLayer('Off-page', [
      { type: 'rect', x: -200, y: 50, w: 150, h: 100, fill: '#ef4444', stroke: '#000000', strokeWidth: 10, radius: 0 },
    ]);
    doc.layers = [offLayer];

    // Single page export with and without background (SVG avoids DOM canvas encoding in Node)
    const p2WithBg = await exportSinglePage(doc, added.page.id, { format: 'svg', withBackground: true });
    const p2NoBg = await exportSinglePage(doc, added.page.id, { format: 'svg', withBackground: false });
    expect(p2WithBg.name).toBe('Poster-Back.svg');
    expect(await p2WithBg.bytes.text()).toContain('fill="#112233"');
    expect(await p2NoBg.bytes.text()).not.toContain('fill="#112233"');

    // All pages export produces one file per page
    const all = await exportAllPages(doc, { format: 'svg', withBackground: true });
    expect(all).toHaveLength(2);
    expect(all.map((f) => f.pageId)).toEqual([PAGE_1_ID, added.page.id]);

    // Object export ignores page boundaries completely and includes stroke width
    const objExp = buildObjectsExportDoc(doc, [{ layerId: offLayer.id, ids: [offLayer.shapes[0].id] }], null);
    expect(objExp).not.toBeNull();
    expect(objExp!.box.x).toBeLessThan(-200);
    expect(objExp!.box.w).toBeGreaterThan(150);
    expect(objExp!.doc.background).toBeNull();

    // Synthetic export doc never mutates source doc
    const syn = syntheticExportDoc(doc, { x: 820, y: 0, w: 800, h: 600 }, null);
    expect(syn.pages).toBeUndefined();
    expect(pagesOf(doc)).toHaveLength(2);
  });

  it('round-trips Inkscape <inkscape:page> elements through SVG export and import', async () => {
    let doc = createDoc('Deck', 1000, 700, '#ffffff');
    doc = addPage(doc, { name: 'Slide 2', background: '#f5f5f5' }).doc;
    doc = addPage(doc, { name: 'Slide 3', background: null }).doc;
    doc.layers = [
      newVectorLayer('Shapes', [{ type: 'rect', x: 50, y: 50, w: 100, h: 100, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 }]),
    ];

    const svg = await docToSvg(doc, { rasterHref: async () => null, layout: () => ({ lines: [], width: 0, lineHeightPx: 16 }), ascent: () => 12 });
    expect(svg).toContain('<sodipodi:namedview');
    expect(svg).toContain('<inkscape:page');
    expect(svg).toContain('inkscape:label="Slide 2"');
    expect(svg).toContain('inkscape:label="Slide 3"');

    const parsed = parseSvgPages(svg);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({ x: 0, y: 0, width: 1000, height: 700, name: 'Page 1' });
    expect(parsed[1]).toMatchObject({ x: 1020, y: 0, width: 1000, height: 700, name: 'Slide 2', background: '#f5f5f5' });
    expect(parsed[2]).toMatchObject({ x: 2040, y: 0, width: 1000, height: 700, name: 'Slide 3', background: null });

    const imported = await importSvg(svg, 'Deck Imported');
    expect('error' in imported).toBe(false);
    if (!('error' in imported)) {
      const impPages = pagesOf(imported.doc);
      expect(impPages).toHaveLength(3);
      expect(impPages[1].name).toBe('Slide 2');
      expect(impPages[2].x).toBe(2040);
    }
  });

  it('parses Illustrator artboard rects into pages', () => {
    const aiSvg = `<!-- Generator: Adobe Illustrator 28.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
    <svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800">
      <rect id="Artboard_1" data-name="Hero" x="0" y="0" width="800" height="800" fill="#ffffff"/>
      <rect id="Artboard_2" data-name="Mobile" x="850" y="0" width="375" height="800" fill="#111111"/>
    </svg>`;
    const pages = parseSvgPages(aiSvg);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ name: 'Hero', width: 800, height: 800, background: '#ffffff' });
    expect(pages[1]).toMatchObject({ name: 'Mobile', x: 850, width: 375, height: 800, background: '#111111' });
  });
});
