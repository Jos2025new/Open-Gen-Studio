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
import { TopBar, TopbarSlotContext } from '../src/components/shell/TopBar';
import { SpaceFrame, SpaceHead } from '../src/components/space/SpaceFrame';
import { StudioMobileTabs } from '../src/components/studio/StudioMobileTabs';
import { StudioBoard } from '../src/components/studio/StudioBoard';
import { SessionSwitcherBody } from '../src/components/shell/SessionSwitcher';
import { GalleryPanel } from '../src/components/gallery/GalleryPanel';
import { SessionsPanel } from '../src/components/shell/SessionsPanel';
import { Composer } from '../src/components/composer/Composer';
import { Popover } from '../src/components/ui/Popover';
import { setComposer } from '../src/store/store';
import { setStudioBoard } from '../src/lib/studioBoard';
import { setUi, useStore } from '../src/store/store';
import type { Generation } from '../src/engine/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const initialUi = useStore.getState().ui;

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
  useStore.setState({ ui: initialUi, generations: {} });
});

describe('Proposal 3: MobileHubBar 3-pillar navigation', () => {
  it('renders Studio, Create, Library in order (without Home) and navigates cleanly', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false, panel: null });
    act(() => root.render(createElement(MobileHubBar)));

    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[data-mobile-hub-tab]')].map((b) => b.dataset.mobileHubTab);
    expect(tabs).toEqual(['studio', 'create', 'library']);
    expect(host.querySelector('[data-mobile-hub-tab="home"]')).toBeNull();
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

  it('renders TopBar SpaceTabsButton in Studio and navigates back to hub', () => {
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false });
    const onBack = vi.fn();
    act(() => root.render(createElement(TopBar, { slotRef: () => {}, onBackToHub: onBack })));
    const tabsBtn = host.querySelector<HTMLButtonElement>('.topbar-space-tabs-btn');
    expect(tabsBtn).not.toBeNull();
    expect(host.querySelector('.topbar-right [data-studio-mobile-tab]')).toBeNull();
    act(() => tabsBtn!.click());
    const back = document.querySelector<HTMLButtonElement>('[data-topbar-hub-back]');
    expect(back).not.toBeNull();
    act(() => back!.click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders StudioMobileTabs (Chat | Board) with running badge on Board', () => {
    const onChange = vi.fn();
    act(() => root.render(createElement(StudioMobileTabs, { tab: 'chat', running: 3, onChange })));
    expect(host.querySelector('.studio-mobile-badge')?.textContent).toBe('3');
    act(() => host.querySelector<HTMLButtonElement>('[data-studio-mobile-tab="board"]')!.click());
    expect(onChange).toHaveBeenCalledWith('board');
  });

  it('hides SessionSwitcher and StudioReopen on desktop in Create/Tools while keeping TopBarRightMenu and SpaceHead switcher', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    setUi({ home: false, workspace: 'chat', space: 'create', omni: false });
    act(() => root.render(createElement(
      'div',
      null,
      createElement(TopBar, { slotRef: () => {} }),
      createElement(SpaceHead, { title: 'Create' }),
    )));
    expect(host.querySelector('.session-title-btn')).toBeNull();
    expect(host.querySelector('.studio-reopen-btn')).toBeNull();
    expect(host.querySelector('.topbar-more-btn')).not.toBeNull();
    expect(host.querySelector('.space-panel-head .space-mode-switch')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('renders Full Canvas / Full Designer pill in StudioBoard for nodes and designer views', () => {
    setStudioBoard({ open: true, view: 'nodes' });
    act(() => root.render(createElement(StudioBoard)));
    const openCanvas = host.querySelector<HTMLButtonElement>('.studio-view-open');
    expect(openCanvas?.textContent).toContain('Full Canvas');
    act(() => openCanvas!.click());
    expect(useStore.getState().ui.workspace).toBe('node');

    setStudioBoard({ open: true, view: 'designer' });
    act(() => root.render(createElement(StudioBoard)));
    const openDesigner = host.querySelector<HTMLButtonElement>('.studio-view-open');
    expect(openDesigner?.textContent).toContain('Full Designer');
    act(() => openDesigner!.click());
    expect(useStore.getState().ui.workspace).toBe('designer');
  });

  it('switches between Create and Tools inside SpaceHead and opens Generations/Library sheets from TopBar portals on mobile', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    setUi({ home: false, workspace: 'chat', space: 'create' });
    act(() => root.render(createElement(
      TopbarSlotContext.Provider,
      { value: null },
      createElement(TopBar, { slotRef: () => {} }),
      createElement(SpaceFrame, {
        label: 'Create Media',
        panel: createElement(SpaceHead, { title: 'Create' }),
        board: createElement('div', { className: 'space-board' }, 'Board content'),
      }),
    )));
    expect(host.querySelector('.session-title-btn')).toBeNull();
    expect(host.querySelector('.topbar-more-btn')).toBeNull();
    expect(host.querySelector('.space-panel-head')).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[data-space-mode="tools"]')!.click());
    expect(useStore.getState().ui.space).toBe('tools');
    act(() => host.querySelector<HTMLButtonElement>('[data-space-mode="create"]')!.click());
    expect(useStore.getState().ui.space).toBe('create');

    expect(document.body.querySelector('.space-mobile-sheet')).toBeNull();
    act(() => { host.querySelector<HTMLButtonElement>('[data-space-gen-pill]')!.click(); });
    expect(document.body.querySelector('.space-mobile-sheet')?.getAttribute('aria-label')).toBe('Generations');
    act(() => { host.querySelector<HTMLButtonElement>('.space-head-actions [aria-label="Library"]')!.click(); });
    expect(document.body.querySelector('.space-mobile-sheet')?.getAttribute('aria-label')).toBe('Library');
    act(() => { document.body.querySelector<HTMLButtonElement>('.space-mobile-sheet-head [aria-label="Close"]')!.click(); });
    expect(document.body.querySelector('.space-mobile-sheet')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('uses rem units, safe-area-inset-bottom, and calm-frame tokens in mobile-hub-bar.css', () => {
    const css = readFileSync('src/styles/mobile-hub-bar.css', 'utf8');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('var(--bg-canvas)');
    expect(css).toContain('var(--active-bg)');
    expect(css).toContain('var(--active-text)');
    expect(css).not.toMatch(/\b(?!767px\b|1px\b)\d+px\b/);
  });

  it('shows Studio title in TopBar when studioHubOpen on mobile and reuses SessionSwitcherBody with onAfterPick', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    setUi({ home: false, workspace: 'chat', space: undefined, omni: false });
    act(() => root.render(createElement(TopBar, { slotRef: () => {}, studioHubOpen: true, onBackToHub: undefined })));
    expect(host.querySelector('.topbar-studio-title')?.textContent).toBe('Studio');
    expect(host.querySelector('[data-topbar-hub-back]')).toBeNull();
    expect(host.querySelector('.session-title-btn')).toBeNull();

    const onAfterPick = vi.fn();
    const onOpenAll = vi.fn();
    const activeId = useStore.getState().activeSessionId;
    act(() => root.render(createElement(SessionSwitcherBody, { activeId, autoFocusSearch: false, className: 'studio-sessions-body', onAfterPick, onOpenAll })));
    expect(host.querySelector('.studio-sessions-body .switch-top')).not.toBeNull();
    expect(host.querySelector('.studio-sessions-body .switch-search-wrap')).not.toBeNull();
    expect(host.querySelector('.studio-sessions-body .ml-foot-main')?.textContent).toContain('All sessions');
    act(() => { host.querySelector<HTMLButtonElement>('.studio-sessions-body .ml-foot-main')!.click(); });
    expect(useStore.getState().ui.panel).toBe('sessions');
    expect(onOpenAll).toHaveBeenCalledTimes(1);
    expect(onAfterPick).not.toHaveBeenCalled();
    setUi({ panel: null });
    const row = host.querySelector<HTMLButtonElement>('.switch-row');
    if (row) {
      act(() => { row.click(); });
      expect(onAfterPick).toHaveBeenCalledTimes(1);
    } else {
      act(() => { host.querySelector<HTMLButtonElement>('.switch-new-btn')!.click(); });
      expect(onAfterPick).toHaveBeenCalledTimes(1);
    }

    act(() => root.render(createElement(SessionSwitcherBody, { activeId, autoFocusSearch: false, className: 'studio-sessions-body', manageMode: true })));
    const manageBtn = host.querySelector<HTMLButtonElement>('.switch-manage-btn');
    expect(manageBtn?.textContent).toBe('Manage');
    expect(host.querySelector('.switch-new-btn')).toBeNull();
    act(() => { manageBtn!.click(); });
    const menuItems = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((b) => b.textContent);
    expect(menuItems).toEqual(['Select sessions', 'View archived']);
    act(() => { document.body.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click(); });
    expect([...host.querySelectorAll<HTMLButtonElement>('.switch-manage-btn')].map((b) => b.textContent)).toEqual(['Archive', 'Delete', 'Done']);
    vi.unstubAllGlobals();
  });

  it('GalleryPanel renders iOS-style BrowserHeader, floating Gallery/Collections dock, and Collections drill-down', () => {
    act(() => root.render(createElement(GalleryPanel)));
    expect(host.querySelector('.browser-title')?.textContent).toBe('Library');
    expect(host.querySelector('.browser-float-dock')).not.toBeNull();
    expect(host.querySelector('.browser-select-pill')?.textContent).toBe('Select');

    // Toggle Search bar from BrowserHeader
    act(() => { host.querySelector<HTMLButtonElement>('.browser-head [aria-label="Search"]')?.click(); });
    expect(host.querySelector('.browser-search input[aria-label="Search library"]')).not.toBeNull();

    // Switch to Collections via floating dock
    const colsBtn = [...host.querySelectorAll<HTMLButtonElement>('.browser-float-dock button')].find((b) => b.textContent === 'Collections');
    expect(colsBtn).toBeTruthy();
    act(() => { colsBtn!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Collections');
    expect(host.querySelector('.lib-collections')).not.toBeNull();

    // Drill into Media Types -> Images and return via Back button
    const imgRow = [...host.querySelectorAll<HTMLButtonElement>('.lib-col-row')].find((b) => b.textContent?.includes('Images'));
    expect(imgRow).toBeTruthy();
    act(() => { imgRow!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Images');
    const backBtn = host.querySelector<HTMLButtonElement>('.browser-back-btn[aria-label="Collections"]');
    expect(backBtn).not.toBeNull();
    act(() => { backBtn!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Collections');
  });

  it('SessionsPanel renders unified BrowserHeader, Search bar, and Select/Done toggle', () => {
    act(() => root.render(createElement(SessionsPanel)));
    expect(host.querySelector('.browser-title')?.textContent).toBe('Sessions');
    expect(host.querySelector('.browser-head [aria-label="New session"]')).not.toBeNull();
    expect(host.querySelector('.browser-head [aria-label="Filter and sort"]')).not.toBeNull();

    const manageBtn = host.querySelector<HTMLButtonElement>('.browser-select-pill');
    expect(manageBtn?.textContent).toBe('Manage');
    act(() => { manageBtn!.click(); });
    const selectItem = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.includes('Select'));
    expect(selectItem).toBeTruthy();
    act(() => { selectItem!.click(); });
    expect(host.querySelector('.browser-select-pill')?.textContent).toBe('Done');
    act(() => { host.querySelector<HTMLButtonElement>('.browser-select-pill')!.click(); });
    expect(host.querySelector('.browser-select-pill')?.textContent).toBe('Manage');

    act(() => { host.querySelector<HTMLButtonElement>('.browser-head [aria-label="Search"]')?.click(); });
    expect(host.querySelector('.browser-search input[aria-label="Search sessions (mobile)"]')).not.toBeNull();

    // Switch to Browse via SessionsFloatDock, drill into Favorites, and return via Back
    const browseBtn = [...host.querySelectorAll<HTMLButtonElement>('.sessions-float-dock button')].find((b) => b.textContent === 'Browse');
    expect(browseBtn).toBeTruthy();
    act(() => { browseBtn!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Browse');
    const projCard = [...host.querySelectorAll<HTMLButtonElement>('.lib-col-card')].find((b) => b.textContent?.includes('Projects'));
    expect(projCard).toBeTruthy();
    expect(projCard?.disabled).toBe(false);
    const favBtn = [...host.querySelectorAll<HTMLButtonElement>('.lib-col-card')].find((b) => b.textContent?.includes('Favorites'));
    expect(favBtn).toBeTruthy();
    act(() => { favBtn!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Favorites');
    const backBtn = host.querySelector<HTMLButtonElement>('.browser-back-btn[aria-label="Browse"]');
    expect(backBtn).not.toBeNull();
    act(() => { backBtn!.click(); });
    expect(host.querySelector('.browser-title')?.textContent).toBe('Browse');

    // Embedded Studio hub mode: titleOverride="Studio", showHeaderSearch, custom rightDockSlot
    act(() => root.render(createElement(SessionsPanel, {
      key: 'studio',
      titleOverride: 'Studio',
      showHeaderSearch: true,
      rightDockSlot: createElement('button', { type: 'button', className: 'studio-hub-fab', 'aria-label': 'New' }, '+'),
    })));
    expect(host.querySelector('.browser-title')?.textContent).toBe('Studio');
    expect(host.querySelector('.browser-head [aria-label="Search"]')).not.toBeNull();
    expect(host.querySelector('.sessions-float-dock .studio-hub-fab')).not.toBeNull();
    expect(host.querySelector('.sessions-float-dock [aria-label="Search sessions"]')).toBeNull();
  });

  it('Composer renders Flow-style MediaCapsule + dismissible mode chip above single-line composer in media modes', () => {
    act(() => setComposer({ mode: 'image' }));
    act(() => root.render(createElement(Composer)));
    expect(host.querySelector('.composer-media-bar')).not.toBeNull();
    expect(host.querySelector('.composer-strip')).toBeNull();
    expect(host.querySelector('.composer-mode-chip')?.textContent).toContain('Image');
    expect(host.querySelector('.media-capsule-btn')).not.toBeNull();
    expect(host.querySelector('.composer-prompt-row.is-compact .send-cost')).toBeNull();

    // Open MediaCapsule popover
    act(() => { host.querySelector<HTMLButtonElement>('.media-capsule-btn')!.click(); });
    expect(document.body.querySelector('.media-capsule-pop .media-capsule-foot')?.textContent).toContain('Estimated');

    // Dismiss media mode back to Agent
    act(() => { host.querySelector<HTMLButtonElement>('.composer-mode-chip button[aria-label="Back to Agent"]')!.click(); });
    expect(useStore.getState().composer.mode).toBe('agent');
    expect(host.querySelector('.composer-mode-chip')).toBeNull();
    expect(host.querySelector('.composer-media-bar.is-agent-bar')).not.toBeNull();
  });

  it('Popover renders as mobile bottom sheet when viewport <= 767 and width >= 240, and stays anchored for small menus or desktop', () => {
    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () => ({ left: 20, top: 100, right: 80, bottom: 132, width: 60, height: 32, x: 20, y: 100, toJSON: () => ({}) });
    document.body.appendChild(anchor);
    const anchorRef = { current: anchor };

    const origWidth = window.innerWidth;
    try {
      Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
      act(() => root.render(createElement(Popover, { open: true, anchor: anchorRef, onClose: () => {}, width: 260, label: 'Large picker', children: createElement('div', null, 'Sheet body') })));
      expect(document.body.querySelector('.popover.is-mobile-sheet')).not.toBeNull();
      expect(document.body.querySelector('.popover-scrim')).not.toBeNull();
      expect(document.body.querySelector('.popover-sheet-handle')).not.toBeNull();

      act(() => root.render(createElement(Popover, { open: true, anchor: anchorRef, onClose: () => {}, width: 170, label: 'Small menu', children: createElement('div', null, 'Menu body') })));
      expect(document.body.querySelector('.popover.is-mobile-sheet')).toBeNull();
      expect(document.body.querySelector('.popover-scrim')).toBeNull();

      Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
      act(() => root.render(createElement(Popover, { open: true, anchor: anchorRef, onClose: () => {}, width: 340, label: 'Desktop picker', children: createElement('div', null, 'Desktop body') })));
      expect(document.body.querySelector('.popover.is-mobile-sheet')).toBeNull();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: origWidth, configurable: true });
      anchor.remove();
    }
  });
});
