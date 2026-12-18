// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { Popover } from '../src/components/ui/Popover';
import { CommandPalette } from '../src/components/shell/CommandPalette';
import { ComposerStrip } from '../src/components/composer/ComposerChrome';
import { TopBar } from '../src/components/shell/TopBar';
import { Sidebar } from '../src/components/shell/Sidebar';
import { MobileHubBar } from '../src/components/shell/MobileHubBar';
import { openBrandLibrary, openLibrary } from '../src/components/shell/navModel';
import { setStudioHub } from '../src/lib/studioHub';
import { setComposer, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const initialUi = useStore.getState().ui;
const initialComposer = useStore.getState().composer;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  setStudioHub(false);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setStudioHub(false);
  useStore.setState({ ui: initialUi, composer: initialComposer });
});

describe('nav-hub audit regression fixes (B1, B2, B4, B5, B7, B8a, B9)', () => {
  it('B1: Popover anchored inside .space-mobile-sheet stacks above z-index 125', () => {
    const sheet = document.createElement('div');
    sheet.className = 'space-mobile-sheet';
    const btn = document.createElement('button');
    sheet.append(btn);
    document.body.append(sheet);
    const anchor = createRef<HTMLButtonElement>();
    (anchor as { current: HTMLButtonElement | null }).current = btn;
    try {
      act(() => root.render(createElement(Popover, { open: true, anchor, onClose: () => {}, width: 220, label: 'Sheet child', children: createElement('div', null, 'Body') })));
      const pop = document.body.querySelector<HTMLElement>('.popover[aria-label="Sheet child"]')!;
      expect(Number(pop.style.zIndex)).toBeGreaterThanOrEqual(126);
    } finally {
      sheet.remove();
    }
  });

  it('B2: CommandPalette sits at z-index 148 and closes on document Escape even if focus is outside', () => {
    expect(readFileSync('src/components/shell/CommandPalette.css', 'utf8')).toContain('z-index: 148;');
    act(() => root.render(createElement(CommandPalette)));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    });
    expect(document.querySelector('.cmd-palette')).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('.cmd-palette')).toBeNull();
  });

  it('B4: picking an Agent option in Options resets styleTab when Options reopens', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false });
    act(() => root.render(createElement(ComposerStrip)));
    act(() => host.querySelector<HTMLButtonElement>('button.agent-options-btn')!.click());
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="Style tab"]')!.click());
    expect(document.querySelector('button[aria-label="Add style"]')).not.toBeNull();
    // Pick "Open Brand kits in Library" inside Brand chip to trigger AgentControls' onPicked.
    act(() => document.querySelector<HTMLButtonElement>('.agent-options-pop-body button.chip')!.click());
    act(() => document.querySelector<HTMLButtonElement>('.pick-row')!.click());
    expect(document.querySelector('.agent-options-pop')).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('button.agent-options-btn')!.click());
    expect(document.querySelector('button[aria-label="Style tab"]')).not.toBeNull();
    expect(document.querySelector('button[aria-label="Add style"]')).toBeNull();
  });

  it('B5: openLibrary() resets libraryCategory to all after openBrandLibrary()', () => {
    openBrandLibrary();
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', libraryCategory: 'brand-kit', panel: null });
    openLibrary();
    expect(useStore.getState().ui).toMatchObject({ home: true, homeTab: 'gallery', libraryCategory: 'all', panel: null });
  });

  it('B7: TopBar hides session switcher when studioHubOpen on desktop and Sidebar footer omits duplicate Sessions', () => {
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    try {
      setUi({ home: false, workspace: 'chat', space: undefined, omni: false });
      act(() => root.render(createElement('div', null, createElement(TopBar, { slotRef: () => {}, studioHubOpen: true }), createElement(Sidebar))));
      expect(host.querySelector('.session-title-btn')).toBeNull();
      expect(host.querySelector('.side-footer button[aria-label="Sessions"]')).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origW, configurable: true });
    }
  });

  it('B8a: scrim pointerdown closing a mobile sheet swallows the subsequent click', () => {
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const anchorRef = createRef<HTMLButtonElement>();
    (anchorRef as { current: HTMLButtonElement | null }).current = anchor;
    const onClose = vi.fn();
    const underlyingClick = vi.fn();
    document.body.addEventListener('click', underlyingClick);
    try {
      act(() => root.render(createElement(Popover, { open: true, anchor: anchorRef, onClose, width: 320, label: 'Mobile sheet', children: createElement('div', null, 'Sheet') })));
      const scrim = document.body.querySelector<HTMLElement>('.popover-scrim')!;
      expect(scrim).not.toBeNull();
      act(() => {
        scrim.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
      act(() => {
        scrim.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
      expect(underlyingClick).not.toHaveBeenCalled();
    } finally {
      document.body.removeEventListener('click', underlyingClick);
      Object.defineProperty(window, 'innerWidth', { value: origW, configurable: true });
      anchor.remove();
    }
  });

  it('B9: MobileHubBar Create clears omni/panel/studioHub while preserving composer.mode when already in Create/Tools', () => {
    setComposer({ mode: 'video' });
    setStudioHub(true);
    setUi({ home: false, space: 'tools', omni: true, panel: 'sessions' });
    act(() => root.render(createElement(MobileHubBar)));
    act(() => host.querySelector<HTMLButtonElement>('[data-mobile-hub-tab="create"]')!.click());
    expect(useStore.getState().ui).toMatchObject({ home: false, omni: false, panel: null });
    expect(useStore.getState().composer.mode).toBe('video');
  });
});
