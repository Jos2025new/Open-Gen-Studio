// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/idb')>();
  return {
    ...actual,
    stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
    cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
    deleteAssetBlobs: async () => undefined,
    peekAssetUrl: () => undefined,
    loadAssetUrl: async () => undefined,
  };
});
vi.mock('../src/components/ui/AssetMedia', () => ({
  AssetMedia: ({ assetId }: { assetId: string }) => createElement('span', { 'data-asset': assetId }),
}));

import { SessionRow, sessionStats } from '../src/components/shell/SessionRow';
import { SessionsBrowse } from '../src/components/shell/SessionsBrowse';
import { SPACES } from '../src/components/shell/navModel';
import { DesignerIcon, Network } from '../src/components/ui/icons';
import { setIconSet } from '../src/lib/theme';
import { SidebarCustomizeEditor, SidebarNav } from '../src/components/shell/SidebarNav';
import {
  ALL_SIDEBAR_IDS,
  DEFAULT_SIDEBAR_LAYOUT,
  ESSENTIAL_SIDEBAR_IDS,
  SIDEBAR_LAYOUT_KEY,
  normalizeSidebarLayout,
  readSidebarLayout,
  reorderSidebarItem,
  resetSidebarLayout,
  toggleSidebarItem,
  type SidebarItemId,
} from '../src/components/shell/sidebarLayout';
import { createSession, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const initialStore = useStore.getState();
let host: HTMLDivElement;
let root: Root;

const click = (el: Element | null | undefined) => act(() => {
  if (!el) throw new Error('Expected element to click');
  (el as HTMLElement).click();
});

function setupDom() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
}

beforeEach(() => {
  localStorage.clear();
  act(() => setIconSet('lucide'));
  useStore.setState(initialStore, true);
  setupDom();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  localStorage.clear();
  act(() => setIconSet('lucide'));
  useStore.setState(initialStore, true);
});

describe('S1 adversarial: SessionRow + SessionsBrowse list mode', () => {
  function seedSessionAndStore() {
    const rich = createSession('Rich Session');
    rich.createdAt = 1000;
    rich.updatedAt = 2000;
    rich.pinned = true;
    rich.graph.nodes.push({ id: 'n1' } as never, { id: 'n2' } as never);
    rich.docs.push({ id: 'doc1', name: 'Poster', width: 100, height: 100, layers: [], createdAt: 1000, updatedAt: 2000 } as never);
    rich.feed.push({ id: 'm1', type: 'user', text: 'make pic', mode: 'image', workspace: 'chat', createdAt: 1500, attachments: [] });

    const blank = createSession('Blank Session');
    blank.createdAt = 500;
    blank.updatedAt = 600;
    blank.userHidden = true;

    const archived = createSession('Archived Session');
    archived.createdAt = 700;
    archived.updatedAt = 800;
    archived.archived = true;

    const projectId = 'proj-s1';
    rich.projectId = projectId;

    const generations = {
      g1: {
        id: 'g1',
        sessionId: rich.id,
        kind: 'image' as const,
        mode: 'image' as const,
        status: 'done' as const,
        createdAt: 1600,
        actualUsd: 0.42,
        estimate: { usd: 0.42 },
      },
    };

    const assets = {
      a1: {
        id: 'a1',
        sessionId: rich.id,
        kind: 'image' as const,
        name: 'hero.png',
        createdAt: 1700,
      },
    };

    useStore.setState((st) => ({
      ...st,
      activeSessionId: blank.id,
      sessions: { [rich.id]: rich, [blank.id]: blank, [archived.id]: archived },
      generations: generations as never,
      assets: assets as never,
      projects: {
        [projectId]: {
          id: projectId,
          name: 'Brand Alpha',
          icon: 'folder',
          color: '#3b82f6',
          createdAt: 100,
          updatedAt: 200,
        },
      } as never,
    }));

    return { rich, blank, archived, projectId, stats: sessionStats(assets as never, generations as never) };
  }

  function assertCleanListRow(rowEl: Element, opts: { active?: boolean } = {}) {
    expect(rowEl.querySelector('[role="checkbox"]')).toBeNull();
    expect(rowEl.querySelector('.pc-check')).toBeNull();
    expect(rowEl.querySelectorAll('[class*="pc-col-"]')).toHaveLength(0);
    expect(rowEl.textContent).not.toContain('—');

    const directButtons = [...rowEl.querySelectorAll<HTMLButtonElement>('.pc-tools > button')];
    const labels = directButtons.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(labels).toEqual(opts.active ? ['Session actions'] : ['Continue', 'Session actions']);
    for (const forbidden of ['Hide', 'Unhide', 'Archive session', 'Restore session', 'Pin', 'Unpin']) {
      expect(rowEl.querySelector(`button[aria-label="${forbidden}"]`)).toBeNull();
    }

    const summary = rowEl.querySelector('.pc-info-sub')?.textContent?.trim();
    expect(summary).toBeTruthy();
  }

  it('view="list" with selecting=false renders summary & menu actions without checkboxes, loose buttons, .pc-col-* or orphan dashes', () => {
    const { rich, blank, stats } = seedSessionAndStore();
    function LiveRow({ id, active }: { id: string; active: boolean }) {
      const s = useStore((st) => st.sessions[id]);
      return createElement(SessionRow, {
        session: s,
        active,
        stats: stats.get(id),
        selecting: false,
        selected: false,
        view: 'list',
        basis: 'updated',
      });
    }

    act(() => {
      root.render(
        createElement(
          'div',
          null,
          createElement(LiveRow, { id: rich.id, active: false }),
          createElement(LiveRow, { id: blank.id, active: true }),
        ),
      );
    });

    const rows = [...host.querySelectorAll('.sess-row')];
    expect(rows).toHaveLength(2);
    assertCleanListRow(rows[0], { active: false });
    assertCleanListRow(rows[1], { active: true });

    expect(rows[0].querySelector('.pc-info-sub')?.textContent).toBe('Image · 1 gen · 2 nodes · 1 design · $0.42');
    expect(rows[1].querySelector('.pc-info-sub')?.textContent).toBe('empty');

    click(rows[0].querySelector('button[aria-label="Session actions"]'));
    const menuLabels = [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.trim());
    expect(menuLabels).toEqual(['Project: Brand Alpha', 'Rename', 'Unpin', 'Archive session', 'Hide', 'Delete']);

    click([...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.trim() === 'Unpin'));
    expect(useStore.getState().sessions[rich.id].pinned).toBe(false);

    click(rows[0].querySelector('button[aria-label="Session actions"]'));
    const menuAfterUnpin = [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.trim());
    expect(menuAfterUnpin).toContain('Pin');

    click([...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.trim() === 'Archive session'));
    expect(useStore.getState().sessions[rich.id].archived).toBe(true);

    click(rows[0].querySelector('button[aria-label="Session actions"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.trim() === 'Hide'));
    expect(useStore.getState().sessions[rich.id].userHidden).toBe(true);
  });

  it('view="list" with selecting=true renders checkbox and toggles selection instead of opening or renaming', () => {
    const { rich, stats } = seedSessionAndStore();
    const onToggle = vi.fn();
    const onOpen = vi.fn();

    act(() => {
      root.render(
        createElement(SessionRow, {
          session: rich,
          active: false,
          stats: stats.get(rich.id),
          selecting: true,
          selected: false,
          view: 'list',
          basis: 'updated',
          onToggle,
          onOpen,
        }),
      );
    });

    const checkbox = host.querySelector<HTMLElement>('.sess-row [role="checkbox"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox?.getAttribute('aria-checked')).toBe('false');

    click(checkbox);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    click(host.querySelector('.sess-row .session-main'));
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onOpen).not.toHaveBeenCalled();

    act(() => {
      host.querySelector('.sess-row .session-main')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(host.querySelector('input[aria-label="Session title"]')).toBeNull();

    act(() => {
      root.render(
        createElement(SessionRow, {
          session: rich,
          active: false,
          stats: stats.get(rich.id),
          selecting: true,
          selected: true,
          view: 'list',
          basis: 'updated',
          onToggle,
        }),
      );
    });
    expect(host.querySelector('.sess-row [role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');
  });

  it('SessionsBrowse in view="list" renders clean SessionRows across favorites, archived, hidden and project folders', () => {
    const { projectId } = seedSessionAndStore();

    for (const path of [
      { kind: 'favorites' as const },
      { kind: 'archived' as const },
      { kind: 'hidden' as const },
      { kind: 'project' as const, projectId },
    ]) {
      act(() => {
        root.render(
          createElement(SessionsBrowse, {
            path,
            view: 'list',
            sort: { by: 'date', asc: false },
            cols: 4,
            fileType: 'all',
            onChangeFileType: () => {},
            query: '',
            pinnedCount: 1,
            archivedCount: 1,
            hiddenCount: 1,
            onNavigate: () => {},
            createOpen: false,
            onCloseCreate: () => {},
            onRequestCreate: () => {},
          }),
        );
      });

      const rows = [...host.querySelectorAll('.sess-row')];
      expect(rows.length).toBeGreaterThan(0);
      for (const rowEl of rows) {
        assertCleanListRow(rowEl, { active: rowEl.classList.contains('is-active') });
      }
    }

    // Root browse in view="list" hides Recent files checkboxes until Manage -> Select files
    act(() => {
      root.render(
        createElement(SessionsBrowse, {
          path: { kind: 'root' },
          view: 'list',
          sort: { by: 'date', asc: false },
          cols: 4,
          fileType: 'all',
          onChangeFileType: () => {},
          query: '',
          pinnedCount: 1,
          archivedCount: 1,
          hiddenCount: 1,
          onNavigate: () => {},
          createOpen: false,
          onCloseCreate: () => {},
          onRequestCreate: () => {},
        }),
      );
    });
    expect(host.querySelectorAll('.browse-file-row')).toHaveLength(1);
    expect(host.querySelector('.browse-file-check')).toBeNull();
    click(host.querySelector('button[aria-label="Manage recent files"], .browse-recent-actions button:not(.browse-type-btn)'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.includes('Select files')));
    expect(host.querySelector('.browse-file-check')).not.toBeNull();
  });
});

describe('S2 adversarial: DesignerIcon, Nodes, Sparkles purge', () => {
  it('DesignerIcon renders <svg viewBox="0 0 24 24"> with D-ruler + pencil paths across lucide, phosphor and obra', () => {
    const expectedPaths = [
      'M3 19H21',
      'M3 19A9 9 0 0 1 21 19',
      'M11 19V17.2',
      'M14 19V16.8',
      'M17 19V17.2',
      'M17.8 3.6A1.7 1.7 0 0 1 20.2 6L7.8 18.4L4.5 20L5.6 16.2Z',
    ];

    act(() => {
      root.render(createElement(DesignerIcon, { size: 20, className: 'probe-designer' }));
    });

    for (const set of ['lucide', 'phosphor', 'obra'] as const) {
      act(() => setIconSet(set));
      const svg = host.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg?.getAttribute('fill')).toBe('none');
      expect(svg?.getAttribute('stroke')).toBe('currentColor');
      expect(svg?.classList.contains('lucide-designer-icon')).toBe(true);
      expect(svg?.classList.contains('probe-designer')).toBe(true);

      const dList = [...(svg?.querySelectorAll('path') ?? [])].map((p) => p.getAttribute('d'));
      expect(dList).toEqual(expectedPaths);
    }
  });

  it('SPACES defines Nodes (canvas -> node -> Network) and Designer (DesignerIcon)', () => {
    const nodes = SPACES.find((s) => s.id === 'canvas');
    const designer = SPACES.find((s) => s.id === 'designer');
    const studio = SPACES.find((s) => s.id === 'studio');

    expect(studio?.label).toBe('Studio');
    expect(studio?.workspace).toBe('chat');

    expect(nodes).toBeDefined();
    expect(nodes?.label).toBe('Nodes');
    expect(nodes?.workspace).toBe('node');
    expect(nodes?.icon).toBe(Network);

    expect(designer).toBeDefined();
    expect(designer?.label).toBe('Designer');
    expect(designer?.workspace).toBe('designer');
    expect(designer?.icon).toBe(DesignerIcon);
  });

  it('static regression guard: Sparkles does not reappear in src/components/ outside ProjectIcons.tsx and ui/icon*', () => {
    const componentsRoot = existsSync(join('src', 'components'))
      ? join('src', 'components')
      : join('ogs-studio-icons-sidebar', 'src', 'components');
    const violations: string[] = [];

    function walk(dir: string) {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        let sub: string[] | null = null;
        try {
          sub = readdirSync(full);
        } catch {
          sub = null;
        }
        if (sub !== null) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry)) continue;
        const rel = full.slice(componentsRoot.length + 1).replace(/\\/g, '/');
        if (rel === 'projects/ProjectIcons.tsx' || /^ui\/icon/.test(rel)) continue;
        const src = readFileSync(full, 'utf8');
        if (/\bSparkles\b/.test(src)) violations.push(rel);
      }
    }

    walk(componentsRoot);
    expect(violations).toEqual([]);
  });
});

describe('S3 adversarial: sidebarLayout.ts + SidebarNav.tsx', () => {
  it('normalizes corrupted localStorage payloads without duplicates, lost items, or hidden studio', () => {
    for (const raw of ['{broken', 'null', '123', '[]', JSON.stringify({ order: ['bogus', 'studio', 'studio'], hidden: ['studio', 'bogus'] })]) {
      localStorage.setItem(SIDEBAR_LAYOUT_KEY, raw);
      const layout = readSidebarLayout();
      expect(layout.order).toHaveLength(ALL_SIDEBAR_IDS.length);
      expect(new Set(layout.order).size).toBe(ALL_SIDEBAR_IDS.length);
      for (const id of ALL_SIDEBAR_IDS) expect(layout.order).toContain(id);
      for (const ess of ESSENTIAL_SIDEBAR_IDS) expect(layout.hidden).not.toContain(ess);
      expect(layout.hidden).not.toContain('bogus');
    }

    const custom = normalizeSidebarLayout({
      order: ['bogus', 'studio', 'studio', 'omni', 99, null],
      hidden: ['studio', 'bogus', 'designer', 'designer'],
    });
    expect(custom.order).toEqual([
      'studio',
      'omni',
      'create',
      'library',
      'projects',
      'canvas',
      'designer',
      'designs',
      'brand-library',
    ]);
    expect(custom.hidden).toEqual(['designer']);
  });

  it('pure helpers protect studio, ignore invalid/equal IDs without mutating, and reset to default', () => {
    const base = {
      order: [...ALL_SIDEBAR_IDS],
      hidden: ['omni'] as SidebarItemId[],
    };
    const baseSnapshot = JSON.stringify(base);

    expect(toggleSidebarItem(base, 'studio')).toEqual(base);
    expect(toggleSidebarItem(base, 'bogus' as SidebarItemId)).toEqual(base);
    expect(reorderSidebarItem(base, 'studio', 'studio')).toEqual(base);
    expect(reorderSidebarItem(base, 'bogus' as SidebarItemId, 'create')).toEqual(base);
    expect(reorderSidebarItem(base, 'create', 'bogus' as SidebarItemId)).toEqual(base);
    expect(JSON.stringify(base)).toBe(baseSnapshot);

    const moved = reorderSidebarItem(base, 'brand-library', 'studio');
    expect(moved.order[0]).toBe('brand-library');
    expect(moved.order[1]).toBe('studio');
    expect(JSON.stringify(base)).toBe(baseSnapshot);

    const reset = resetSidebarLayout();
    expect(reset).toEqual(DEFAULT_SIDEBAR_LAYOUT);
    expect(reset.order).not.toBe(DEFAULT_SIDEBAR_LAYOUT.order);
  });

  for (const wide of [false, true]) {
    it(`SidebarNav (wide=${String(wide)}) handles corrupted localStorage, drag-and-drop reorder, Customize hide & Reset default`, () => {
      localStorage.setItem(
        SIDEBAR_LAYOUT_KEY,
        JSON.stringify({ order: ['bogus', 'studio', 'studio'], hidden: ['studio', 'bogus'] }),
      );

      act(() => root.render(createElement('div', null, createElement(SidebarNav, { wide }), createElement(SidebarCustomizeEditor))));

      const visibleOrder = () =>
        [...host.querySelectorAll<HTMLElement>('[data-sidebar-item]')].map((el) => el.dataset.sidebarItem);

      const dragItem = wide ? 'designer' : 'library';
      expect(visibleOrder()[0]).toBe('studio');
      expect(visibleOrder()).toContain(dragItem);

      // Drag item onto 'studio'
      const source = host.querySelector<HTMLButtonElement>(`[data-sidebar-item="${dragItem}"]`)!;
      const target = host.querySelector<HTMLButtonElement>('[data-sidebar-item="studio"]')!;
      act(() => source.dispatchEvent(new Event('dragstart', { bubbles: true })));
      act(() => target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true })));
      act(() => target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true })));

      expect(visibleOrder()[0]).toBe(dragItem);
      expect(visibleOrder()[1]).toBe('studio');
      expect(JSON.parse(localStorage.getItem(SIDEBAR_LAYOUT_KEY)!).order.slice(0, 2)).toEqual([dragItem, 'studio']);

      // Drop onto self should be a no-op
      const selfBtn = host.querySelector<HTMLButtonElement>('[data-sidebar-item="studio"]')!;
      act(() => selfBtn.dispatchEvent(new Event('dragstart', { bubbles: true })));
      act(() => selfBtn.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true })));
      expect(visibleOrder().slice(0, 2)).toEqual([dragItem, 'studio']);

      // Also verify dataTransfer fallback when React draggingId wasn't set
      const dndItem = wide ? 'omni' : 'create';
      const dndDrop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      dndDrop.dataTransfer = { getData: () => dndItem, types: ['text/plain'] };
      act(() => host.querySelector('[data-sidebar-item="studio"]')!.dispatchEvent(dndDrop));
      expect(visibleOrder().indexOf(dndItem)).toBe(1);

      // Customize sidebar editor (in Settings -> Look) syncs live with SidebarNav
      const dialog = host.querySelector('[aria-label="Customize sidebar"]')!;
      expect(dialog).not.toBeNull();

      // Try hiding Studio -> stays checked and visible
      const studioSwitch = [...dialog.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find((b) =>
        b.textContent?.includes('Studio'),
      )!;
      click(studioSwitch);
      expect(studioSwitch.getAttribute('aria-checked')).toBe('true');
      expect(host.querySelector('[data-sidebar-item="studio"]')).not.toBeNull();

      // Hide optional items (Omnicanvas + Projects) -> disappear from bar (and hides .nav-projects in wide mode)
      const omniSwitch = [...dialog.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find((b) =>
        b.textContent?.includes('Omnicanvas'),
      )!;
      click(omniSwitch);
      expect(omniSwitch.getAttribute('aria-checked')).toBe('false');
      expect(host.querySelector('[data-sidebar-item="omni"]')).toBeNull();

      const projectsSwitch = [...dialog.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find((b) =>
        b.textContent?.includes('Projects'),
      )!;
      click(projectsSwitch);
      expect(projectsSwitch.getAttribute('aria-checked')).toBe('false');
      expect(host.querySelector('[data-sidebar-item="projects"]')).toBeNull();
      if (wide) expect(host.querySelector('.nav-projects')).toBeNull();
      expect(readSidebarLayout().hidden).toEqual(['projects', 'omni']);

      // Reset default restores optional item and default order
      const resetBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === 'Reset default',
      )!;
      expect(resetBtn.disabled).toBe(false);
      click(resetBtn);

      expect(readSidebarLayout()).toEqual(DEFAULT_SIDEBAR_LAYOUT);
      if (wide) {
        expect(host.querySelector('.nav-projects')).not.toBeNull();
      } else {
        expect(host.querySelector('[data-sidebar-item="projects"]')).not.toBeNull();
      }
      expect(visibleOrder()).toEqual(
        wide ? ALL_SIDEBAR_IDS.filter((id) => id !== 'projects') : ['studio', 'create', 'library', 'projects'],
      );
      expect(resetBtn.disabled).toBe(true);
    });
  }
});
