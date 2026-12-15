// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc, undoDoc } from '../src/engine/design/docActions';
import { addEmptyLayer, ensurePaintLayer } from '../src/engine/design/actions';
import { resizeCanvas } from '../src/engine/design/canvasSize';
import { copyDocImage } from '../src/engine/design/docPages';
import { addPageAction, arrangePagesAction, selectPageAction } from '../src/engine/design/pageOps';
import { activePageOf, pageAtPoint, pagesOf } from '../src/engine/design/pages';
import * as libraryVersions from '../src/engine/libraryVersions';
import { applyTemplateToPage } from '../src/engine/libraryTemplate';
import { builderSet } from '../src/engine/design/shapeBuilderSet';
import { sanitizeUi } from '../src/store/persistUi';
import * as pagesExport from '../src/engine/design/pagesExport';
import * as exportDesign from '../src/engine/design/exportDesign';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { DEFAULT_TEXT_STYLE } from '../src/engine/storeBindings';
import { hasVisibleContentInBox, emptyPageNotice, parseColor, readableTextColor } from '../src/engine/design/exportContrast';
import { DocPageActions } from '../src/components/designer/DocPageActions';
import { PagesStrip } from '../src/components/designer/PagesStrip';
import { ObjectMenuItems } from '../src/components/designer/ObjectContextMenu';
import { ExportPanel } from '../src/components/designer/ExportPanel';
import { text as textTool } from '../src/components/designer/tools/text';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

function seedSession(bg: string | null = '#ffffff') {
  const sid = 'sess-ui4';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI4', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
  });
  const doc = createDoc('Design 1', 1080, 1080, bg);
  const v = newVectorLayer('Shapes 1', [
    { type: 'rect', x: 100, y: 100, w: 200, h: 150, fill: '#3b82f6', stroke: '#000000', strokeWidth: 2, radius: 0 },
  ]);
  doc.layers = [v];
  doc.activeLayerId = v.id;
  addDoc(sid, doc);
  return { sid, docId: doc.id, layerId: v.id, shapeId: v.shapes[0].id };
}

describe('4 UI bugs from 2026-12-14 captures (real UI paths + audit hardening)', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (root) act(() => root!.unmount());
    root = null;
    host?.remove();
    host = null;
  });

  it('Bug 1: page "…" menu deletes active page with undo (never doc), copies active page, and PagesStrip shows all pages', async () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const doc = getDoc(sid, docId)!;
    expect(pagesOf(doc)).toHaveLength(2);

    // Copy page as PNG must target active Page 2, not hardcoded Page 1
    const singleSpy = vi.spyOn(pagesExport, 'exportSinglePage').mockResolvedValue({
      name: 'Design-1-Page-2.png', mime: 'image/png', bytes: new Blob(['png'], { type: 'image/png' }), pageId: p2.id,
    });
    const writeClip = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', class { constructor(public items: Record<string, Blob>) {} });
    Object.defineProperty(navigator, 'clipboard', { value: { write: writeClip }, configurable: true });
    await copyDocImage(sid, docId);
    expect(singleSpy).toHaveBeenCalledWith(expect.anything(), p2.id, { format: 'png' });
    expect(writeClip).toHaveBeenCalledTimes(1);

    const el = mount(createElement('div', null,
      createElement(DocPageActions, {
        sessionId: sid, doc, view: { x: 100, y: 100, zoom: 0.5 }, size: { w: 1200, h: 800 },
      }),
      createElement(PagesStrip, { sessionId: sid, doc }),
    ));
    expect(el.textContent).toContain('Page 1');
    expect(el.textContent).toContain('Page 2');

    const menuBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Page actions"]')!;
    expect(menuBtn).toBeTruthy();
    act(() => { menuBtn.click(); });

    const items = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(items.some((b) => /save as template/i.test(b.textContent ?? ''))).toBe(false);
    const delItem = items.find((b) => /delete page/i.test(b.textContent ?? ''));
    expect(delItem).toBeTruthy();
    act(() => { delItem!.click(); });

    const after = getDoc(sid, docId);
    expect(after).toBeDefined();
    expect(pagesOf(after!)).toHaveLength(1);
    expect(useStore.getState().sessions[sid].trashedDocs ?? []).toHaveLength(0);

    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);
  });

  it('Bug 2: new text is dark on white paper and flips light on dark gray or transparent default pages', () => {
    const rgb = parseColor(DEFAULT_TEXT_STYLE.color)!;
    expect((rgb[0] + rgb[1] + rgb[2]) / 3).toBeLessThan(80);
    expect(readableTextColor('#141418', null)).toBe('#f4f4f6');
    expect(readableTextColor('#141418', '#383840')).toBe('#f4f4f6');
    expect(readableTextColor('#ffffff', '#ffffff')).toBe('#141418');

    const { sid, docId } = seedSession('#ffffff');
    const whiteDoc = getDoc(sid, docId)!;
    let idWhite: string | null = null;
    textTool.down({
      state: { sessionId: sid, doc: whiteDoc, setEditingText: (id: string) => { idWhite = id; }, textStyle: DEFAULT_TEXT_STYLE },
      current: whiteDoc,
      p: { x: 400, y: 400 },
    } as never);
    const tWhite = getDoc(sid, docId)!.layers.find((l) => l.id === idWhite);
    expect(tWhite?.type).toBe('text');
    if (tWhite?.type === 'text') expect(tWhite.color).toBe('#141418');

    const transparentDoc = createDoc('Transparent', 800, 600, null);
    addDoc(sid, transparentDoc);
    let idTrans: string | null = null;
    textTool.down({
      state: { sessionId: sid, doc: transparentDoc, setEditingText: (id: string) => { idTrans = id; }, textStyle: DEFAULT_TEXT_STYLE },
      current: transparentDoc,
      p: { x: 200, y: 200 },
    } as never);
    const tTrans = getDoc(sid, transparentDoc.id)!.layers.find((l) => l.id === idTrans);
    expect(tTrans?.type).toBe('text');
    if (tTrans?.type === 'text') expect(tTrans.color).toBe('#f4f4f6');

    const emptyTextId = addEmptyLayer(sid, transparentDoc.id, 'text');
    const tLayer = getDoc(sid, transparentDoc.id)!.layers.find((l) => l.id === emptyTextId);
    expect(tLayer?.type).toBe('text');
    if (tLayer?.type === 'text') expect(tLayer.color).toBe('#f4f4f6');
  });

  it('Bug 3: empty active page ignores clip-only/0-opacity/empty-text and ExportPanel renders empty-page warning in DOM', async () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const ghostVec = newVectorLayer('Ghosts', [
      { type: 'rect', x: p2.x + 50, y: 50, w: 100, h: 100, fill: '#000', stroke: null, strokeWidth: 0, radius: 0, isClip: true },
    ]);
    const zeroOp = newVectorLayer('ZeroOp', [
      { type: 'rect', x: p2.x + 50, y: 50, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    zeroOp.opacity = 0;
    const blankTxt = newTextLayer('BlankTxt', '   ', { x: p2.x + 50, y: 50, width: 0 }, DEFAULT_TEXT_STYLE);
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, ghostVec, zeroOp, blankTxt] }));
    const doc = getDoc(sid, docId)!;

    expect(hasVisibleContentInBox(doc, { x: 0, y: 0, w: 1080, h: 1080 })).toBe(true);
    expect(hasVisibleContentInBox(doc, { x: p2.x, y: p2.y, w: p2.width, h: p2.height })).toBe(false);
    expect(emptyPageNotice(p2.name, false)).not.toMatch(/All pages/i);

    vi.spyOn(exportDesign, 'prepareDesignPreview').mockResolvedValue(document.createElement('canvas'));
    const el = mount(createElement(ExportPanel, { sessionId: sid, doc }));
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(el.textContent).toMatch(/"Page 2" is empty/i);
    expect(el.textContent).not.toMatch(/white on a white/i);
  });

  it('Bug 4: ObjectMenuItems groups <= 9 top-level items, disables empty Clipping, and keeps Fade mask', () => {
    const { sid, docId, layerId, shapeId } = seedSession();
    const v2 = newVectorLayer('Shapes 2', [
      { type: 'rect', x: 350, y: 100, w: 120, h: 120, fill: '#ef4444', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, v2] }));
    const doc = getDoc(sid, docId)!;
    setObjectPicks(docId, [{ layerId, ids: [shapeId] }]);

    const el = mount(createElement('div', { role: 'menu' },
      createElement(ObjectMenuItems, {
        sessionId: sid, doc, subLeft: false, run: (fn: () => void) => fn(),
      }),
    ));
    const topLevelItems = Array.from(el.children[0].children).filter((c) => c.tagName !== 'HR');
    expect(topLevelItems.length).toBeLessThanOrEqual(9);
    expect(topLevelItems.length).toBeGreaterThanOrEqual(5);

    // Open Combine & Mask on 1-layer pick: Fade mask must be present
    const combineBtn1 = Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
      .find((b) => /Combine & Mask/i.test(b.textContent ?? ''))!;
    expect(combineBtn1).toBeTruthy();
    act(() => { combineBtn1.click(); });
    expect(el.textContent).toContain('Fade mask');

    // 2 shapes across 2 layers (fresh mount): Clipping trigger inside Combine & Mask must be disabled (no keyboard trap)
    act(() => { root!.unmount(); });
    root = null;
    host?.remove();
    host = null;
    setObjectPicks(docId, [{ layerId, ids: [shapeId] }, { layerId: v2.id, ids: [v2.shapes[0].id] }]);
    const el2 = mount(createElement('div', { role: 'menu' },
      createElement(ObjectMenuItems, {
        sessionId: sid, doc, subLeft: false, run: (fn: () => void) => fn(),
      }),
    ));
    const combineBtn2 = Array.from(el2.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
      .find((b) => /Combine & Mask/i.test(b.textContent ?? ''))!;
    act(() => { combineBtn2.click(); });
    const clippingBtn = Array.from(el2.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
      .find((b) => /Clipping/i.test(b.textContent ?? ''));
    expect(clippingBtn).toBeTruthy();
    expect(clippingBtn!.disabled).toBe(true);
  });

  it('Page polish: Size/Preset submenu resizes active page (with undo) and Fit page ignores other pages', () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const doc = getDoc(sid, docId)!;

    // Fit page to content on empty Page 2 must NOT move Page 2 onto Page 1's shape
    const el = mount(createElement(DocPageActions, {
      sessionId: sid, doc, view: { x: 100, y: 100, zoom: 0.5 }, size: { w: 1200, h: 800 },
    }));
    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Page actions"]')!.click(); });
    const fitBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((b) => /fit page to content/i.test(b.textContent ?? ''))!;
    act(() => { fitBtn.click(); });
    const p2AfterFit = pagesOf(getDoc(sid, docId)!).find((p) => p.id === p2.id)!;
    expect(p2AfterFit.x).toBe(p2.x);
    expect(p2AfterFit.y).toBe(p2.y);

    // Customize page via Size, preset & template… -> apply a preset (1 undo step)
    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Page actions"]')!.click(); });
    const sizeBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((b) => /size, preset/i.test(b.textContent ?? ''))!;
    expect(sizeBtn).toBeTruthy();
    act(() => { sizeBtn.click(); });
    const storyBtn = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
      .find((b) => /1080 × 1920/i.test(b.textContent ?? ''))!;
    expect(storyBtn).toBeTruthy();
    act(() => { storyBtn.click(); });

    const p2Resized = pagesOf(getDoc(sid, docId)!).find((p) => p.id === p2.id)!;
    expect(p2Resized.width).toBe(1080);
    expect(p2Resized.height).toBe(1920);
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!).find((p) => p.id === p2.id)!.height).toBe(1080);
  });

  it('Audit fixes: ensurePaintLayer off-page reuse, arrangePages atomicity/clips/bleed/no-op, builderSet isolation, multi-page resizeCanvas, stageBg persist', () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const p3 = addPageAction(sid, docId, { name: 'Page 3' })!;

    // Add a bleeding shape on Page 1 (extends -40px past left edge) + a clipping group (mask + clipped shape) on Page 1
    const bleedLayer = newVectorLayer('BleedAndClip', [
      { type: 'rect', x: -40, y: 100, w: 300, h: 120, fill: '#22c55e', stroke: null, strokeWidth: 0, radius: 0 },
      { type: 'rect', x: 500, y: 200, w: 200, h: 200, fill: '#000', stroke: null, strokeWidth: 0, radius: 0, isClip: true },
      { type: 'rect', x: 520, y: 220, w: 400, h: 160, fill: '#eab308', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    bleedLayer.shapes[2].clipBy = bleedLayer.shapes[1].id;
    mutateDoc(sid, docId, (d) => ({ ...d, layers: [...d.layers, bleedLayer] }), { record: false });

    // 1. multi-page resizeCanvas resizes active page without shifting Page 1 shapes
    const beforeShapeX = (getDoc(sid, docId)!.layers[0] as { shapes: Array<{ x: number }> }).shapes[0].x;
    expect(resizeCanvas(sid, docId, 800, 600, 'middle-center')).toBeNull();
    expect((getDoc(sid, docId)!.layers[0] as { shapes: Array<{ x: number }> }).shapes[0].x).toBe(beforeShapeX);

    // 2a. arrangePages('spreads') moves Page 1 cover to x = cover.width and carries bleeding shape + BOTH clip-group shapes together
    const p1Before = pagesOf(getDoc(sid, docId)!)[0];
    const p1YBefore = p1Before.y;
    arrangePagesAction(sid, docId, 'spreads', undefined, true);
    const pagesSpreads = pagesOf(getDoc(sid, docId)!);
    const coverDx = pagesSpreads[0].x - p1Before.x;
    expect(coverDx).toBe(p1Before.width);
    expect(pagesSpreads[1].y).toBeGreaterThanOrEqual(pagesSpreads[0].height + 72);
    const movedLayer = getDoc(sid, docId)!.layers.find((l) => l.id === bleedLayer.id) as typeof bleedLayer;
    expect((movedLayer.shapes[0] as { x: number }).x).toBe(-40 + coverDx);
    expect((movedLayer.shapes[1] as { x: number }).x).toBe(500 + coverDx);
    expect((movedLayer.shapes[2] as { x: number }).x).toBe(520 + coverDx);

    // Repeating same arrange is a no-op (no duplicate undo step)
    const revBeforeNoop = getDoc(sid, docId)!.updatedAt;
    arrangePagesAction(sid, docId, 'spreads', undefined, true);
    expect(getDoc(sid, docId)!.updatedAt).toBe(revBeforeNoop);

    // 1-step undo restores Page 1 and all its shapes
    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)[0].x).toBe(p1Before.x);
    expect(pagesOf(getDoc(sid, docId)!)[0].y).toBe(p1YBefore);
    const restoredLayer = getDoc(sid, docId)!.layers.find((l) => l.id === bleedLayer.id) as typeof bleedLayer;
    expect((restoredLayer.shapes[0] as { x: number }).x).toBe(-40);

    // 2b. arrangePages('grid', 24, false) moves page frames with >= 64px rowGap WITHOUT moving shapes
    arrangePagesAction(sid, docId, 'grid', undefined, false);
    const pagesGrid = pagesOf(getDoc(sid, docId)!);
    expect(pagesGrid[2].y).toBeGreaterThanOrEqual(pagesGrid[0].height + 64);
    const unmovedLayer = getDoc(sid, docId)!.layers.find((l) => l.id === bleedLayer.id) as typeof bleedLayer;
    expect((unmovedLayer.shapes[0] as { x: number }).x).toBe(-40);
    undoDoc(sid, docId);

    // 2c. pageAtPoint + selectPageAction activates clicked page immediately without polluting undo
    const hitP2 = pageAtPoint(getDoc(sid, docId)!, p2.x + 10, p2.y + 10);
    expect(hitP2?.id).toBe(p2.id);
    selectPageAction(sid, docId, hitP2!.id);
    expect(activePageOf(getDoc(sid, docId)!).id).toBe(p2.id);

    // 3. ensurePaintLayer: painting on Page 2 creates a Paint layer on Page 2; off-page strokes reuse it instead of spawning infinite layers
    const p2Now = pagesOf(getDoc(sid, docId)!)[1];
    const paintP2 = ensurePaintLayer(sid, docId, { x: p2Now.x + 50, y: p2Now.y + 50 });
    expect(paintP2).toBeTruthy();
    expect(paintP2!.x).toBe(p2Now.x);
    const countAfterP2 = getDoc(sid, docId)!.layers.length;
    const offPage = ensurePaintLayer(sid, docId, { x: -500, y: -500 });
    expect(offPage?.id).toBe(paintP2!.id);
    expect(getDoc(sid, docId)!.layers.length).toBe(countAfterP2);

    // 4. builderSet default (Knife) stays on active layer; crossLayerFallback=true (Shape Builder) picks editable shapes across layers on active page
    selectPageAction(sid, docId, pagesOf(getDoc(sid, docId)!)[0].id);
    const docNow = getDoc(sid, docId)!;
    expect(builderSet(docNow, [])).toBeNull();
    expect(builderSet(docNow, [], true)?.shapes.length).toBeGreaterThanOrEqual(1);

    // 5. persistUi sanitizes stageBg hex
    expect(sanitizeUi({ stageBg: '#32343a' }).stageBg).toBe('#32343a');
    expect(sanitizeUi({ stageBg: 'url(evil)' }).stageBg).toBeUndefined();
    expect(p3.id).toBeTruthy();
  });

  it('applyTemplateToPage applied twice creates unique layer/shape IDs, drops dangling groupId, and offsets to target page', async () => {
    const { sid, docId } = seedSession();
    const p1 = pagesOf(getDoc(sid, docId)!)[0];
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;

    const tplDoc = createDoc('Tpl', 800, 600, '#fef3c7');
    const tplVec = newVectorLayer('TplShapes', [
      { type: 'rect', x: 20, y: 30, w: 100, h: 80, fill: '#f97316', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    tplVec.groupId = 'stale-folder-id';
    const tplTxt = newTextLayer('TplText', 'Badge', { x: 40, y: 50, width: 0 }, DEFAULT_TEXT_STYLE);
    tplTxt.groupId = 'stale-folder-id';
    tplDoc.layers = [tplVec, tplTxt];

    useStore.setState({
      library: [{ id: 'sub-tpl', name: 'Card', kind: 'moodboard', template: true, versionId: 'ver-tpl' } as never],
    });
    vi.spyOn(libraryVersions, 'readKitVersion').mockResolvedValue({ doc: tplDoc } as never);
    vi.spyOn(libraryVersions, 'copyDocPixels').mockResolvedValue({ map: new Map() } as never);

    await applyTemplateToPage(sid, docId, p1.id, 'sub-tpl');
    await applyTemplateToPage(sid, docId, p2.id, 'sub-tpl');

    const finalDoc = getDoc(sid, docId)!;
    const layerIds = finalDoc.layers.map((l) => l.id);
    expect(new Set(layerIds).size).toBe(layerIds.length);
    const shapeIds = finalDoc.layers.flatMap((l) => (l.type === 'vector' ? l.shapes.map((s) => s.id) : []));
    expect(new Set(shapeIds).size).toBe(shapeIds.length);
    expect(finalDoc.layers.every((l) => l.groupId === undefined)).toBe(true);

    // Second application landed at Page 2's origin (p2.x + 20)
    const p2Vecs = finalDoc.layers.filter((l) => l.type === 'vector' && l.name === 'TplShapes');
    expect(p2Vecs).toHaveLength(2);
    const xs = p2Vecs.map((l) => (l.type === 'vector' ? (l.shapes[0] as { x: number }).x : -1)).sort((a, b) => a - b);
    expect(xs).toEqual([p1.x + 20, p2.x + 20]);

    // 1-step undo removes the Page 2 template application cleanly
    undoDoc(sid, docId);
    expect(getDoc(sid, docId)!.layers.filter((l) => l.name === 'TplShapes')).toHaveLength(1);
  });
});
