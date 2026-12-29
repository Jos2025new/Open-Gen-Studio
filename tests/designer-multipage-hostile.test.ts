import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error jsdom has no bundled @types in devDependencies
import { JSDOM } from 'jsdom';
import { resetStore } from './library-kits-final-fixtures';
import { getDoc, mutateDoc, newBlankDoc } from '../src/engine/design/actions';
import { createDoc, newRasterLayer, newVectorLayer } from '../src/engine/design/doc';
import { addPage, addPageAction } from '../src/engine/design/pageOps';
import { pagesBounds, pagesOf, PAGE_1_ID } from '../src/engine/design/pages';
import { docToSvg } from '../src/engine/design/export';
import { exportPlan } from '../src/engine/design/exportJob';
import { layoutText, textAscent } from '../src/engine/design/render';
import { importSvg } from '../src/engine/design/svgImport';
import { applyTemplateToPage, saveDocAsTemplate } from '../src/engine/libraryTemplate';
import { createLiveBoolean, releaseLiveBoolean, setLiveBooleanOp, updateLiveBooleanSource } from '../src/engine/design/liveBoolean';
import { objectPicks, setObjectPicks } from '../src/engine/design/objectSelection';
import { applyBuilder, builderModel, faceAt } from '../src/engine/design/shapeBuilder';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { drawDocInfinite } from '../src/engine/design/renderInfinite';
import { placeGuide } from '../src/engine/design/guides';
import { layerOfShapes } from '../src/engine/design/commandPicks';
import { bindSelectionGlobalColor, updateGlobalColor } from '../src/engine/design/globalColors';
import { applyColorMapToDocument, previewRecolorMap } from '../src/engine/design/paletteRecolor';
import { SnapSession } from '../src/engine/design/snapSession';
import { knifeCut, cutDocument } from '../src/engine/design/knifeCut';
import { cropCanvas, trimToContent } from '../src/engine/design/canvasSize';
import { groupAcrossLayers } from '../src/engine/design/groupAcross';
import { copyObjects, pasteObjects } from '../src/engine/design/objectClipboard';
import { newArtboardLike } from '../src/engine/design/docPages';
import { command, invoke } from '../src/engine/commands';
import { blobDb } from '../src/lib/idb';
import { setUi } from '../src/store/store';
import * as media from '../src/lib/media';
import type { FxLayer } from '../src/engine/fx/types';
import type { DesignDoc, VectorLayer, VectorShape } from '../src/engine/types';

function rect(id: string, x: number, y: number, w: number, h: number, fill: string, extra: Partial<VectorShape> = {}): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0, ...extra } as VectorShape;
}

/**
 * Reusable hostile multi-page document fixture:
 * - Page 1 shifted off (0,0) to (100, 50)
 * - Page 2 at (900, 50) with distinct background, vector shape, freehand stroke, and activePageId = Page 2
 */
function hostileMultiPageDoc(): DesignDoc {
  let doc = createDoc('Hostile', 400, 300, '#ffffff');
  doc = { ...doc, page1: { x: 100, y: 50, name: 'Cover' } };
  const added = addPage(doc, { name: 'Page 2', x: 900, y: 50, width: 500, height: 400, background: '#f5f0e6' });
  doc = added.doc;
  const v: VectorLayer = {
    ...newVectorLayer('Shapes'),
    shapes: [
      rect('p1-rect', 120, 70, 80, 80, '#224488'),
      rect('p2-rect', 950, 100, 120, 90, '#ee3344'),
    ],
    strokes: [
      { id: 'p2-stk', color: '#11aa55', size: 6, points: [[960, 220, 0.5], [1050, 260, 0.5]] } as never,
    ],
  };
  return { ...doc, layers: [v], activeLayerId: v.id, activePageId: added.page.id };
}

describe('Hostile multi-page fixture & Opus KISS P0/P1 invariants', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('1. docToSvg with viewport and exportOne(SVG) on active Page 2 never clip to (0,0,doc.width,doc.height)', async () => {
    const doc = hostileMultiPageDoc();
    const p2 = pagesOf(doc)[1];
    const svgViewport = await docToSvg(doc, { rasterHref: async () => null, layout: layoutText, ascent: textAscent }, {
      width: p2.width, height: p2.height, box: { x: p2.x, y: p2.y, w: p2.width, h: p2.height },
    });
    expect(svgViewport).not.toContain('<clipPath id="page"><rect width="400" height="300"/></clipPath>');
    expect(svgViewport).toContain(`viewBox="${p2.x} ${p2.y} ${p2.width} ${p2.height}"`);
    expect(svgViewport).toContain('#ee3344');

    // Exact ExportPanel path: exportPlan on active Page 2 with area='canvas' and format='svg'
    const files = await exportPlan(doc, {
      preset: 'custom', format: 'svg', area: 'canvas', size: 1, quality: 0.92,
      background: undefined, suffix: '', prefix: '',
    } as never, {}, { rasterHref: async () => null, layout: layoutText, ascent: textAscent });
    const panelSvg = await files[0].bytes.text();
    expect(panelSvg).not.toContain('<clipPath id="page"><rect width="400" height="300"/></clipPath>');
    expect(panelSvg).toContain('#ee3344');
    expect(panelSvg).toContain('#f5f0e6');
  });

  it('2. importSvg multi-page does not drop RasterItems on Page 2 outside Page 1 viewBox', async () => {
    const dom = new JSDOM('');
    const prevDP = globalThis.DOMParser;
    const prevXS = globalThis.XMLSerializer;
    (globalThis as unknown as { DOMParser: typeof DOMParser; XMLSerializer: typeof XMLSerializer }).DOMParser = dom.window.DOMParser;
    (globalThis as unknown as { XMLSerializer: typeof XMLSerializer }).XMLSerializer = dom.window.XMLSerializer;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
      xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="200" height="200" viewBox="0 0 200 200">
      <sodipodi:namedview id="nv">
        <inkscape:page id="p1" x="0" y="0" width="200" height="200"/>
        <inkscape:page id="p2" x="820" y="0" width="200" height="200"/>
      </sodipodi:namedview>
      <defs><path id="p2arc" d="M 860 60 L 980 60"/></defs>
      <text><textPath href="#p2arc">Page 2 Title</textPath></text>
    </svg>`;
    const seenBounds: Array<{ x?: number; y?: number; width: number; height: number }> = [];
    try {
      const res = await importSvg(svg, 'multi-ink', async (item, page) => {
        seenBounds.push(page);
        return { box: item.hint, canvas: { width: 10, height: 10 } as unknown as HTMLCanvasElement, engine: 'browser' };
      });
      expect('error' in res).toBe(false);
      if (!('error' in res)) {
        expect(res.report.rasterized).toBe(1);
        // The page bounds passed to the rasterizer must cover Page 2 (x + width >= 1020)
        expect((seenBounds[0].x ?? 0) + seenBounds[0].width).toBeGreaterThanOrEqual(1020);
      }
    } finally {
      (globalThis as unknown as { DOMParser: typeof DOMParser; XMLSerializer: typeof XMLSerializer }).DOMParser = prevDP;
      (globalThis as unknown as { XMLSerializer: typeof XMLSerializer }).XMLSerializer = prevXS;
    }
  });

  it('3. applyTemplateToPage preserves remapped pixelMask.id on vector layers (no broken mask / no orphan blob)', async () => {
    const tpl = newBlankDoc(sid, { label: 'MaskedTpl', width: 300, height: 300 });
    const mask = { ...newRasterLayer('Mask', { x: 0, y: 0, width: 300, height: 300 }, { width: 10, height: 10 }), id: 'mask-src-1', rev: 1 };
    const v: VectorLayer = {
      ...newVectorLayer('MaskedVec'),
      shapes: [rect('m1', 10, 10, 100, 100, '#336699')],
      pixelMask: mask,
    };
    await blobDb.set('raster:mask-src-1', new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'image/png' }));
    mutateDoc(sid, tpl.id, (d) => ({ ...d, layers: [v], activeLayerId: v.id }));
    const saved = await saveDocAsTemplate(sid, tpl.id, 'MaskedTpl');

    const target = newBlankDoc(sid, { label: 'Target', width: 300, height: 300 });
    await applyTemplateToPage(sid, target.id, PAGE_1_ID, saved.id);

    const after = getDoc(sid, target.id)!;
    const masked = after.layers.find((l): l is VectorLayer => l.type === 'vector' && !!l.pixelMask);
    expect(masked?.pixelMask).toBeTruthy();
    const stored = await blobDb.get(`raster:${masked!.pixelMask!.id}`);
    expect(stored).toBeDefined();
  });

  it('4. liveBoolean recompute and release preserve clipBy and clipInverted', () => {
    const a = rect('a', 0, 0, 50, 50, '#f00');
    const b = rect('b', 25, 0, 50, 50, '#0f0');
    const created = createLiveBoolean('union', [a, b]);
    expect(typeof created).not.toBe('string');
    const clipped: VectorShape = { ...(created as VectorShape), clipBy: 'mask-1', clipInverted: true };

    const moved = updateLiveBooleanSource(clipped, 'b', { x: 30 }) as VectorShape;
    expect(moved.clipBy).toBe('mask-1');
    expect(moved.clipInverted).toBe(true);

    const switched = setLiveBooleanOp(clipped, 'subtract') as VectorShape;
    expect(switched.clipBy).toBe('mask-1');
    expect(switched.clipInverted).toBe(true);

    const released = releaseLiveBoolean(clipped);
    expect(released.every((s) => s.clipBy === 'mask-1' && s.clipInverted === true)).toBe(true);
  });

  it('5. Shape Builder replaceAcross preserves untouched shapes in their original owner layer picks', () => {
    const doc = newBlankDoc(sid, { label: 'SBOwner', width: 400, height: 400 });
    const l1 = newVectorLayer('L1');
    l1.shapes = [rect('s1', 10, 10, 30, 30, '#f00'), rect('s2', 100, 10, 60, 60, '#0f0')];
    const l2 = newVectorLayer('L2');
    l2.shapes = [rect('s3', 130, 10, 60, 60, '#00f')];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [l1, l2], activeLayerId: l2.id }));

    const cur = getDoc(sid, doc.id)!;
    setObjectPicks(doc.id, [{ layerId: l1.id, ids: ['s1', 's2'] }, { layerId: l2.id, ids: ['s3'] }]);
    const set = builderSet(cur, objectPicks(doc.id), true)!;
    const model = builderModel(set.shapes);
    expect(model?.faces).toBeTruthy();
    const f = faceAt(model!, [145, 35]);
    expect(f).toBeGreaterThanOrEqual(0);
    expect(applyBuilder(sid, doc.id, set.ids, [f], 'merge', f)).toBe(true);

    const nextDoc = getDoc(sid, doc.id)!;
    const nextSet = builderSet(nextDoc, objectPicks(doc.id), true);
    expect(nextSet?.ids).toContain('s1');
  });

  it('6. drawDocInfinite FX pads clip-FX box before viewport clip so shadows/blur at viewport edge are not sliced', () => {
    let doc = createDoc('FXEdge', 800, 600, '#ffffff');
    const v = newVectorLayer('Box');
    v.shapes = [rect('b1', -40, 20, 100, 100, '#ff0000')];
    const fx: FxLayer = {
      id: 'fx1', name: 'Blur', type: 'fx', group: 'filter', visible: true, locked: false, opacity: 1, blend: 'normal',
      scope: 'layer',
      ops: [{ id: 'op1', kind: 'blur', enabled: true, params: { amount: 20 } }],
    };
    doc = { ...doc, layers: [v, fx] };

    const drawImages: Array<[number, number, number, number]> = [];
    const ctx = {
      canvas: { width: 800, height: 600 },
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
      drawImage: (_img: unknown, x = 0, y = 0, w = 0, h = 0) => { drawImages.push([x, y, w, h]); },
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const fakeCtx = (el: { width: number; height: number }) => ({
      canvas: el,
      save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), fillRect: vi.fn(),
      drawImage: (_img: unknown, x = 0, y = 0, w = 0, h = 0) => { drawImages.push([x, y, w, h]); },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData: vi.fn(),
      filter: 'none', globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000',
    });
    const createSpy = vi.spyOn(media, 'createCanvas').mockImplementation((w: number, h: number) => {
      const el = { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)), getContext: () => fakeCtx(el) };
      return el as unknown as HTMLCanvasElement;
    });

    try {
      drawDocInfinite(ctx, doc, {
        drawLayer: vi.fn(),
        layerBox: () => ({ x: -40, y: 20, w: 100, h: 100 }),
      }, { viewport: { x: 0, y: 0, w: 800, h: 600 } });
      // The FX offscreen image must extend left of x=0 to include source pixels contributing to the blur at x=0
      expect(drawImages.some(([x]) => x < 0)).toBe(true);
    } finally {
      createSpy.mockRestore();
    }
  });

  it('7. Engine contracts: guidesLocked blocks moving existing guides, shape.locked/hidden respected, globalColors still updates locked shapes', () => {
    const doc = newBlankDoc(sid, { label: 'Contracts', width: 400, height: 400 });
    mutateDoc(sid, doc.id, (d) => ({ ...d, guides: { x: [50], y: [] } }));
    setUi({ lockGuides: true });

    // Moving an existing guide (index !== undefined) is blocked while guides are locked
    placeGuide(sid, doc.id, 'x', 200, 0);
    expect(getDoc(sid, doc.id)?.guides?.x).toEqual([50]);
    // Creating a new guide (index === undefined) is allowed per Illustrator/Inkscape
    placeGuide(sid, doc.id, 'x', 120);
    expect(getDoc(sid, doc.id)?.guides?.x).toEqual([50, 120]);
    setUi({ lockGuides: false });

    // shape.locked & shape.hidden rejected by layerOfShapes and skipped by bindSelectionGlobalColor & paletteRecolor
    const v: VectorLayer = {
      ...newVectorLayer('V'),
      shapes: [
        rect('lk', 0, 0, 40, 40, '#112233', { locked: true, fillToken: { kit: 'doc-global', token: 'gc1', value: '#112233' } as never }),
        rect('hd', 50, 0, 40, 40, '#445566', { hidden: true }),
      ],
    };
    const docWithGc: DesignDoc = { ...hostileMultiPageDoc(), globalColors: [{ id: 'gc1', name: 'Primary', value: '#112233' }], layers: [v] };
    expect(typeof layerOfShapes(docWithGc, ['lk'])).toBe('string');
    expect(typeof layerOfShapes(docWithGc, ['hd'])).toBe('string');

    const bound = bindSelectionGlobalColor(docWithGc, [{ layerId: v.id, ids: ['lk', 'hd'] }], 'gc1', 'fill');
    expect((bound.layers[0] as VectorLayer).shapes[0].fill).toBe('#112233');
    expect((bound.layers[0] as VectorLayer).shapes[1].fill).toBe('#445566');

    // Updating a global color value STILL propagates to locked shapes (Illustrator/Figma swatch contract)
    const updatedGc = updateGlobalColor(docWithGc, 'gc1', '#ff00aa');
    expect((updatedGc.layers[0] as VectorLayer).shapes[0].fill).toBe('#ff00aa');

    // paletteRecolor ignores locked/hidden shapes AND includes layer.strokes + Page 2 background
    const multiDoc = hostileMultiPageDoc();
    const preview = previewRecolorMap(multiDoc, ['#0000ff']);
    expect(preview.map((r) => r.from)).toEqual(expect.arrayContaining(['#11aa55', '#f5f0e6']));

    // applyColorMapToDocument recolors strokes and Page 2 background
    const doc2 = newBlankDoc(sid, { label: 'RecolorMulti', width: 400, height: 300 });
    const p2 = addPageAction(sid, doc2.id, { x: 500, y: 0, width: 400, height: 300, background: '#f5f0e6' })!;
    const lv = newVectorLayer('Stk');
    lv.strokes = [{ id: 'st1', color: '#11aa55', size: 4, points: [[10, 10, 0.5], [40, 40, 0.5]] } as never];
    mutateDoc(sid, doc2.id, (d) => ({ ...d, layers: [lv] }));
    const changed = applyColorMapToDocument(sid, doc2.id, [
      { from: '#11aa55', to: '#0000ff' },
      { from: '#f5f0e6', to: '#222222' },
    ]);
    expect(changed).toBe(2);
    const afterRecolor = getDoc(sid, doc2.id)!;
    expect((afterRecolor.layers[0] as VectorLayer).strokes?.[0].color).toBe('#0000ff');
    expect(pagesOf(afterRecolor).find((p) => p.id === p2.id)?.background).toBe('#222222');
  });

  it('8. designer.shape.invert_clip does not mutate objectPicks when validation fails across multiple layers', () => {
    const doc = newBlankDoc(sid, { label: 'ClipInv', width: 400, height: 400 });
    const l1 = newVectorLayer('L1');
    l1.shapes = [rect('c1', 0, 0, 50, 50, '#000', { isClip: true })];
    const l2 = newVectorLayer('L2');
    l2.shapes = [rect('c2', 10, 10, 20, 20, '#f00', { clipBy: 'c1' })];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [l1, l2] }));

    setObjectPicks(doc.id, [{ layerId: l1.id, ids: ['c1'] }]);
    expect(() => invoke(command('designer.shape.invert_clip')!, { shapes: ['c1', 'c2'] }, { session: sid, doc: doc.id })).toThrow();
    expect(objectPicks(doc.id)).toEqual([{ layerId: l1.id, ids: ['c1'] }]);
  });

  it('9. SnapSession does not starve layer snap targets under 10 pages × 2 layoutGrids', () => {
    let doc = createDoc('SnapMany', 400, 400, '#fff');
    for (let i = 1; i < 10; i++) doc = addPage(doc, { x: i * 500, y: 0, width: 400, height: 400 }).doc;
    const moving = newVectorLayer('Moving');
    moving.shapes = [rect('m1', 0, 0, 20, 20, '#000')];
    const target = newVectorLayer('Target');
    target.shapes = [rect('t1', 137, 137, 20, 20, '#000')];
    doc = {
      ...doc,
      layoutGrids: [
        { id: 'g1', kind: 'columns', count: 12, gutter: 10, margin: 10, visible: true },
        { id: 'g2', kind: 'rows', count: 6, gutter: 10, margin: 10, visible: true },
      ],
      layers: [moving, target],
    };
    const session = new SnapSession(doc, moving.id, { on: true, page: true, layers: true, guides: true }, 1, { x0: 0, y0: 0, x1: 800, y1: 600 });
    expect(session.targets().xs).toContain(137);
  });

  it('10. knifeCut preserves explicit picks on untouched layers', () => {
    const doc = newBlankDoc(sid, { label: 'KnifePicks', width: 400, height: 400 });
    const l1 = newVectorLayer('L1');
    l1.shapes = [rect('r1', 0, 0, 100, 100, '#f00')];
    const l2 = newVectorLayer('L2');
    l2.shapes = [rect('r2', 220, 0, 100, 100, '#0f0')];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [l1, l2], activeLayerId: l1.id }));
    setObjectPicks(doc.id, [{ layerId: l1.id, ids: ['r1'] }, { layerId: l2.id, ids: ['r2'] }]);

    expect(knifeCut(sid, doc.id, [[50, -10], [50, 120]])).toBe(1);
    expect(objectPicks(doc.id).find((p) => p.layerId === l2.id)?.ids).toEqual(['r2']);
  });

  it('11. pagesBounds covers hostile multi-page document (Page 1 shifted + Page 2)', () => {
    const doc = hostileMultiPageDoc();
    const b = pagesBounds(doc);
    expect(b).toEqual({ x: 100, y: 50, w: 1300, h: 400 });
  });

  it('12. cropCanvas, trimToContent and cutDocument refuse multi-page documents instead of corrupting page coordinates', async () => {
    const doc = newBlankDoc(sid, { label: 'MultiGuard', width: 400, height: 300 });
    addPageAction(sid, doc.id, { x: 450, y: 0, width: 400, height: 300 });
    expect(cropCanvas(sid, doc.id, { x: 10, y: 10, width: 100, height: 100 })).toMatch(/single-page/i);
    expect(trimToContent(sid, doc.id)).toMatch(/multi-page/i);
    expect(await cutDocument(sid, doc.id, 'x', 200)).toMatch(/single-page/i);
  });

  it('13. groupAcrossLayers tidies dangling clipBy/isClip when moving clipped shapes across layers', () => {
    const l1 = newVectorLayer('L1');
    l1.shapes = [
      rect('clip1', 0, 0, 100, 100, '#000', { isClip: true }),
      rect('child1', 10, 10, 50, 50, '#f00', { clipBy: 'clip1' }),
    ];
    const l2 = newVectorLayer('L2');
    l2.shapes = [rect('other', 200, 0, 50, 50, '#0f0')];
    const doc = { ...createDoc('GClip', 400, 400, '#fff'), layers: [l1, l2], activeLayerId: l2.id };
    const res = groupAcrossLayers(doc, [{ layerId: l1.id, ids: ['child1'] }, { layerId: l2.id, ids: ['other'] }], 'Group');
    expect(res && 'doc' in res).toBe(true);
    if (res && 'doc' in res) {
      const nextL1 = res.doc.layers.find((l) => l.id === l1.id) as VectorLayer;
      const nextL2 = res.doc.layers.find((l) => l.id === l2.id) as VectorLayer;
      expect(nextL1.shapes[0].isClip).toBeFalsy();
      expect(nextL2.shapes.find((s) => s.id === 'child1')?.clipBy).toBeUndefined();
    }
  });

  it('14. copyObjects/pasteObjects shifts fillGradient and liveBoolean.sources via translateShape, and newArtboardLike uses activePageOf', () => {
    const doc = newBlankDoc(sid, { label: 'ClipShift', width: 400, height: 300 });
    const p2 = addPageAction(sid, doc.id, { x: 500, y: 0, width: 700, height: 500, background: '#123456' })!;
    const a = rect('la', 10, 10, 50, 50, '#f00', { fillGradient: { kind: 'linear', x1: 10, y1: 10, x2: 60, y2: 10, stops: [{ offset: 0, color: '#f00', alpha: 1 }, { offset: 1, color: '#00f', alpha: 1 }] } });
    const b = rect('lb', 30, 10, 50, 50, '#0f0');
    const lb = createLiveBoolean('union', [a, b]) as VectorShape;
    const vl = newVectorLayer('V');
    vl.shapes = [{ ...lb, fillGradient: a.fillGradient }];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [vl], activeLayerId: vl.id, activePageId: p2.id }));

    setObjectPicks(doc.id, [{ layerId: vl.id, ids: [lb.id] }]);
    expect(copyObjects(sid, doc.id)).toBeTruthy();
    const pastedIds = pasteObjects(sid, doc.id);
    expect(pastedIds?.length).toBe(1);
    const pasted = (getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes.find((s) => s.id === pastedIds![0])!;
    expect((pasted.fillGradient as { x1: number }).x1).toBe(22); // shifted by PASTE_NUDGE (+12)
    expect(pasted.liveBoolean?.sources[0].x).toBe(22); // shifted by PASTE_NUDGE (+12)

    const created = newArtboardLike(sid, doc.id)!;
    expect(created.width).toBe(700);
    expect(created.height).toBe(500);
    expect(created.background).toBe('#123456');
  });

  it('15. exportPlan on active Page 2 respects explicit transparent (null) and custom background overrides', async () => {
    const doc = hostileMultiPageDoc();
    const deps = { rasterHref: async () => null, layout: layoutText, ascent: textAscent };

    const transparentFiles = await exportPlan(doc, {
      preset: 'custom', format: 'svg', area: 'canvas', size: 1, quality: 0.92,
      background: null, suffix: '', prefix: '',
    } as never, {}, deps);
    const transparentSvg = await transparentFiles[0].bytes.text();
    expect(transparentSvg).not.toContain('#f5f0e6');
    expect(transparentSvg).toContain('#ee3344');

    const customFiles = await exportPlan(doc, {
      preset: 'custom', format: 'svg', area: 'canvas', size: 1, quality: 0.92,
      background: '#112233', suffix: '', prefix: '',
    } as never, {}, deps);
    const customSvg = await customFiles[0].bytes.text();
    expect(customSvg).toContain('#112233');
    expect(customSvg).not.toContain('#f5f0e6');
  });
});
