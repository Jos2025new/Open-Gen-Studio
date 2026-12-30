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

import { WebResearchCard } from '../src/components/chat/WebResearchCard';
import { ComposerStrip } from '../src/components/composer/ComposerChrome';
import { WebToggle } from '../src/components/composer/WebToggle';
import { ProvidersTab } from '../src/components/shell/settings/ProvidersTab';
import { TooltipLayer } from '../src/components/ui/TooltipLayer';
import type { WebResearchFeedItem } from '../src/engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, WEB_TOGGLE_HINT, setWebResearch } from '../src/engine/webResearch';
import { setSettings, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setWebResearch(false);
  setSettings({ keys: { ...useStore.getState().settings.keys, tavily: '' } });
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
  it('renders icon-only button without permanent hint banner under composer, and exposes privacy notice on focus/tooltip', async () => {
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

    // Toggling ON keeps layout clean (no permanent hint box under composer)
    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.className).toContain('is-active');
    expect(host.querySelector('.web-research-hint')).toBeNull();
    expect(host.textContent).not.toContain(WEB_TOGGLE_HINT);

    // Keyboard focus triggers accessible tooltip without shifting layout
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

describe('WebResearchCard UI', () => {
  it('renders queriesSent, Stop while running, provider badge (Tavily vs Tavily keyless), citations, and safe links', async () => {
    const sessionId = useStore.getState().activeSessionId;
    const runningItem: WebResearchFeedItem = {
      id: 'wr_1',
      type: 'web_research',
      createdAt: Date.now(),
      workspace: 'chat',
      question: 'Tauri v2 changes',
      queriesSent: ['Tauri v2 changelog', 'Tauri v2 release notes'],
      status: 'running',
      scope: 'snippets-only',
      provider: 'tavily-keyless',
      sources: [],
    };
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sessionId]: { ...st.sessions[sessionId], feed: [runningItem] },
      },
    }));

    await act(async () => {
      root.render(createElement(WebResearchCard, { item: runningItem, sessionId }));
    });
    expect(host.textContent).toContain('Tavily keyless');
    expect(host.textContent).toContain('Tauri v2 changelog');
    expect(host.textContent).toContain('Tauri v2 release notes');
    expect(host.textContent).toContain(WEB_RESEARCH_NOTICE);
    const stopBtn = host.querySelector<HTMLButtonElement>('.web-research-stop');
    expect(stopBtn).not.toBeNull();
    await act(async () => { stopBtn!.click(); });
    const updated = useStore.getState().sessions[sessionId].feed.find((f) => f.id === 'wr_1') as WebResearchFeedItem;
    expect(updated.status).toBe('canceled');

    const doneItem: WebResearchFeedItem = {
      ...runningItem,
      provider: 'tavily',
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
      root.render(createElement(WebResearchCard, { item: doneItem, sessionId }));
    });
    expect(host.querySelector('.web-research-stop')).toBeNull();
    expect(host.querySelector('.web-research-provider')?.textContent).toBe('Tavily');
    expect(host.textContent).toContain('[1]');
    expect(host.textContent).toContain('Tauri 2.0 Release');
    expect(host.textContent).toContain('v2.tauri.app');
    expect(host.textContent).toContain('2026-05-01');
    expect(host.textContent).toContain('Citada');
    expect(host.textContent).toContain('No citada');
    const links = [...host.querySelectorAll<HTMLAnchorElement>('a.web-source-link')];
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://v2.tauri.app/release/');
  });
});

describe('Settings -> Models & Access Tavily free API key UI', () => {
  it('saves and disconnects a free Tavily API key via /x/store/keys/tavily', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/x/store/accounts/probe') return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
      if (url === '/x/store/keys/tavily' && init?.method === 'PUT') {
        return new Response(JSON.stringify({ mask: 'ogs:****8899' }), { status: 200 });
      }
      if (url === '/x/store/keys/tavily' && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    });

    await act(async () => {
      root.render(createElement(ProvidersTab));
    });

    const tavilySlot = host.querySelector('[data-provider-status="tavily"]')!;
    expect(tavilySlot).not.toBeNull();
    expect(tavilySlot.textContent).toContain('Tavily');
    expect(tavilySlot.textContent).toContain('Web search · Free tier 1 000/mes');

    const addBtn = [...tavilySlot.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add key') as HTMLButtonElement;
    expect(addBtn).toBeDefined();
    await act(async () => { addBtn.click(); });

    const input = host.querySelector<HTMLInputElement>('input[aria-label="Tavily API key"]')!;
    expect(input).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'tvly-free-key-8899');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/x/store/keys/tavily',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ key: 'tvly-free-key-8899' }) }),
    );
    expect(useStore.getState().settings.keys.tavily).toBe('ogs:****8899');

    const doneBtn = [...host.querySelectorAll('[data-tavily-row="editing"] button')].find((b) => b.textContent?.trim() === 'Done') as HTMLButtonElement;
    await act(async () => { doneBtn.click(); });

    const disconnectBtn = [...host.querySelectorAll('[data-provider-status="tavily"] button')].find(
      (b) => b.textContent?.trim() === 'Disconnect',
    ) as HTMLButtonElement;
    expect(disconnectBtn).toBeDefined();
    await act(async () => {
      disconnectBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledWith('/x/store/keys/tavily', expect.objectContaining({ method: 'DELETE' }));
    expect(useStore.getState().settings.keys.tavily).toBe('');
  });
});
