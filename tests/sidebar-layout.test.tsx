// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
}));

import { SidebarCustomizeEditor, SidebarNav } from '../src/components/shell/SidebarNav';
import { setUi } from '../src/store/store';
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
    expect(itemIds()).toEqual(['studio', 'create', 'library']);
    expect(host.querySelector('[data-sidebar-item="projects"]')).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Spaces"]')!.click());
    const menuText = document.body.querySelector('[role="menu"]')?.textContent ?? '';
    expect(menuText).toContain('Designer');
    expect(menuText).toContain('Nodes');
    expect(menuText).toContain('Designs');
    expect(menuText).toContain('Brand Library');
    expect(menuText).not.toContain('Omnicanvas');

    act(() => root.render(createElement(SidebarNav, { wide: true })));
    expect(itemIds()).toEqual(['studio', 'designer', 'create', 'library', 'canvas', 'designs', 'brand-library']);
    expect(host.querySelector('.nav-projects')).toBeNull();
  });

  it('reorders items via drag-and-drop and persists to localStorage', () => {
    act(() => root.render(createElement(SidebarNav, { wide: true })));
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

  it('Customize sidebar editor in Settings toggles visibility with InlineToggle, protects Studio, and resets default', () => {
    act(() => root.render(createElement('div', null, createElement(SidebarNav, { wide: true }), createElement(SidebarCustomizeEditor))));

    const editor = host.querySelector('[aria-label="Customize sidebar"]')!;
    expect(editor).not.toBeNull();

    const switches = [...editor.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
    expect(switches).toHaveLength(ALL_SIDEBAR_IDS.length);

    const studioToggle = switches.find((s) => s.textContent?.includes('Studio'))!;
    act(() => studioToggle.click());
    expect(studioToggle.getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[data-sidebar-item="studio"]')).not.toBeNull();

    const omniToggle = switches.find((s) => s.textContent?.includes('Omnicanvas'))!;
    act(() => omniToggle.click());
    expect(omniToggle.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[data-sidebar-item="omni"]')).toBeNull();

    const resetBtn = [...editor.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reset default')!;
    expect(resetBtn.disabled).toBe(false);
    act(() => resetBtn.click());
    expect(host.querySelector('[data-sidebar-item="omni"]')).not.toBeNull();
    expect(readSidebarLayout()).toEqual(DEFAULT_SIDEBAR_LAYOUT);
  });

  it('NarrowSpacesMenu omits button when all grouped items are hidden, omits separator when one group is empty, and marks active item with is-on', () => {
    writeSidebarLayout({
      order: [...ALL_SIDEBAR_IDS],
      hidden: ['canvas', 'designer', 'omni', 'designs', 'brand-library'],
    });
    act(() => root.render(createElement(SidebarNav, { wide: false })));
    expect(host.querySelector('button[aria-label="Spaces"]')).toBeNull();
    expect(host.querySelector('.side-sep')).toBeNull();

    writeSidebarLayout({
      order: [...ALL_SIDEBAR_IDS],
      hidden: ['canvas', 'omni', 'designs', 'brand-library'],
    });
    act(() => setUi({ workspace: 'designer', home: false, space: undefined, omni: false }));
    act(() => root.render(createElement(SidebarNav, { wide: false })));
    const spacesBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Spaces"]')!;
    expect(spacesBtn.classList.contains('is-active')).toBe(true);
    act(() => spacesBtn.click());
    expect(document.body.querySelector('.pc-menu-sep')).toBeNull();
    const designerItem = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === 'Designer')!;
    expect(designerItem.classList.contains('is-on')).toBe(true);
  });
});
