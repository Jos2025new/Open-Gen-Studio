// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { MobileHubBar } from '../src/components/shell/MobileHubBar';
import { TopBar } from '../src/components/shell/TopBar';
import { SpaceHead } from '../src/components/space/SpaceFrame';
import { setUi, useStore } from '../src/store/store';
import type { Generation } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const initialUi = useStore.getState().ui;

beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useStore.setState({ ui: initialUi, generations: {} });
});

describe('Proposal 3: MobileHubBar 4-pillar navigation', () => {
  it('renders Home, Studio, Create, Library in order and navigates cleanly', () => {
    setUi({ home: true, homeTab: 'home', space: undefined, omni: false, panel: null });
    act(() => root.render(createElement(MobileHubBar)));

    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[data-mobile-hub-tab]')].map((b) => b.dataset.mobileHubTab);
    expect(tabs).toEqual(['home', 'studio', 'create', 'library']);
    expect(host.querySelector('[data-mobile-hub-tab="home"]')?.classList.contains('is-active')).toBe(true);

    act(() => host.querySelector<HTMLButtonElement>('[data-mobile-hub-tab="studio"]')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: undefined });
    expect(useStore.getState().composer.mode).toBe('agent');
    expect(host.querySelector('[data-mobile-hub-tab="studio"]')?.classList.contains('is-active')).toBe(true);

    act(() => host.querySelector<HTMLButtonElement>('[data-mobile-hub-tab="create"]')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, workspace: 'chat', space: 'create' });
    expect(host.querySelector('[data-mobile-hub-tab="create"]')?.classList.contains('is-active')).toBe(true);

    act(() => host.querySelector<HTMLButtonElement>('[data-mobile-hub-tab="library"]')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', panel: null });
    expect(host.querySelector('[data-mobile-hub-tab="library"]')?.classList.contains('is-active')).toBe(true);
  });

  it('shows live running generations badge on Library when running > 0', () => {
    useStore.setState({
      generations: {
        g1: { id: 'g1', sessionId: 's1', kind: 'image', prompt: 'p', modelName: 'm', provider: 'demo', status: 'running', assetIds: [], settings: {}, estimate: { usd: 0 }, createdAt: 1 } as unknown as Generation,
        g2: { id: 'g2', sessionId: 's1', kind: 'image', prompt: 'p', modelName: 'm', provider: 'demo', status: 'queued', assetIds: [], settings: {}, estimate: { usd: 0 }, createdAt: 2 } as unknown as Generation,
      },
    });
    act(() => root.render(createElement(MobileHubBar)));
    const badge = host.querySelector('.mobile-hub-badge');
    expect(badge?.textContent).toBe('2');
  });

  it('renders Chat | Board segmented toggle inside TopBar when in Studio', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false });
    const onChange = vi.fn();
    act(() => root.render(createElement(TopBar, { slotRef: () => {}, mobileStudioTab: 'chat', onMobileStudioTabChange: onChange })));
    const right = host.querySelector('.topbar-right')!;
    expect(right.querySelector('[data-studio-mobile-tab="chat"]')).not.toBeNull();
    expect(right.querySelector('[data-studio-mobile-tab="board"]')).not.toBeNull();
    act(() => right.querySelector<HTMLButtonElement>('[data-studio-mobile-tab="board"]')!.click());
    expect(onChange).toHaveBeenCalledWith('board');
  });

  it('switches between Create and Tools inside SpaceHead', () => {
    setUi({ home: false, workspace: 'chat', space: 'create' });
    act(() => root.render(createElement(SpaceHead, { title: 'Create' })));
    act(() => host.querySelector<HTMLButtonElement>('[data-space-mode="tools"]')!.click());
    expect(useStore.getState().ui.space).toBe('tools');
    act(() => host.querySelector<HTMLButtonElement>('[data-space-mode="create"]')!.click());
    expect(useStore.getState().ui.space).toBe('create');
  });

  it('uses rem units, safe-area-inset-bottom, and calm-frame tokens in mobile-hub-bar.css', () => {
    const css = readFileSync('src/styles/mobile-hub-bar.css', 'utf8');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('var(--bar-bg)');
    expect(css).toContain('var(--active-bg)');
    expect(css).toContain('var(--active-text)');
    expect(css).not.toMatch(/\b(?!767px\b|1px\b)\d+px\b/);
  });
});
