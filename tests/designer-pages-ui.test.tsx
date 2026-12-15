// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, deleteDoc, getDoc } from '../src/engine/design/docActions';
import { pagesOf } from '../src/engine/design/pages';
import { PagesStrip } from '../src/components/designer/PagesStrip';
import { DocumentChoices } from '../src/components/designer/DocumentPicker';
import { useStore } from '../src/store/store';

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

function seedUiSession() {
  const sid = 'sess-ui-lote9';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
  });
  const d1 = createDoc('Doc One', 800, 600, '#ffffff');
  d1.layers = [newVectorLayer('Shapes', [{ type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 }])];
  const d2 = createDoc('Doc Two', 1080, 1080, '#111111');
  addDoc(sid, d1);
  addDoc(sid, d2);
  return { sid, d1, d2 };
}

describe('UI Components: PagesStrip and DocumentChoices Trash', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    host?.remove();
    host = null;
  });

  it('adds a page and toggles view options in PagesStrip', () => {
    const { sid, d1 } = seedUiSession();
    const el = mount(createElement(PagesStrip, { sessionId: sid, doc: d1 }));

    const addBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Add page"]')!;
    expect(addBtn).toBeTruthy();
    act(() => { addBtn.click(); });
    const updated = getDoc(sid, d1.id)!;
    expect(pagesOf(updated)).toHaveLength(2);

    mount(createElement(PagesStrip, { sessionId: sid, doc: updated }));
    expect(useStore.getState().ui.clipViewToPages).toBeFalsy();
    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Clip view to pages"]')!.click(); });
    expect(useStore.getState().ui.clipViewToPages).toBe(true);

    act(() => { el.querySelector<HTMLButtonElement>('button[aria-label="Hide pages"]')!.click(); });
    expect(useStore.getState().ui.hidePages).toBe(true);
  });

  it('shows trashed documents in DocumentChoices and restores on click', () => {
    const { sid, d1, d2 } = seedUiSession();
    deleteDoc(sid, d2.id);

    const el = mount(createElement(DocumentChoices, { sessionId: sid, docs: [d1], active: d1 }));
    expect(el.textContent).toContain('Trash (1)');
    const restoreBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Restore Doc Two"]')!;
    expect(restoreBtn).toBeTruthy();
    act(() => { restoreBtn.click(); });
    expect(getDoc(sid, d2.id)?.name).toBe('Doc Two');
  });
});
