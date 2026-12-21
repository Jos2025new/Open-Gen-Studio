// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

vi.mock('../src/engine/color/proofStore', async () => {
  const react = await import('react');
  const listeners = new Set<() => void>();
  let state = { enabled: false, proofProfile: 'builtin:fogra39', intent: 'relative-colorimetric', bpc: true, gamutWarning: false, gamutAlpha: 0.65 };
  return {
    useProofView: () => ({
      view: react.useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state),
      lut: undefined,
    }),
    setProofView: (_doc: unknown, patch: Record<string, unknown>) => {
      state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
  };
});

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SaveIndicator } from '../src/components/shell/SaveIndicator';
import { TopBar } from '../src/components/shell/TopBar';
import { ColorSetupControl } from '../src/components/designer/ColorSetupControl';
import { DocumentMenu } from '../src/components/designer/DocumentMenu';
import { DesignerWorkspace } from '../src/components/designer/DesignerWorkspace';
import { saveStatus } from '../src/store/saveStatus';
import { setUi, useStore } from '../src/store/store';
import { addDoc } from '../src/engine/design/actions';
import { createDoc } from '../src/engine/design/doc';
import { setProofView } from '../src/engine/color/proofStore';
import type { DesignDoc } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let root: Root | undefined;
const firstSession = useStore.getState().activeSessionId;

function mount(node: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  useStore.setState({ activeSessionId: firstSession });
  saveStatus.setState({ phase: 'saved', conflict: false, reason: undefined, error: undefined });
});

describe('Propuesta 1: Ultra-Limpia / Convergente Móvil-First', () => {
  it('SaveIndicator is silent when saved and shows brief chips for unsaved/saving/error', () => {
    saveStatus.setState({ phase: 'saved', conflict: false, reason: undefined, error: undefined });
    const host = mount(createElement(SaveIndicator));
    const btn = host.querySelector('.save-indicator') as HTMLButtonElement;
    expect(btn.classList.contains('is-silent')).toBe(true);
    expect(btn.querySelector('.sr-only')?.textContent).toBe('Saved');

    act(() => saveStatus.setState({ phase: 'unsaved' }));
    expect(btn.classList.contains('has-chip')).toBe(true);
    expect(btn.textContent).toBe('Unsaved');

    act(() => saveStatus.setState({ phase: 'saving' }));
    expect(btn.textContent).toBe('Saving…');

    act(() => saveStatus.setState({ phase: 'error', error: 'Disk full' }));
    expect(btn.textContent).toBe('Save error');
    expect(btn.getAttribute('aria-label')).toContain('Disk full');
  });

  it('ColorSetupControl keeps stable sRGB·8b width when Proof and Gamut are active', () => {
    const doc = {
      id: 'doc_color_pill',
      title: 'Test',
      width: 512,
      height: 512,
      background: 'white',
      layers: [],
      createdAt: 1,
      updatedAt: 1,
    } as unknown as DesignDoc;

    setProofView(doc, { enabled: false, gamutWarning: false });
    const host = mount(createElement(ColorSetupControl, { sessionId: firstSession, doc }));
    const pill = host.querySelector('.color-pill') as HTMLButtonElement;
    expect(pill.textContent).toBe('sRGB·8b');
    expect(pill.classList.contains('color-pill-proof')).toBe(false);
    expect(pill.querySelector('.color-pill-gamut-dot')).toBeNull();

    act(() => setProofView(doc, { enabled: true, gamutWarning: true }));
    expect(pill.textContent).toBe('sRGB·8b');
    expect(pill.classList.contains('color-pill-proof')).toBe(true);
    expect(pill.querySelector('.color-pill-gamut-dot')).not.toBeNull();
    expect(pill.getAttribute('aria-label')).toContain('Proof + Gamut');
  });

  it('TopBar keeps only [⋮] on the right with Status/This session groups (no Designer items) and opens Connected, Session spending, and Generations cleanly', () => {
    const sid = useStore.getState().activeSessionId;
    const prevSession = useStore.getState().sessions[sid];
    addDoc(sid, createDoc('HubClean', 400, 300));
    try {
      setUi({ home: false, workspace: 'designer', settingsOpen: false });
      const host = mount(createElement(TopBar, { slotRef: () => undefined }));

      const menuBtn = host.querySelector('.topbar-more-btn') as HTMLButtonElement;
      expect(menuBtn).not.toBeNull();

      act(() => menuBtn.click());
      const sectionLabels = [...document.querySelectorAll('.topbar-touch-menu .pc-menu-label')].map((el) => el.textContent);
      expect(sectionLabels).toEqual(['Status', 'This session']);
      const items = [...document.querySelectorAll('.topbar-touch-menu [role="menuitem"]')];
      const texts = items.map((b) => b.textContent ?? '');
      expect(texts).not.toContain('Save to Library');
      expect(texts).not.toContain('Settings');
      expect(texts.some((t) => /Export…|Toolbar position|Zoom control/.test(t))).toBe(false);

      const connItem = items.find((b) => /Connected|Local|Offline/.test(b.textContent ?? '')) as HTMLButtonElement;
      act(() => connItem.click());
      expect(document.querySelector('.provider-connections')).not.toBeNull();

      act(() => menuBtn.click());
      act(() => menuBtn.click());
      const spendItem = [...document.querySelectorAll('.topbar-touch-menu [role="menuitem"]')].find((b) => b.textContent?.includes('Session info & spending')) as HTMLButtonElement;
      act(() => spendItem.click());
      expect(document.querySelector('.session-info-pop')).not.toBeNull();

      act(() => menuBtn.click());
      act(() => menuBtn.click());
      const genItem = [...document.querySelectorAll('.topbar-touch-menu [role="menuitem"]')].find((b) => b.textContent?.includes('Generations')) as HTMLButtonElement;
      act(() => genItem.click());
      expect(document.querySelector('.generations-panel')).not.toBeNull();
      expect(document.querySelector('.generations-popover .popover-header')).toBeNull();
    } finally {
      useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: prevSession } }));
    }
  });

  it('P1 regression: Document -> New document -> Display P3 + 16-bit preserves both profile and 16-bit precision', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array(64)));
    try {
      const sid = useStore.getState().activeSessionId;
      const host = mount(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined }));

      act(() => (host.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click());
      act(() => (document.querySelector('.designer-new-document') as HTMLButtonElement).click());
      const advTab = [...document.querySelectorAll('.new-doc-mode-tab')].find((b) => b.textContent?.trim() === 'Advance') as HTMLButtonElement;
      act(() => { advTab.click(); });

      const profSelect = document.querySelector('[aria-label="Color space"]') as HTMLSelectElement;
      const precSelect = document.querySelector('[aria-label="New document color precision"]') as HTMLSelectElement;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(profSelect, 'display-p3');
        profSelect.dispatchEvent(new Event('change', { bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(precSelect, '16-bit');
        precSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });

      const createBtn = document.querySelector('.new-doc-dialog button[type="submit"]') as HTMLButtonElement;
      act(() => { createBtn.click(); });
      await vi.waitFor(() => {
        const docs = useStore.getState().sessions[sid].docs;
        const created = docs[docs.length - 1];
        expect(created?.color?.workingProfile).toBe('builtin:display-p3');
        expect(created?.color?.precision).toBe('16-bit');
      }, { timeout: 2000 });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('P2 regression: DesignerWorkspace without a document still shows SaveIndicator on save errors', () => {
    saveStatus.setState({ phase: 'error', error: 'Disk copy pending', conflict: false, reason: 'disk', browserOnly: false });
    const sid = useStore.getState().activeSessionId;
    const startSlot = document.createElement('div');
    startSlot.id = 'workspace-actions-start';
    document.body.append(startSlot);
    useStore.setState((s) => ({
      ...s,
      sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [], activeDocId: null } },
    }));
    setUi({ home: false, workspace: 'designer' });

    mount(createElement(DesignerWorkspace));
    expect(startSlot.querySelector('.save-indicator')?.textContent).toContain('Save error');
    startSlot.remove();
  });

  it('B4a: Export popover anchors solely to Document button from Document menu and shortcut, returns focus on Escape, and closes when opening Control center', () => {
    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sid = useStore.getState().activeSessionId;
    const prevSession = useStore.getState().sessions[sid];
    const doc = createDoc('AnchorTest', 400, 300);
    try {
      addDoc(sid, doc);
      setUi({ home: false, workspace: 'designer', settingsOpen: false });
      const host = mount(createElement('div', null, createElement(TopBar, { slotRef: () => undefined }), createElement(DesignerWorkspace)));
      const docBtn = host.querySelector('.topbar-doc-btn')!;
      const moreBtn = host.querySelector('.topbar-more-btn')!;
      expect(docBtn).not.toBeNull();
      expect(moreBtn).not.toBeNull();

      // Opening via Document menu anchors to .topbar-doc-btn without Back to Control center and focuses inside Export design.
      act(() => { (docBtn as HTMLButtonElement).click(); });
      act(() => { (document.querySelector('.designer-doc-export') as HTMLButtonElement).click(); });
      const exportPop = document.querySelector('[aria-label="Export design"]')!;
      expect(exportPop).not.toBeNull();
      expect(docBtn.hasAttribute('data-popover-open')).toBe(true);
      expect(moreBtn.hasAttribute('data-popover-open')).toBe(false);
      expect(document.querySelector('[aria-label="Back to Control center"]')).toBeNull();
      expect(exportPop.contains(document.activeElement)).toBe(true);

      // Escape closes Export and restores focus to Document button.
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      expect(document.querySelector('[aria-label="Export design"]')).toBeNull();
      expect(document.activeElement).toBe(docBtn);

      // Shortcut event (Ctrl+Shift+E) also anchors to .topbar-doc-btn without Back to Control center.
      act(() => { window.dispatchEvent(new Event('ogs:designer-export')); });
      expect(docBtn.hasAttribute('data-popover-open')).toBe(true);
      expect(moreBtn.hasAttribute('data-popover-open')).toBe(false);
      expect(document.querySelector('[aria-label="Export design"]')).not.toBeNull();
      expect(document.querySelector('[aria-label="Back to Control center"]')).toBeNull();

      // Clicking Control center ([☰•]) while Export is open closes Export and opens Control center cleanly.
      act(() => { (moreBtn as HTMLButtonElement).click(); });
      expect(document.querySelector('[aria-label="Export design"]')).toBeNull();
      expect(document.querySelector('[aria-label="Control center"]')).not.toBeNull();

      // Clicking Document while Export (anchored to Document) is open closes Export without opening Document menu on top.
      act(() => { (moreBtn as HTMLButtonElement).click(); });
      act(() => { (docBtn as HTMLButtonElement).click(); });
      act(() => { (document.querySelector('.designer-doc-export') as HTMLButtonElement).click(); });
      expect(document.querySelector('[aria-label="Export design"]')).not.toBeNull();
      act(() => { (docBtn as HTMLButtonElement).click(); });
      expect(document.querySelector('[aria-label="Export design"]')).toBeNull();
      expect(document.querySelector('[aria-label="Document menu"]')).toBeNull();
    } finally {
      getCtxSpy.mockRestore();
      delete document.documentElement.dataset.panelSide;
      useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: prevSession } }));
    }
  });

  it('A4 regression: Export popover opened from Document menu slides within narrow mobile viewport instead of shrinking below 350px', () => {
    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const sid = useStore.getState().activeSessionId;
    const prevSession = useStore.getState().sessions[sid];
    const doc = createDoc('MobileExport', 400, 300);
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 });
    try {
      addDoc(sid, doc);
      setUi({ home: false, workspace: 'designer', settingsOpen: false });
      const host = mount(createElement('div', null, createElement(TopBar, { slotRef: () => undefined }), createElement(DesignerWorkspace)));
      const docBtn = host.querySelector('.topbar-doc-btn') as HTMLButtonElement;
      docBtn.getBoundingClientRect = () => ({ left: 140, right: 226, top: 6, bottom: 34, width: 86, height: 28, x: 140, y: 6, toJSON: () => ({}) } as DOMRect);

      act(() => { docBtn.click(); });
      act(() => { (document.querySelector('.designer-doc-export') as HTMLButtonElement).click(); });
      const pop = document.querySelector<HTMLElement>('[aria-label="Export design"]')!;
      expect(pop).not.toBeNull();
      expect(pop.classList.contains('is-mobile-sheet')).toBe(true);
      expect(pop.dataset.placement).toBe('sheet');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
      getCtxSpy.mockRestore();
      delete document.documentElement.dataset.panelSide;
      useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: prevSession } }));
    }
  });
});
