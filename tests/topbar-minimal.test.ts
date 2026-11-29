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

  it('TopBar keeps only [⋮] on the right (plus panel end slot) and opens Connected, Session spending, and Generations cleanly', () => {
    setUi({ home: false, workspace: 'designer', settingsOpen: false });
    const host = mount(createElement(TopBar, { slotRef: () => undefined }));

    const menuBtn = host.querySelector('.topbar-more-btn') as HTMLButtonElement;
    expect(menuBtn).not.toBeNull();

    act(() => menuBtn.click());
    const items = [...document.querySelectorAll('.topbar-touch-menu [role="menuitem"]')];
    expect(items.map((b) => b.textContent)).not.toContain('Save to Library');
    expect(items.map((b) => b.textContent)).not.toContain('Settings');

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
  });

  it('P1 regression: Document -> New document -> Display P3 + 16-bit preserves both profile and 16-bit precision', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(new Uint8Array(64)));
    try {
      const sid = useStore.getState().activeSessionId;
      const host = mount(createElement(DocumentMenu, { sessionId: sid, doc: undefined, busy: false, setBusy: () => undefined }));

      act(() => (host.querySelector('[aria-label="Document menu"]') as HTMLButtonElement).click());
      act(() => (document.querySelector('.designer-new-document') as HTMLButtonElement).click());

      const profSelect = document.querySelector('[aria-label="New document color profile"]') as HTMLSelectElement;
      const precSelect = document.querySelector('[aria-label="New document color precision"]') as HTMLSelectElement;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(profSelect, 'builtin:display-p3');
        profSelect.dispatchEvent(new Event('change', { bubbles: true }));
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(precSelect, '16-bit');
        precSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });

      const squareBtn = [...document.querySelectorAll('.popover button')].find((b) => b.textContent?.includes('Square')) as HTMLButtonElement;
      await act(async () => {
        squareBtn.click();
        await new Promise((r) => setTimeout(r, 30));
      });

      const docs = useStore.getState().sessions[sid].docs;
      const created = docs[docs.length - 1];
      expect(created.color?.workingProfile).toBe('builtin:display-p3');
      expect(created.color?.precision).toBe('16-bit');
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
});
