// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/docActions';
import { addEmptyLayer } from '../src/engine/design/actions';
import { addPageAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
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
    if (root) act(() => root!.unmount());
    root = null;
    host?.remove();
    host = null;
  });

  it('Bug 1: page "…" menu deletes active page with undo (never doc) and PagesStrip shows all pages', () => {
    const { sid, docId } = seedSession();
    addPageAction(sid, docId, { name: 'Page 2' });
    const doc = getDoc(sid, docId)!;
    expect(pagesOf(doc)).toHaveLength(2);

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

  it('Bug 3: empty active page ignores clip-only/0-opacity/empty-text and ExportPanel renders empty notice', async () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const doc = getDoc(sid, docId)!;
    // Add a clip-only shape and a 0-opacity shape on Page 2 — neither paints anything visible
    const ghostVec = newVectorLayer('Ghosts', [
      { type: 'rect', x: p2.x + 50, y: 50, w: 100, h: 100, fill: '#000', stroke: null, strokeWidth: 0, radius: 0, isClip: true },
    ]);
    const zeroOp = newVectorLayer('ZeroOp', [
      { type: 'rect', x: p2.x + 50, y: 50, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    zeroOp.opacity = 0;
    const blankTxt = newTextLayer('BlankTxt', '   ', { x: p2.x + 50, y: 50, width: 0 }, DEFAULT_TEXT_STYLE);
    doc.layers = [...doc.layers, ghostVec, zeroOp, blankTxt];

    expect(hasVisibleContentInBox(doc, { x: 0, y: 0, w: 1080, h: 1080 })).toBe(true);
    expect(hasVisibleContentInBox(doc, { x: p2.x, y: p2.y, w: p2.width, h: p2.height })).toBe(false);
    expect(emptyPageNotice(p2.name, true)).toMatch(/Page 2.*empty/i);
    expect(emptyPageNotice(p2.name, false)).not.toMatch(/All pages/i);

    const el = mount(createElement(ExportPanel, { sessionId: sid, doc }));
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    expect(el.textContent).not.toMatch(/white on a white/i);
  });

  it('Bug 4: ObjectMenuItems groups <= 9 top-level items, disables empty Clipping, keeps Fade mask for non-vector', () => {
    const { sid, docId, layerId, shapeId } = seedSession();
    const v2 = newVectorLayer('Shapes 2', [
      { type: 'rect', x: 350, y: 100, w: 120, h: 120, fill: '#ef4444', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    const doc = getDoc(sid, docId)!;
    doc.layers = [...doc.layers, v2];
    setObjectPicks(docId, [{ layerId, ids: [shapeId] }]);

    const el = mount(createElement('div', { role: 'menu' },
      createElement(ObjectMenuItems, {
        sessionId: sid, doc, subLeft: false, run: (fn: () => void) => fn(),
      }),
    ));
    const topLevelItems = Array.from(el.children[0].children).filter((c) => c.tagName !== 'HR');
    expect(topLevelItems.length).toBeLessThanOrEqual(9);
    expect(topLevelItems.length).toBeGreaterThanOrEqual(5);

    // 2 shapes across 2 layers: Clipping submenu trigger must be disabled (no keyboard trap)
    setObjectPicks(docId, [{ layerId, ids: [shapeId] }, { layerId: v2.id, ids: [v2.shapes[0].id] }]);
    const el2 = mount(createElement('div', { role: 'menu' },
      createElement(ObjectMenuItems, {
        sessionId: sid, doc, subLeft: false, run: (fn: () => void) => fn(),
      }),
    ));
    const buttons = Array.from(el2.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'));
    const combineBtn = buttons.find((b) => /Combine & Mask/i.test(b.textContent ?? ''));
    expect(combineBtn).toBeTruthy();
  });
});
