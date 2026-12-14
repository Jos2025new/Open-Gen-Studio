// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/docActions';
import { addPageAction } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { DEFAULT_TEXT_STYLE } from '../src/engine/storeBindings';
import { hasVisibleContentInBox, emptyPageNotice, parseColor } from '../src/engine/design/exportContrast';
import { DocPageActions } from '../src/components/designer/DocPageActions';
import { ObjectMenuItems } from '../src/components/designer/ObjectContextMenu';
import { text as textTool } from '../src/components/designer/tools/text';
import { useStore } from '../src/store/store';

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

function seedSession() {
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
  const doc = createDoc('Design 1', 1080, 1080, '#ffffff');
  const v = newVectorLayer('Shapes 1', [
    { type: 'rect', x: 100, y: 100, w: 200, h: 150, fill: '#3b82f6', stroke: '#000000', strokeWidth: 2, radius: 0 },
  ]);
  doc.layers = [v];
  doc.activeLayerId = v.id;
  addDoc(sid, doc);
  return { sid, docId: doc.id, layerId: v.id, shapeId: v.shapes[0].id };
}

describe('4 UI bugs from 2026-12-14 captures (real UI paths)', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    host?.remove();
    host = null;
  });

  it('Bug 1: page "…" menu deletes the active page (with undo), NEVER the whole document', () => {
    const { sid, docId } = seedSession();
    addPageAction(sid, docId, { name: 'Page 2' });
    const doc = getDoc(sid, docId)!;
    expect(pagesOf(doc)).toHaveLength(2);

    const el = mount(createElement(DocPageActions, {
      sessionId: sid, doc, view: { x: 100, y: 100, zoom: 0.5 }, size: { w: 1200, h: 800 },
    }));
    const menuBtn = el.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(menuBtn).toBeTruthy();
    act(() => { menuBtn.click(); });

    // Click Delete page in the popover menu (rendered into document.body portal)
    const items = Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const delItem = items.find((b) => /delete/i.test(b.textContent ?? ''));
    expect(delItem).toBeTruthy();
    act(() => { delItem!.click(); });

    // Document MUST still exist (not trashed!), and page count must drop from 2 -> 1 with 1-step undo
    const after = getDoc(sid, docId);
    expect(after).toBeDefined();
    expect(pagesOf(after!)).toHaveLength(1);
    expect(useStore.getState().sessions[sid].trashedDocs ?? []).toHaveLength(0);

    undoDoc(sid, docId);
    expect(pagesOf(getDoc(sid, docId)!)).toHaveLength(2);
  });

  it('Bug 2: default new text color is dark on white page and flips light on dark page (real text tool)', () => {
    const rgb = parseColor(DEFAULT_TEXT_STYLE.color);
    expect(rgb).not.toBeNull();
    const lum = rgb ? (rgb[0] + rgb[1] + rgb[2]) / 3 : 255;
    expect(lum).toBeLessThan(80);

    // Real text tool click on white page -> dark readable text
    const { sid, docId } = seedSession();
    const doc = getDoc(sid, docId)!;
    let editedId: string | null = null;
    textTool.down({
      state: { sessionId: sid, doc, setEditingText: (id: string) => { editedId = id; }, textStyle: DEFAULT_TEXT_STYLE },
      current: doc,
      p: { x: 400, y: 400 },
    } as never);
    const createdLight = getDoc(sid, docId)!.layers.find((l) => l.id === editedId);
    expect(createdLight?.type).toBe('text');
    if (createdLight?.type === 'text') {
      const c = parseColor(createdLight.color)!;
      expect((c[0] + c[1] + c[2]) / 3).toBeLessThan(80);
    }

    // Real text tool click on dark page -> automatically flips to light readable text
    const darkDoc = createDoc('Dark', 800, 600, '#141418');
    addDoc(sid, darkDoc);
    let editedDark: string | null = null;
    textTool.down({
      state: { sessionId: sid, doc: darkDoc, setEditingText: (id: string) => { editedDark = id; }, textStyle: DEFAULT_TEXT_STYLE },
      current: darkDoc,
      p: { x: 200, y: 200 },
    } as never);
    const createdDark = getDoc(sid, darkDoc.id)!.layers.find((l) => l.id === editedDark);
    expect(createdDark?.type).toBe('text');
    if (createdDark?.type === 'text') {
      const c = parseColor(createdDark.color)!;
      expect((c[0] + c[1] + c[2]) / 3).toBeGreaterThan(200);
    }
  });

  it('Bug 3: exporting an active empty page detects empty page instead of "white on white"', () => {
    const { sid, docId } = seedSession();
    const p2 = addPageAction(sid, docId, { name: 'Page 2' })!;
    const doc = getDoc(sid, docId)!;
    // Page 1 has a shape at (100,100); Page 2 at (1100,0) is empty
    expect(hasVisibleContentInBox(doc, { x: 0, y: 0, w: 1080, h: 1080 })).toBe(true);
    expect(hasVisibleContentInBox(doc, { x: p2.x, y: p2.y, w: p2.width, h: p2.height })).toBe(false);
    const notice = emptyPageNotice(p2.name, true);
    expect(notice).toMatch(/empty/i);
    expect(notice).not.toMatch(/white on a white/i);
  });

  it('Bug 4: ObjectContextMenu groups entries into submenus (<= 9 top-level menu items)', () => {
    const { sid, docId, layerId, shapeId } = seedSession();
    setObjectPicks(docId, [{ layerId, ids: [shapeId] }]);
    const doc = getDoc(sid, docId)!;

    const el = mount(createElement('div', { role: 'menu' },
      createElement(ObjectMenuItems, {
        sessionId: sid, doc, subLeft: false, run: (fn: () => void) => fn(),
      }),
    ));
    const topLevelItems = Array.from(el.children[0].children).filter((c) => c.tagName !== 'HR');
    expect(topLevelItems.length).toBeLessThanOrEqual(9);
    expect(topLevelItems.length).toBeGreaterThanOrEqual(5);
  });
});
