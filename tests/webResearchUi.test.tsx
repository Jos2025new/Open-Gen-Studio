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
import { WebResearchHint, WebToggle } from '../src/components/composer/WebToggle';
import type { WebResearchFeedItem } from '../src/engine/planFeedTypes';
import { WEB_RESEARCH_NOTICE, WEB_TOGGLE_HINT, setWebResearch } from '../src/engine/webResearch';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setWebResearch(false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  setWebResearch(false);
});

describe('WebToggle & WebResearchHint UI', () => {
  it('starts off, toggles on to show privacy legend, and toggles back off', async () => {
    await act(async () => {
      root.render(createElement('div', null, createElement(WebToggle), createElement(WebResearchHint)));
    });
    const btn = host.querySelector<HTMLButtonElement>('.web-toggle-btn')!;
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(host.textContent).not.toContain(WEB_TOGGLE_HINT);

    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(host.textContent).toContain(WEB_TOGGLE_HINT);

    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(host.textContent).not.toContain(WEB_TOGGLE_HINT);
  });
});

describe('WebResearchCard UI', () => {
  it('renders queriesSent, Stop button while running, scope notice, numbered sources, used vs unused, and safe links', async () => {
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
    expect(host.textContent).toContain('[1]');
    expect(host.textContent).toContain('Tauri 2.0 Release');
    expect(host.textContent).toContain('v2.tauri.app');
    expect(host.textContent).toContain('2026-05-01');
    expect(host.textContent).toContain('Usada');
    expect(host.textContent).toContain('No utilizada');
    const links = [...host.querySelectorAll<HTMLAnchorElement>('a.web-source-link')];
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe('https://v2.tauri.app/release/');
  });
});
