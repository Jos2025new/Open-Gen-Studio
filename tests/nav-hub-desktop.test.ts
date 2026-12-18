// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { SidebarNav } from '../src/components/shell/SidebarNav';
import { Sidebar } from '../src/components/shell/Sidebar';
import { MobileHubBar } from '../src/components/shell/MobileHubBar';
import { setStudioHub, useStudioHub } from '../src/lib/studioHub';
import { setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const initialUi = useStore.getState().ui;
let seen = false;
const Probe = () => { seen = useStudioHub(); return null; };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  setStudioHub(false);
  seen = false;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setStudioHub(false);
  useStore.setState({ ui: initialUi });
});

describe('Direct full-page navigation in SidebarNav (desktop = mobile, zero flyouts)', () => {
  it('desktop Studio opens the sessions hub, also from inside a session', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false, panel: null });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: true }))));
    expect(seen).toBe(false);
    const studio = host.querySelector<HTMLButtonElement>('button.nav-item[aria-label="Studio"]')!;
    expect(studio.classList.contains('is-active')).toBe(true);
    act(() => studio.click());
    expect(seen).toBe(true);
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: undefined, panel: null });
  });

  it('desktop Studio from Create/Home reopens the hub and the mobile bar shares the state', () => {
    setUi({ home: false, workspace: 'chat', space: 'create', omni: false, panel: null });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: true }), createElement(MobileHubBar))));
    const studio = host.querySelector<HTMLButtonElement>('button.nav-item[aria-label="Studio"]')!;
    act(() => studio.click());
    expect(seen).toBe(true);
    expect(useStore.getState().ui.space).toBeUndefined();
    expect(host.querySelector('[data-mobile-hub-tab="studio"]')?.classList.contains('is-active')).toBe(true);
    act(() => setStudioHub(false));
    expect(seen).toBe(false);
  });

  it('Create navigates directly to CreateSpace without opening a flyout popover', () => {
    setStudioHub(true);
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false, panel: 'sessions' });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: false }))));
    const createBtn = host.querySelector<HTMLButtonElement>('button.side-btn[aria-label="Create"]')!;
    act(() => createBtn.click());
    expect(seen).toBe(false);
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: 'create', panel: null });
    expect(document.body.querySelector('.popover')).toBeNull();
    expect(createBtn.classList.contains('is-active')).toBe(true);
  });

  it('Library, Designs, and Brand Library open the full-page Library directly instead of a side panel', () => {
    setStudioHub(true);
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false, panel: null });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: true }))));

    const libBtn = host.querySelector<HTMLButtonElement>('button.nav-item[aria-label="Library"]')!;
    act(() => libBtn.click());
    expect(seen).toBe(false);
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', space: undefined, panel: null });
    expect(libBtn.classList.contains('is-active')).toBe(true);

    const designsBtn = host.querySelector<HTMLButtonElement>('button.nav-item[aria-label="Designs"]')!;
    act(() => designsBtn.click());
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', libraryCategory: 'designs', panel: null });

    const brandBtn = host.querySelector<HTMLButtonElement>('button.nav-item[aria-label="Brand Library"]')!;
    act(() => brandBtn.click());
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', libraryCategory: 'brand-kit', panel: null });
  });

  it('Sidebar docks in layout (sets sidebar-wide without is-tablet-overlay) in 768px-1099px tablet tier', () => {
    const origWidth = window.innerWidth;
    try {
      Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true });
      act(() => root.render(createElement(Sidebar)));
      const toggle = host.querySelector<HTMLButtonElement>('button.side-width-toggle')!;
      act(() => toggle.click());
      const nav = host.querySelector('nav.sidebar')!;
      expect(nav.classList.contains('is-wide')).toBe(true);
      expect(nav.classList.contains('is-tablet-overlay')).toBe(false);
      expect(document.documentElement.classList.contains('sidebar-wide')).toBe(true);
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
    }
  });
});
