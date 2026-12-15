// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { DocPageActions } from '../src/components/designer/DocPageActions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc, trashedDocs } from '../src/engine/design/docActions';
import * as libraryVersions from '../src/engine/libraryVersions';
import { useStore } from '../src/store/store';
import type { VectorShape } from '../src/engine/types';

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

function seedSession() {
  const sid = 'sess-ui5-b1';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI5', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
    library: [],
    ui: { ...useStore.getState().ui, tool: 'select', editingPages: false },
  });
  return sid;
}

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string): VectorShape {
  return { id, type: 'rect', x, y, w, h, radius: 0, fill, stroke: null, strokeWidth: 0 };
}

function findBtn(label: RegExp): HTMLButtonElement {
  const all = Array.from(document.body.querySelectorAll('button'));
  const found = all.find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''));
  if (!found) throw new Error(`Button not found matching ${label}`);
  return found;
}

describe('UI5 Block 1 — UI confirmations (DocumentMenu Delete + DocPageActions Template)', () => {
  let sid: string;
  beforeEach(() => { sid = seedSession(); });
  afterEach(() => {
    vi.restoreAllMocks();
    if (root) { act(() => root!.unmount()); root = null; }
    if (host) { host.remove(); host = null; }
  });

  it('DocumentMenu separates Delete document from Duplicate and asks confirmation before trashing', () => {
    const doc = createDoc('My Poster', 600, 600, '#ffffff');
    addDoc(sid, doc);
    mount(createElement(DocumentMenu, { sessionId: sid, doc, busy: false, setBusy: () => undefined }));

    act(() => { findBtn(/Document menu/i).click(); });

    const dupBtn = findBtn(/Duplicate document/i);
    const delBtn = findBtn(/Delete document/i);
    expect(dupBtn.nextElementSibling?.tagName).toBe('HR');
    expect(delBtn.previousElementSibling?.tagName).toBe('HR');

    // Clicking Delete document must NOT trash immediately; it must show confirmation with Cancel
    act(() => { delBtn.click(); });
    expect(getDoc(sid, doc.id)).toBeDefined();
    expect(trashedDocs(sid)).toHaveLength(0);
    expect(document.body.textContent).toMatch(/Move “My Poster” to Trash/i);

    // Cancel keeps the document intact
    act(() => { findBtn(/^Cancel$/i).click(); });
    expect(getDoc(sid, doc.id)).toBeDefined();
    expect(trashedDocs(sid)).toHaveLength(0);

    // Re-trigger Delete and confirm -> moves to Trash
    act(() => { findBtn(/Delete document/i).click(); });
    act(() => { findBtn(/Move to Trash/i).click(); });
    expect(getDoc(sid, doc.id)).toBeUndefined();
    expect(trashedDocs(sid)).toHaveLength(1);
  });

  it('DocPageActions asks confirmation with object count before applying a template to a non-empty page, and Cancel does nothing', async () => {
    const tplDoc = createDoc('Hero Card', 500, 500, '#ffffff');
    const tl = newVectorLayer('Tpl');
    tl.shapes = [makeRect('t1', 20, 20, 80, 80, '#0088ff')];
    tplDoc.layers = [tl];
    tplDoc.activeLayerId = tl.id;

    useStore.setState({
      library: [{
        id: 'tpl-hero', name: 'Hero Card', kind: 'moodboard', template: true, versionId: 'v-hero',
        description: '', createdAt: Date.now(), updatedAt: Date.now(),
      } as never],
    });
    vi.spyOn(libraryVersions, 'readKitVersion').mockResolvedValue({ doc: tplDoc } as never);
    vi.spyOn(libraryVersions, 'copyDocPixels').mockResolvedValue({ map: new Map() } as never);

    const doc = createDoc('Work', 600, 600, '#ffffff');
    addDoc(sid, doc);
    const al = newVectorLayer('Art');
    al.shapes = [makeRect('a1', 10, 10, 50, 50, '#222222'), makeRect('a2', 100, 100, 50, 50, '#444444')];
    mutateDoc(sid, doc.id, (d) => ({ ...d, layers: [al], activeLayerId: al.id }));

    const liveDoc = getDoc(sid, doc.id)!;
    mount(createElement(DocPageActions, { sessionId: sid, doc: liveDoc, view: { x: 0, y: 0, zoom: 1 }, size: { w: 1200, h: 800 } }));

    act(() => { findBtn(/Page actions/i).click(); });
    act(() => { findBtn(/Size, preset & template/i).click(); });
    await act(async () => { findBtn(/Hero Card/i).click(); await Promise.resolve(); });

    // Confirmation mentions 2 objects and does not replace yet
    expect(document.body.textContent).toMatch(/Replace 2 objects/i);
    expect(getDoc(sid, doc.id)!.width).toBe(600);

    // Cancel does nothing
    act(() => { findBtn(/^Cancel$/i).click(); });
    expect(getDoc(sid, doc.id)!.width).toBe(600);
    expect(getDoc(sid, doc.id)!.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []))).toHaveLength(2);

    // Click again and confirm Replace -> replaces with template
    await act(async () => { findBtn(/Hero Card/i).click(); await Promise.resolve(); });
    await act(async () => {
      findBtn(/^Replace$/i).click();
      await new Promise((r) => setTimeout(r, 30));
    });
    const updated = getDoc(sid, doc.id)!;
    const shapes = updated.layers.flatMap((l) => (l.type === 'vector' ? l.shapes : []));
    expect(shapes).toHaveLength(1);
    expect(shapes[0].fill).toBe('#0088ff');
  });
});
