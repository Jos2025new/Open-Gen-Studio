// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { createDoc } from '../src/engine/design/doc';
import { addDoc, sessionDocs } from '../src/engine/design/docActions';
import * as docPages from '../src/engine/design/docPages';
import * as inspectorBus from '../src/components/designer/inspectorBus';
import { run } from '../src/engine/commands';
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

function seedSession() {
  const sid = 'sess-ui5-b2';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'UI5 B2', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
    library: [],
    ui: { ...useStore.getState().ui, stageBg: null },
  });
  return sid;
}

function findBtn(label: RegExp): HTMLButtonElement {
  const all = Array.from(document.body.querySelectorAll('button'));
  const found = all.find((b) => label.test(b.getAttribute('aria-label') ?? '') || label.test(b.textContent ?? ''));
  if (!found) throw new Error(`Button not found matching ${label}`);
  return found;
}

describe('UI5 Block 2 — Restored Document menu entries + workspace background command', () => {
  let sid: string;
  beforeEach(() => { sid = seedSession(); });
  afterEach(() => {
    vi.restoreAllMocks();
    if (root) { act(() => root!.unmount()); root = null; }
    if (host) { host.remove(); host = null; }
  });

  it('DocumentMenu exposes New document like this, Properties, and Copy document', async () => {
    const doc = createDoc('Brand Sheet', 800, 600, '#f0f0f0');
    addDoc(sid, doc);
    const copySpy = vi.spyOn(docPages, 'copyDocImage').mockResolvedValue(undefined);
    const focusSpy = vi.spyOn(inspectorBus, 'requestInspectorFocus');

    mount(createElement(DocumentMenu, { sessionId: sid, doc, busy: false, setBusy: () => undefined }));

    // 1. New document like this
    act(() => { findBtn(/Document menu/i).click(); });
    act(() => { findBtn(/New document like this/i).click(); });
    expect(sessionDocs(sid)).toHaveLength(2);
    expect(sessionDocs(sid)[1].width).toBe(800);
    expect(sessionDocs(sid)[1].height).toBe(600);
    expect(sessionDocs(sid)[1].background).toBe('#f0f0f0');

    // 2. Properties
    act(() => { findBtn(/Document menu/i).click(); });
    act(() => { findBtn(/^Properties$/i).click(); });
    expect(focusSpy).toHaveBeenCalledWith('transform', { mode: 'focus' });

    // 3. Copy document
    act(() => { findBtn(/Document menu/i).click(); });
    await act(async () => {
      findBtn(/Copy document/i).click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(copySpy).toHaveBeenCalledWith(sid, doc.id);
  });

  it('designer.workspace.set_background sets and resets ui.stageBg and rejects invalid colors', async () => {
    const doc = createDoc('Stage BG', 500, 500, '#ffffff');
    addDoc(sid, doc);

    const call = (color: string | null) =>
      run({ on: { session: sid, doc: doc.id }, seq: [{ cmd: 'designer.workspace.set_background', args: { color } }] }, { caller: 'agent' });

    const r1 = await call('#32343a');
    expect(r1.ok).toBe(true);
    expect(useStore.getState().ui.stageBg).toBe('#32343a');

    const r2 = await call(null);
    expect(r2.ok).toBe(true);
    expect(useStore.getState().ui.stageBg).toBeNull();

    const r3 = await call('url(evil)');
    expect(r3.ok).toBe(false);
  });
});
