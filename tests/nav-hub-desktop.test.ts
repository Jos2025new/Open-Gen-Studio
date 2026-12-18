// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { SidebarNav } from '../src/components/shell/SidebarNav';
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

describe('Studio hub is one shared source (desktop sidebar = mobile bar)', () => {
  it('desktop Studio opens the sessions hub, also from inside a session', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false, panel: null });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: true }))));
    expect(seen).toBe(false);
    const studio = [...host.querySelectorAll<HTMLButtonElement>('button.nav-item')].find((b) => b.getAttribute('aria-label') === 'Studio')!;
    expect(studio.classList.contains('is-active')).toBe(true);
    act(() => studio.click());
    expect(seen).toBe(true);
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: undefined });
  });

  it('desktop Studio from Create/Home reopens the hub and the mobile bar shares the state', () => {
    setUi({ home: false, workspace: 'chat', space: 'create', omni: false, panel: null });
    act(() => root.render(createElement('div', null, createElement(Probe), createElement(SidebarNav, { wide: true }), createElement(MobileHubBar))));
    const studio = [...host.querySelectorAll<HTMLButtonElement>('button.nav-item')].find((b) => b.getAttribute('aria-label') === 'Studio')!;
    act(() => studio.click());
    expect(seen).toBe(true);
    expect(useStore.getState().ui.space).toBeUndefined();
    expect(host.querySelector('[data-mobile-hub-tab="studio"]')?.classList.contains('is-active')).toBe(true);
    act(() => setStudioHub(false));
    expect(seen).toBe(false);
  });
});
