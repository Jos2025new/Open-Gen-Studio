// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { groupConsecutiveWebResearch } from '../src/components/chat/FeedList';
import { WebResearchCard } from '../src/components/chat/WebResearchCard';
import { ComposerStrip } from '../src/components/composer/ComposerChrome';
import { WebToggle } from '../src/components/composer/WebToggle';
import { SearchesBoard } from '../src/components/studio/SearchesBoard';
import { StudioBoard } from '../src/components/studio/StudioBoard';
import { ProvidersTab } from '../src/components/shell/settings/ProvidersTab';
import { WebSearchPluginsSection } from '../src/components/shell/settings/WebSearchPluginsSection';
import { TooltipLayer } from '../src/components/ui/TooltipLayer';
import type { WebResearchFeedItem } from '../src/engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, WEB_TOGGLE_HINT, setWebResearch } from '../src/engine/webResearch';
import { getStudioBoard, reloadStudioBoard, setStudioBoard } from '../src/lib/studioBoard';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  reloadStudioBoard();
  setWebResearch(false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  setWebResearch(false);
  vi.restoreAllMocks();
});

describe('WebToggle compact icon UI & accessible privacy tooltip', () => {
  it('renders icon-only button without permanent hint banner under composer, and exposes honest privacy notice on focus/tooltip', async () => {
    expect(WEB_TOGGLE_HINT).toBe(
      'Las consultas visibles se envían a buscadores públicos, que pueden registrar la consulta y tu IP. No uses información confidencial.',
    );

    await act(async () => {
      root.render(createElement('div', null, createElement(ComposerStrip), createElement(TooltipLayer)));
    });
    const btn = host.querySelector<HTMLButtonElement>('.web-toggle-btn')!;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute('aria-label')).toBe('Web search');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('data-tip')).toBe(WEB_TOGGLE_HINT);
    expect(btn.getAttribute('aria-description')).toBe(WEB_TOGGLE_HINT);
    expect(btn.textContent?.trim()).toBe('');

    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.className).toContain('is-active');
    expect(host.querySelector('.web-research-hint')).toBeNull();
    expect(host.textContent).not.toContain(WEB_TOGGLE_HINT);

    await act(async () => {
      btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 15));
    });
    const tooltip = document.body.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe(WEB_TOGGLE_HINT);

    await act(async () => {
      btn.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });

  it('supports standalone WebToggle rendering', async () => {
    await act(async () => { root.render(createElement(WebToggle)); });
    const btn = host.querySelector<HTMLButtonElement>('.web-toggle-btn')!;
    expect(btn.textContent?.trim()).toBe('');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('WebResearchCard collapsible UI & Studio Board integration', () => {
  it('starts collapsed with outline when done, expands full extracts on click, and opens Studio Board on Searches', async () => {
    const baseItem: WebResearchFeedItem = {
      id: 'wr_1',
      type: 'web_research',
      createdAt: Date.now(),
      workspace: 'chat',
      question: 'Tauri v2 changes',
      queriesSent: ['Tauri v2 changelog'],
      status: 'running',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [],
    };
    const sessionId = useStore.getState().activeSessionId;

    await act(async () => {
      root.render(createElement(WebResearchCard, { item: baseItem, sessionId }));
    });
    expect(host.querySelector('.web-research-provider')?.textContent).toBe('Scaff');
    expect(host.textContent).toContain('Tauri v2 changelog');
    expect(host.textContent).toContain(WEB_RESEARCH_NOTICE);
    expect(host.querySelector('.web-research-stop')).not.toBeNull();
    expect(host.querySelector('.web-research-board-btn')).toBeNull();

    const tavilyDone: WebResearchFeedItem = {
      ...baseItem,
      provider: 'tavily-keyless',
      status: 'done',
      elapsedMs: 142,
      cachedCount: 1,
      sources: [
        {
          id: 1,
          title: 'Tauri 2.0 Release',
          url: 'https://v2.tauri.app/release/',
          domain: 'v2.tauri.app',
          publishedAt: '2026-05-01',
          snippet: 'New mobile and IPC architecture.',
          state: 'snippet',
          queryIndex: 0,
          used: true,
        },
        {
          id: 2,
          title: 'Unsafe Link Blocked',
          url: 'javascript:alert(1)',
          domain: 'evil.example',
          snippet: 'Ignored snippet.',
          state: 'snippet',
          queryIndex: 1,
          used: false,
        },
      ],
    };

    await act(async () => {
      root.render(createElement(WebResearchCard, { item: tavilyDone, sessionId }));
    });
    expect(host.querySelector('.web-research-stop')).toBeNull();
    expect(host.querySelector('.web-research-provider')?.textContent).toBe('Tavily keyless');

    // Collapsed by default: single header line only (no outline or full snippets until expanded)
    expect(host.querySelector('.web-research-outline')).toBeNull();
    expect(host.querySelector('.web-research-sources')).toBeNull();
    expect(host.textContent).not.toContain('New mobile and IPC architecture.');

    // Expand card -> starts on Outline view (max 2 rows)
    const foldBtn = host.querySelector<HTMLButtonElement>('.web-research-fold-btn')!;
    expect(foldBtn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { foldBtn.click(); });
    expect(foldBtn.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('.web-research-outline')).not.toBeNull();
    expect(host.querySelector('.web-research-sources')).toBeNull();
    const outlineRows = [...host.querySelectorAll('.web-outline-row')];
    expect(outlineRows).toHaveLength(2);
    expect(outlineRows[0].textContent).toContain('Tauri 2.0 Release');
    expect(outlineRows[0].textContent).toContain('v2.tauri.app');
    expect(outlineRows[0].textContent).toContain('Citada');
    expect(outlineRows[1].textContent).toContain('No citada');
    const outlineLinks = [...host.querySelectorAll<HTMLAnchorElement>('a.web-outline-link')];
    expect(outlineLinks).toHaveLength(1);
    expect(outlineLinks[0].href).toBe('https://v2.tauri.app/release/');

    // Switch to full extracts via per-row expand button
    const rowExpand = host.querySelector<HTMLButtonElement>('button[aria-label="Ver extracto 1"]')!;
    await act(async () => { rowExpand.click(); });
    expect(host.querySelector('.web-research-sources')).not.toBeNull();
    expect(host.querySelector('.web-source.is-focused')?.textContent).toContain('Tauri 2.0 Release');
    expect(host.textContent).toContain('New mobile and IPC architecture.');
    expect(host.textContent).toContain('2026-05-01');
    const fullLinks = [...host.querySelectorAll<HTMLAnchorElement>('a.web-source-link')];
    expect(fullLinks).toHaveLength(1);
    expect(fullLinks[0].href).toBe('https://v2.tauri.app/release/');

    // Collapse back to single line
    await act(async () => { foldBtn.click(); });
    expect(host.querySelector('.web-research-sources')).toBeNull();
    expect(host.querySelector('.web-research-outline')).toBeNull();

    // Open in Studio Board -> Searches tab focusing item id
    setStudioBoard({ open: false, view: 'assets' });
    const boardBtn = host.querySelector<HTMLButtonElement>('.web-research-board-btn')!;
    await act(async () => { boardBtn.click(); });
    expect(getStudioBoard()).toEqual({ open: true, width: 400, view: 'searches', focusSearchId: 'wr_1' });
  });

  it('caps expanded outline to 2 rows and offers direct Searches shortcut for remaining sources', async () => {
    const sid = useStore.getState().activeSessionId;
    const item: WebResearchFeedItem = {
      id: 'wr_many',
      type: 'web_research',
      createdAt: Date.now(),
      workspace: 'chat',
      question: 'Gemini models',
      queriesSent: ['Google Gemini 2026'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [1, 2, 3, 4].map((id) => ({
        id,
        title: `Result ${id}`,
        url: `https://example.com/${id}`,
        domain: 'example.com',
        snippet: `Snippet ${id}`,
        state: 'snippet',
        queryIndex: 0,
        used: id <= 2,
      })),
    };

    await act(async () => {
      root.render(createElement(WebResearchCard, { item, sessionId: sid }));
    });
    expect(host.querySelectorAll('.web-outline-row')).toHaveLength(0);
    const foldBtn = host.querySelector<HTMLButtonElement>('.web-research-fold-btn')!;
    await act(async () => { foldBtn.click(); });
    expect(host.querySelectorAll('.web-outline-row')).toHaveLength(2);
    const moreBtn = host.querySelector<HTMLButtonElement>('.web-outline-more')!;
    expect(moreBtn).not.toBeNull();
    expect(moreBtn.textContent).toContain('+2 resultados');
    expect(moreBtn.textContent).toContain('Searches');

    setStudioBoard({ open: false, view: 'assets' });
    await act(async () => { moreBtn.click(); });
    expect(getStudioBoard()).toEqual({ open: true, width: 400, view: 'searches', focusSearchId: 'wr_many' });
  });
});

describe('SearchesBoard & StudioBoard Searches tab', () => {
  it('renders clean empty state when active session has no web searches', async () => {
    const sid = useStore.getState().activeSessionId;
    useStore.setState((st) => ({
      sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [] } },
    }));

    await act(async () => {
      root.render(createElement(SearchesBoard));
    });
    expect(host.querySelector('.searches-board.is-empty')).not.toBeNull();
    expect(host.textContent).toContain('Sin búsquedas en esta sesión');
  });

  it('lists session searches newest-first inside StudioBoard Searches tab with outline and Todas/Citadas filter', async () => {
    const sid = useStore.getState().activeSessionId;
    const older: WebResearchFeedItem = {
      id: 'wr_old',
      type: 'web_research',
      createdAt: 1000,
      workspace: 'chat',
      question: 'Node LTS status',
      queriesSent: ['Node.js LTS release'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'freeserp',
      citedIds: [1],
      sources: [
        { id: 1, title: 'Node Releases', url: 'https://nodejs.org/en/about/previous-releases', domain: 'nodejs.org', snippet: 'Node 22 LTS active.', state: 'snippet', queryIndex: 0, used: true },
        { id: 2, title: 'Blog post', url: 'https://blog.example/node', domain: 'blog.example', snippet: 'Extra uncited blog.', state: 'snippet', queryIndex: 0, used: false },
      ],
    };
    const newer: WebResearchFeedItem = {
      id: 'wr_new',
      type: 'web_research',
      createdAt: 2000,
      workspace: 'chat',
      question: 'Scaff search API',
      queriesSent: ['scaff search api'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [
        { id: 1, title: 'Scaff Docs', url: 'https://search.scaff.dev', domain: 'search.scaff.dev', snippet: 'Keyless search API.', state: 'snippet', queryIndex: 0, used: false },
      ],
    };
    useStore.setState((st) => ({
      sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [older, newer] } },
    }));
    setStudioBoard({ open: true, view: 'searches', focusSearchId: 'wr_old' });

    await act(async () => {
      root.render(createElement(StudioBoard));
    });

    const tabs = [...host.querySelectorAll<HTMLButtonElement>('.studio-view')];
    expect(tabs.map((t) => t.textContent)).toEqual(['Generations', 'Nodes', 'Designer', 'Searches']);
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');

    // Default view is Searches: grouped by question, newest-first, no redundant top outline box
    const viewTabs = [...host.querySelectorAll<HTMLButtonElement>('.searches-view-tab')];
    expect(viewTabs.map((t) => t.textContent)).toEqual(['Searches', 'Outline']);
    expect(viewTabs[0].getAttribute('aria-selected')).toBe('true');
    expect(host.querySelector('.searches-diagram')).toBeNull();
    expect(host.querySelector('[data-search-id="wr_old"]')?.className).toContain('is-focused');

    // Filter to Citadas only (wr_old is open via focusSearchId)
    const citedBtn = [...host.querySelectorAll<HTMLButtonElement>('.searches-filter-btn')].find((b) => b.textContent === 'Citadas')!;
    await act(async () => { citedBtn.click(); });
    expect(host.textContent).toContain('Node Releases');
    expect(host.textContent).not.toContain('Extra uncited blog.');

    // Switch to Outline: diagrams each question and encloses its results, foldable per branch
    await act(async () => { viewTabs[1].click(); });
    const treeNodes = [...host.querySelectorAll<HTMLButtonElement>('.searches-tree-node')];
    expect(treeNodes).toHaveLength(2);
    expect(treeNodes[0].textContent).toContain('Scaff search API');
    expect(treeNodes[0].textContent).toContain('Scaff');
    expect(treeNodes[1].textContent).toContain('Node LTS status');
    expect(treeNodes[1].textContent).toContain('FreeSerp');
    const beforeLeaves = host.querySelectorAll('.searches-tree-leaf').length;
    expect(beforeLeaves).toBeGreaterThanOrEqual(2);

    // Fold first branch in Outline -> hides its leaves; unfold restores them
    const foldBtns = [...host.querySelectorAll<HTMLButtonElement>('.searches-tree-fold')];
    expect(foldBtns[0].getAttribute('aria-expanded')).toBe('true');
    await act(async () => { foldBtns[0].click(); });
    expect(foldBtns[0].getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelectorAll('.searches-tree-leaf').length).toBeLessThan(beforeLeaves);
    await act(async () => { foldBtns[0].click(); });
    expect(foldBtns[0].getAttribute('aria-expanded')).toBe('true');

    // Click newest question node in Outline -> jumps to Searches, opens wr_new, updates focusSearchId
    await act(async () => { treeNodes[0].click(); });
    expect(getStudioBoard().focusSearchId).toBe('wr_new');
    expect(host.querySelector('[data-search-id="wr_new"]')?.className).toContain('is-focused');
    expect(host.textContent).toContain('Ninguna fuente citada en esta búsqueda.');
  });

  it('allows folding searches by chevron and auto-folds previous search when a newer one arrives', async () => {
    const sid = useStore.getState().activeSessionId;
    const first: WebResearchFeedItem = {
      id: 'wr_first',
      type: 'web_research',
      createdAt: 1000,
      workspace: 'chat',
      question: 'First query',
      queriesSent: ['first query'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [{ id: 1, title: 'First source', url: 'https://first.example', domain: 'first.example', snippet: 'First snippet.', state: 'snippet', queryIndex: 0, used: true }],
    };
    const second: WebResearchFeedItem = {
      id: 'wr_second',
      type: 'web_research',
      createdAt: 2000,
      workspace: 'chat',
      question: 'Second query',
      queriesSent: ['second query'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [{ id: 1, title: 'Second source', url: 'https://second.example', domain: 'second.example', snippet: 'Second snippet.', state: 'snippet', queryIndex: 0, used: true }],
    };

    useStore.setState((st) => ({
      sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [first] } },
    }));
    await act(async () => { root.render(createElement(SearchesBoard)); });

    const firstToggle = host.querySelector<HTMLButtonElement>('[data-search-id="wr_first"] .searches-entry-toggle')!;
    expect(firstToggle.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('First snippet.');

    // Fold manually with chevron
    await act(async () => { firstToggle.click(); });
    expect(firstToggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).not.toContain('First snippet.');

    // Re-open, then append a newer search -> previous auto-folds and newer opens
    await act(async () => { firstToggle.click(); });
    expect(firstToggle.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      useStore.setState((st) => ({
        sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [first, second] } },
      }));
    });

    expect(host.querySelector('[data-search-id="wr_first"] .searches-entry-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[data-search-id="wr_second"] .searches-entry-toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('Second snippet.');
    expect(host.textContent).not.toContain('First snippet.');
  });
});

describe('Settings -> Models & Access Web Search plugins (optional & collapsed by default)', () => {
  it('starts collapsed as Keyless without requiring keys or polluting LLM providers, and reveals the 4 plugins on expand', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/x/store/keys') {
        return new Response(JSON.stringify({
          providers: {
            langsearch: { set: false },
            tavily: { set: false },
            exa: { set: false },
            consensus: { set: false },
          },
          warning: '',
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
    });
    await act(async () => {
      root.render(createElement(ProvidersTab));
    });
    // Not mixed into LLM/media API providers
    expect(host.querySelector('[data-provider-status="tavily"]')).toBeNull();
    expect(host.querySelector('[data-provider="tavily"]')).toBeNull();
    expect(host.querySelector('[data-provider="langsearch"]')).toBeNull();

    // Collapsed by default: single discreet header with Keyless badge, plugin rows hidden
    expect(host.textContent).toContain('Web Search plugins (optional)');
    expect(host.querySelector('[data-web-search-plugins-count]')?.textContent).toBe('Keyless');
    expect(host.querySelector('[data-web-search-plugin="langsearch"]')).toBeNull();
    expect(host.textContent).not.toContain('LangSearch');
    expect(host.textContent).not.toContain('Consensus');

    // Expand -> shows the 4 plugins in priority order
    const toggleBtn = host.querySelector<HTMLButtonElement>('[aria-label="Expand Web Search plugins"]')!;
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { toggleBtn.click(); });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    const pluginIds = [...host.querySelectorAll('[data-web-search-plugin]')].map((el) => el.getAttribute('data-web-search-plugin'));
    expect(pluginIds).toEqual(['langsearch', 'tavily', 'exa', 'consensus']);
    expect(host.textContent).toContain('1. LangSearch');
    expect(host.textContent).toContain('2. Tavily');
    expect(host.textContent).toContain('3. Exa');
    expect(host.textContent).toContain('4. Consensus · Science');
    expect(host.textContent).toContain('Detect from environment');
  });
});

describe('WebResearchCard live focus, strict runId/agentNodeId grouping & mixed provenance', () => {
  it('auto-focuses newly added running search in grouped card, preserves manual tab switch, and re-focuses on a newer search', async () => {
    const sid = useStore.getState().activeSessionId;
    const s1: WebResearchFeedItem = {
      id: 'wr_g1',
      type: 'web_research',
      createdAt: 1000,
      workspace: 'chat',
      meta: { runId: 'run_1', agentNodeId: 'main' },
      question: 'First question',
      queriesSent: ['first outgoing query'],
      status: 'done',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [
        { id: 1, title: 'S1', url: 'https://one.example/a', domain: 'one.example', snippet: 'Snippet 1', state: 'snippet', queryIndex: 0, provider: 'scaff' },
      ],
    };
    const s2: WebResearchFeedItem = {
      id: 'wr_g2',
      type: 'web_research',
      createdAt: 2000,
      workspace: 'chat',
      meta: { runId: 'run_1', agentNodeId: 'main' },
      question: 'Second question',
      queriesSent: ['second live query'],
      status: 'running',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [],
    };
    const s3: WebResearchFeedItem = {
      id: 'wr_g3',
      type: 'web_research',
      createdAt: 3000,
      workspace: 'chat',
      meta: { runId: 'run_1', agentNodeId: 'main' },
      question: 'Third question',
      queriesSent: ['third live query'],
      status: 'running',
      scope: 'snippets-only',
      provider: 'scaff',
      sources: [],
    };

    useStore.setState((st) => ({
      sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [s1] } },
    }));
    await act(async () => {
      root.render(createElement(WebResearchCard, { item: s1, items: [s1], sessionId: sid }));
    });

    // Second search arrives in running state -> auto-selected so its outgoing query is immediately visible
    await act(async () => {
      useStore.setState((st) => ({
        sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [s1, s2] } },
      }));
      root.render(createElement(WebResearchCard, { item: s2, items: [s1, s2], sessionId: sid }));
    });
    const tabs2 = [...host.querySelectorAll<HTMLButtonElement>('.web-research-tab')];
    expect(tabs2).toHaveLength(2);
    expect(tabs2[1].getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('second live query');

    // User manually switches back to tab #1 -> stays on tab #1
    await act(async () => { tabs2[0].click(); });
    expect(tabs2[0].getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('first outgoing query');

    // Third search arrives -> pulls focus to newest search #3
    await act(async () => {
      useStore.setState((st) => ({
        sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [s1, s2, s3] } },
      }));
      root.render(createElement(WebResearchCard, { item: s3, items: [s1, s2, s3], sessionId: sid }));
    });
    const tabs3 = [...host.querySelectorAll<HTMLButtonElement>('.web-research-tab')];
    expect(tabs3).toHaveLength(3);
    expect(tabs3[2].getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('third live query');
  });

  it('groups consecutive web_research items only when runId is non-empty and both runId and agentNodeId match', () => {
    const mk = (id: string, meta?: WebResearchFeedItem['meta']): WebResearchFeedItem => ({
      id, type: 'web_research', createdAt: 1000, workspace: 'chat', meta,
      question: id, queriesSent: [id], status: 'done', scope: 'snippets-only', provider: 'scaff', sources: [],
    });
    const grouped = groupConsecutiveWebResearch([
      mk('a1', { runId: 'r1', agentNodeId: 'agent_a' }),
      mk('a2', { runId: 'r1', agentNodeId: 'agent_a' }),
      mk('b1', { runId: 'r1', agentNodeId: 'agent_b' }),
      mk('c1', { runId: 'r2', agentNodeId: 'agent_b' }),
      mk('d1'),
      mk('d2'),
    ]);
    expect(grouped).toHaveLength(5);
    expect(grouped.map((r) => (!Array.isArray(r) && !('type' in r) ? r.items.length : 0))).toEqual([2, 1, 1, 1, 1]);
  });

  it('displays mixed provenance and optional plugin labels in WebResearchCard and SearchesBoard', async () => {
    const sid = useStore.getState().activeSessionId;
    const cases: Array<{ item: WebResearchFeedItem; expected: string }> = [
      {
        expected: 'Scaff + FreeSerp',
        item: {
          id: 'wr_mix', type: 'web_research', createdAt: 5000, workspace: 'chat',
          question: 'Mixed provider search', queriesSent: ['alpha', 'beta'], status: 'done', scope: 'snippets-only',
          provider: 'scaff', providers: ['scaff', 'freeserp'],
          sources: [
            { id: 1, title: 'Alpha', url: 'https://alpha.example', domain: 'alpha.example', snippet: 'From Scaff', state: 'snippet', queryIndex: 0, provider: 'scaff' },
            { id: 2, title: 'Beta', url: 'https://beta.example', domain: 'beta.example', snippet: 'From FreeSerp', state: 'snippet', queryIndex: 1, provider: 'freeserp' },
          ],
        },
      },
      {
        expected: 'Consensus + LangSearch',
        item: {
          id: 'wr_plugins', type: 'web_research', createdAt: 6000, workspace: 'chat',
          question: 'Keyed plugins search', queriesSent: ['llm long context'], status: 'done', scope: 'snippets-only',
          provider: 'consensus', providers: ['consensus', 'langsearch'],
          sources: [
            { id: 1, title: 'Paper', url: 'https://doi.org/10.1000/a', domain: 'doi.org', snippet: 'Academic takeaway.', state: 'snippet', queryIndex: 0, provider: 'consensus' },
            { id: 2, title: 'Article', url: 'https://blog.example/a', domain: 'blog.example', snippet: 'Highlight.', state: 'snippet', queryIndex: 0, provider: 'langsearch' },
          ],
        },
      },
    ];
    for (const { item, expected } of cases) {
      useStore.setState((st) => ({ sessions: { ...st.sessions, [sid]: { ...st.sessions[sid], feed: [item] } } }));
      await act(async () => { root.render(createElement(WebResearchCard, { item, sessionId: sid })); });
      expect(host.querySelector('.web-research-provider')?.textContent?.trim()).toBe(expected);
      await act(async () => { root.render(createElement(SearchesBoard)); });
      expect(host.querySelector('.searches-entry-meta')?.textContent).toContain(expected);
    }
  });

  it('WebSearchPluginsSection: Detect -> Import -> Remove restores Import and Results per search uses aria-pressed', async () => {
    let saved = false;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input, init) => {
      const u = String(input);
      const m = init?.method ?? 'GET';
      if (u === '/x/store/keys' && m === 'GET') {
        return new Response(JSON.stringify({ providers: { langsearch: saved ? { set: true, last4: '1111' } : { set: false } } }), { status: 200 });
      }
      if (u === '/x/store/keys/env/probe') {
        return new Response(JSON.stringify({ detected: [{ provider: 'langsearch', envVar: 'LANGSEARCH_API_KEY', last4: '1111', alreadySaved: saved, sameAsSaved: saved }] }), { status: 200 });
      }
      if (u === '/x/store/keys/env/import') {
        saved = true;
        return new Response(JSON.stringify({ imported: [{ provider: 'langsearch', envVar: 'LANGSEARCH_API_KEY' }], providers: { langsearch: { set: true, last4: '1111' } }, warning: 'keys.json fallback' }), { status: 200 });
      }
      if (u === '/x/store/keys/langsearch' && m === 'DELETE') {
        saved = false;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    try {
      await act(async () => { root.render(createElement(WebSearchPluginsSection)); });
      const toggle = host.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
      expect(toggle.getAttribute('aria-controls')).toBe('web-search-plugins-body');
      await act(async () => { toggle.click(); });

      const group = host.querySelector('[data-web-search-max-sources] .searches-filter')!;
      expect(group.getAttribute('role')).toBe('group');
      const btns = [...group.querySelectorAll('button')];
      expect(btns.every((b) => b.getAttribute('role') !== 'radio' && b.hasAttribute('aria-pressed'))).toBe(true);

      const findBtn = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === t);
      await act(async () => { findBtn('Detect from environment')?.click(); });
      const row = () => host.querySelector('[data-web-env-provider="langsearch"]')!;
      expect(row().textContent).toContain('Import');
      await act(async () => { row().querySelector('button')?.click(); });
      expect(row().querySelector('[aria-label="Saved"]')).not.toBeNull();
      await act(async () => { findBtn('Remove')?.click(); });
      expect(row().querySelector('button')?.textContent?.trim()).toBe('Import');
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
