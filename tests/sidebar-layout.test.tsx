// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { SidebarNav } from '../src/components/shell/SidebarNav';
import {
  ALL_SIDEBAR_IDS,
  DEFAULT_SIDEBAR_LAYOUT,
  ESSENTIAL_SIDEBAR_IDS,
  SIDEBAR_LAYOUT_EVENT,
  SIDEBAR_LAYOUT_KEY,
  normalizeSidebarLayout,
  readSidebarLayout,
  reorderSidebarItem,
  resetSidebarLayout,
  toggleSidebarItem,
  writeSidebarLayout,
} from '../src/components/shell/sidebarLayout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('sidebarLayout persistence & pure actions', () => {
  it('normalizes corrupted, partial, duplicate and essential-hidden payloads safely', () => {
    expect(normalizeSidebarLayout(null)).toEqual(DEFAULT_SIDEBAR_LAYOUT);
    expect(normalizeSidebarLayout('bad')).toEqual(DEFAULT_SIDEBAR_LAYOUT);
    const norm = normalizeSidebarLayout({
      order: ['designer', 'bogus', 'designer', 'studio'],
      hidden: ['studio', 'omni', 'bogus', 'omni'],
    });
    expect(norm.order).toEqual([
      'designer',
      'studio',
      'create',
      'library',
      'projects',
      'canvas',
      'omni',
      'designs',
      'brand-library',
    ]);
    expect(norm.hidden).toEqual(['omni']);
    for (const id of ESSENTIAL_SIDEBAR_IDS) expect(norm.hidden).not.toContain(id);
  });

  it('reorders, toggles non-essential items, refuses hiding essentials, and resets to default', () => {
    const moved = reorderSidebarItem(DEFAULT_SIDEBAR_LAYOUT, 'designer', 'create');
    expect(moved.order.indexOf('designer')).toBe(1);
    expect(moved.order.indexOf('create')).toBe(2);

    const keepEssential = toggleSidebarItem(moved, 'studio');
    expect(keepEssential.hidden).toEqual([]);

    const hiddenOmni = toggleSidebarItem(moved, 'omni');
    expect(hiddenOmni.hidden).toEqual(['omni']);

    const shownOmni = toggleSidebarItem(hiddenOmni, 'omni');
    expect(shownOmni.hidden).toEqual([]);

    expect(resetSidebarLayout()).toEqual({ order: [...ALL_SIDEBAR_IDS], hidden: [] });
  });

  it('reads/writes localStorage and dispatches sync event', () => {
    const events: unknown[] = [];
    const onSync = (e: Event) => events.push((e as CustomEvent).detail);
    window.addEventListener(SIDEBAR_LAYOUT_EVENT, onSync);
    try {
      const custom = toggleSidebarItem(reorderSidebarItem(DEFAULT_SIDEBAR_LAYOUT, 'omni', 'studio'), 'designs');
      writeSidebarLayout(custom);
      expect(JSON.parse(localStorage.getItem(SIDEBAR_LAYOUT_KEY)!)).toEqual(custom);
      expect(readSidebarLayout()).toEqual(custom);
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual(custom);
    } finally {
      window.removeEventListener(SIDEBAR_LAYOUT_EVENT, onSync);
    }
  });
});

describe('SidebarNav configurable order, drag-and-drop & Customize popover', () => {
  const itemIds = () => [...host.querySelectorAll<HTMLElement>('[data-sidebar-item]')].map((el) => el.dataset.sidebarItem);

  it('renders custom order & hidden items in both narrow and wide modes', () => {
    writeSidebarLayout({
      order: ['studio', 'designer', 'create', 'library', 'projects', 'canvas', 'omni', 'designs', 'brand-library'],
      hidden: ['omni', 'projects'],
    });

    act(() => root.render(createElement(SidebarNav, { wide: false })));
    expect(itemIds()).toEqual(['studio', 'designer', 'create', 'library', 'canvas', 'designs', 'brand-library']);
    expect(host.querySelector('[data-sidebar-item="omni"]')).toBeNull();
    expect(host.querySelector('[data-sidebar-item="projects"]')).toBeNull();

    act(() => root.render(createElement(SidebarNav, { wide: true })));
    expect(itemIds()).toEqual(['studio', 'designer', 'create', 'library', 'canvas', 'designs', 'brand-library']);
    expect(host.querySelector('.nav-projects')).toBeNull();
  });

  it('reorders items via drag-and-drop and persists to localStorage', () => {
    act(() => root.render(createElement(SidebarNav, { wide: false })));
    const source = host.querySelector<HTMLButtonElement>('[data-sidebar-item="designer"]')!;
    const target = host.querySelector<HTMLButtonElement>('[data-sidebar-item="create"]')!;

    act(() => {
      source.dispatchEvent(new Event('dragstart', { bubbles: true }));
    });
    expect(source.classList.contains('is-dragging')).toBe(true);

    act(() => {
      target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    });
    expect(target.classList.contains('is-drag-over')).toBe(true);

    act(() => {
      target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    });

    const ids = itemIds();
    expect(ids.indexOf('designer')).toBe(1);
    expect(ids.indexOf('create')).toBe(2);
    expect(readSidebarLayout().order.indexOf('designer')).toBe(1);
    expect(host.querySelector('[data-sidebar-item="designer"]')?.classList.contains('is-dragging')).toBe(false);
    expect(host.querySelector('[data-sidebar-item="create"]')?.classList.contains('is-drag-over')).toBe(false);
  });

  it('Customize sidebar popover toggles visibility with InlineToggle, protects Studio, and resets default', () => {
    act(() => root.render(createElement(SidebarNav, { wide: true })));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Customize sidebar"]')!;
    act(() => trigger.click());

    const dialog = document.body.querySelector('[role="dialog"][aria-label="Customize sidebar"]')!;
    expect(dialog).not.toBeNull();

    const switches = [...dialog.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
    expect(switches).toHaveLength(ALL_SIDEBAR_IDS.length);

    const studioToggle = switches.find((s) => s.textContent?.includes('Studio'))!;
    act(() => studioToggle.click());
    expect(studioToggle.getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[data-sidebar-item="studio"]')).not.toBeNull();

    const omniToggle = switches.find((s) => s.textContent?.includes('Omnicanvas'))!;
    act(() => omniToggle.click());
    expect(omniToggle.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[data-sidebar-item="omni"]')).toBeNull();

    const resetBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reset default')!;
    expect(resetBtn.disabled).toBe(false);
    act(() => resetBtn.click());
    expect(host.querySelector('[data-sidebar-item="omni"]')).not.toBeNull();
    expect(readSidebarLayout()).toEqual(DEFAULT_SIDEBAR_LAYOUT);
  });
});
