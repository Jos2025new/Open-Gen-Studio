// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.hoisted(() => Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));
vi.mock('../src/engine/catalog', async (orig) => ({
  ...(await orig<typeof import('../src/engine/catalog')>()),
  loadCatalogs: vi.fn(async () => undefined),
  loadLlmCatalog: vi.fn(async () => undefined),
}));

import { NoticeView } from '../src/components/chat/FeedList';
import { resolveProfileModelSubtitle } from '../src/components/chat/ChatHeader';
import { AgentModelControls } from '../src/components/composer/AgentModelControls';
import { SendDirect } from '../src/components/composer/SendDirect';
import { ConnectedProviders } from '../src/components/shell/ConnectedProviders';
import { ProvidersTab } from '../src/components/shell/settings/ProvidersTab';
import { SpendConfirm } from '../src/components/ui/SpendConfirm';
import { createDefaultProfile } from '../src/store/chatProfiles';
import { sendAgentMessage, retryAgentTurn } from '../src/engine/agent/conversation';
import { llmTurn } from '../src/engine/agent/llmTurn';
import { useAlerts } from '../src/engine/alerts';
import { askAgain, llmCallEstimate } from '../src/engine/budget';
import type { NoticeFeedItem } from '../src/engine/types';
import { createSession, setSettings, useStore } from '../src/store/store';
import { mainThread } from './helpers/threads';

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

const initial = useStore.getState();
let host: HTMLDivElement;
let root: Root;

const enc = new TextEncoder();
const line = (x: unknown) => enc.encode(`data: ${JSON.stringify(x)}\n\n`);
const sse = (chunks: unknown[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        chunks.forEach((x) => c.enqueue(line(x)));
        c.enqueue(enc.encode('data: [DONE]\n\n'));
        c.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
const dropped = (chunks: unknown[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        chunks.forEach((x) => c.enqueue(line(x)));
      },
      pull(c) {
        c.error(new TypeError('network error'));
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );

function render(el: React.ReactElement) {
  act(() => {
    root.render(el);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  const s = createSession('chat');
  askAgain(s.id);
  useAlerts.setState({ alerts: [] });
  useStore.setState({
    ...initial,
    activeSessionId: s.id,
    spentUsd: 0,
    spendLog: [],
    tickets: {},
    sessions: {
      [s.id]: { ...s, feed: [], noAskOverLimit: false, agents: mainThread({ history: [], questionRound: 0, notes: [], busy: false }) },
    },
    settings: {
      ...initial.settings,
      budgetOn: false,
      budgetUsd: 25,
      budgetNoAsk: false,
      budgetAccepted: null,
      openrouterFreeOnly: false,
      activeHostAccountId: '',
      keys: { openrouter: '', fal: '', nanogpt: 'k-nano', atlas: '', nvidia: '' },
      agent: { ...initial.settings.agent, provider: 'nanogpt', model: 'unpriced-a', showThinking: false },
    },
    catalog: {
      ...initial.catalog,
      llmStatus: { ...initial.catalog.llmStatus, nanogpt: 'ready', openrouter: 'ready', host_account: 'ready' },
      llm: {
        ...initial.catalog.llm,
        nanogpt: [
          { id: 'unpriced-a', name: 'Model A', tools: true, vision: true },
          { id: 'unpriced-b', name: 'Model B', tools: true, vision: true },
        ],
        host_account: [
          { id: 'host:codex/gpt-6-sol', name: 'Codex · GPT-6 Sol', tools: true, vision: true },
        ],
      },
    },
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useAlerts.setState({ alerts: [] });
});

describe('1. Consolidated error card per failed chat turn', () => {
  it('shows a single feed notice with title, cause, and collapsible unknown charge; no duplicate composer alerts until Retry is pressed', async () => {
    vi.stubGlobal('fetch', async () => dropped([{ choices: [{ delta: { content: 'Parti' } }] }]));
    const sid = useStore.getState().activeSessionId;

    await sendAgentMessage('hello');

    const notices = useStore.getState().sessions[sid].feed.filter((f): f is NoticeFeedItem => f.type === 'notice');
    expect(notices).toHaveLength(1);
    expect(useAlerts.getState().alerts).toHaveLength(0);

    const card = notices[0];
    expect(card.level).toBe('error');
    expect(card.uncertainLlmTicketId).toBe(`llm:${card.meta?.runId}`);

    render(createElement(NoticeView, { item: card, sessionId: sid }));
    expect(host.querySelector('.notice-title')?.textContent).toBe('NanoGPT request failed');
    expect(host.querySelector('.notice-cause')?.textContent).toContain('connection lost');
    expect(host.textContent).not.toContain('may charge you again');
    expect(host.textContent).not.toContain('Resend anyway');

    const toggle = host.querySelector('button.notice-unknown-toggle') as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).not.toContain('Record unknown charge');

    act(() => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const recBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Record unknown charge'))!;
    expect(recBtn).toBeTruthy();

    act(() => recBtn.click());
    expect(host.querySelector('button.notice-unknown-toggle')).toBeNull();
    expect(useStore.getState().spendLog.some((e) => e.unknownPrice)).toBe(true);

    // Clicking Retry on a card that still has an uncertain charge shows Resend anyway only on click.
    vi.stubGlobal('fetch', async () => dropped([]));
    await sendAgentMessage('second');
    const secondCard = useStore.getState().sessions[sid].feed.filter((f): f is NoticeFeedItem => f.type === 'notice').at(-1)!;
    expect(useAlerts.getState().alerts).toHaveLength(0);
    await retryAgentTurn(sid, secondCard.id);
    expect(useAlerts.getState().alerts).toHaveLength(1);
    expect(useAlerts.getState().alerts[0].text).toContain('may charge you again');
    expect(useAlerts.getState().alerts[0].actions?.map((a) => a.label)).toEqual(['Resend anyway', 'Cancel']);
  });

  it('does not append "Retrying may charge you again" to an empty/length error notice before Retry is clicked', async () => {
    vi.stubGlobal('fetch', async () => sse([{ choices: [{ delta: {}, finish_reason: 'length' }] }]));
    const sid = useStore.getState().activeSessionId;
    await sendAgentMessage('hola');
    const notices = useStore.getState().sessions[sid].feed.filter((f): f is NoticeFeedItem => f.type === 'notice');
    expect(notices).toHaveLength(1);
    expect(notices[0].text).not.toContain('Retrying may charge you again');
    expect(useAlerts.getState().alerts).toHaveLength(0);
  });
});

describe('2. Don’t ask again persistence, short unknown-price copy, and Account subscriptions', () => {
  it('renders concise 1-2 line unknown-price text in SpendConfirm without the 4-line brick', () => {
    setSettings({ budgetOn: true, budgetUsd: 25 });
    render(
      createElement(SpendConfirm, {
        title: 'Generate',
        estimate: { usd: null, approximate: true },
        onConfirm: () => undefined,
        onCancel: () => undefined,
      }),
    );
    const meta = host.querySelector('.spend-meta')?.textContent ?? '';
    const warn = host.querySelector('.spend-warn')?.textContent ?? '';
    expect(meta).toContain('Unpublished price');
    expect(meta).not.toContain('it is not published in advance. With your limit on');
    expect(warn).toContain('The price of this run is unknown');
    expect(warn).not.toContain('Nothing running is stopped');
  });

  it('persists Don’t ask again across model switches in the same session for both chat and SendDirect, while still recording real network failures', async () => {
    const sid = useStore.getState().activeSessionId;
    setSettings({ budgetOn: true, budgetUsd: 25 });
    useStore.setState((s) => ({
      composer: {
        ...s.composer,
        mode: 'image',
        text: 'a cat',
        image: { ...s.composer.image, modelRef: 'nanogpt::img-a' },
      },
      catalog: {
        ...s.catalog,
        models: {
          ...s.catalog.models,
          'nanogpt::img-a': { ref: 'nanogpt::img-a', provider: 'nanogpt', id: 'img-a', name: 'Img A', kind: 'image', acceptsText: true, acceptsImage: false, tags: [] },
          'nanogpt::img-b': { ref: 'nanogpt::img-b', provider: 'nanogpt', id: 'img-b', name: 'Img B', kind: 'image', acceptsText: true, acceptsImage: false, tags: [] },
        },
        schemas: {
          ...s.catalog.schemas,
          'nanogpt::img-a': { ref: 'nanogpt::img-a', source: 'catalog', params: [], slots: { promptRequired: true } },
          'nanogpt::img-b': { ref: 'nanogpt::img-b', source: 'catalog', params: [], slots: { promptRequired: true } },
        },
      },
      sessions: {
        ...s.sessions,
        [sid]: {
          ...s.sessions[sid],
          agents: mainThread({ history: [{ role: 'user', content: 'hi' }], questionRound: 0, notes: [], busy: false }),
        },
      },
    }));

    let llmPosts = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'POST' && !String(url).includes('/x/store')) {
        llmPosts++;
        return sse([{ choices: [{ delta: { content: 'ok' } }] }]);
      }
      return new Response('{}', { status: 200 });
    }));

    // 1. Chat turn hits unknown-price budget check -> click Don't ask again.
    await llmTurn(sid, 'chat', { route: 'new', agentNodeId: 'main' });
    expect(llmPosts).toBe(0);
    const dontAsk = useAlerts.getState().alerts[0]?.actions?.find((a) => a.label === 'Don\u2019t ask again');
    expect(dontAsk).toBeDefined();
    dontAsk!.run();
    await vi.waitFor(() => expect(llmPosts).toBe(1));

    // 2. Switch to another unpriced model in the same session -> no repeat prompt.
    setSettings({ agent: { ...useStore.getState().settings.agent, model: 'unpriced-b' } });
    await llmTurn(sid, 'chat', { route: 'new', agentNodeId: 'main' });
    expect(llmPosts).toBe(2);
    expect(useAlerts.getState().alerts).toHaveLength(0);

    // 3. Switch to unpriced media model in SendDirect -> does not re-open SpendConfirm popover.
    render(createElement(SendDirect, { kind: 'image' }));
    act(() => {
      useStore.setState((s) => ({ composer: { ...s.composer, image: { ...s.composer.image, modelRef: 'nanogpt::img-b' } } }));
    });
    const sendBtn = host.querySelector('button.send-btn') as HTMLButtonElement;
    act(() => sendBtn.click());
    expect(document.body.querySelector('.spend')).toBeNull();

    // 4. Real network failure on unpriced-b still surfaces unknown charge inside the error card.
    vi.stubGlobal('fetch', async () => dropped([]));
    await sendAgentMessage('will fail');
    const errCard = useStore.getState().sessions[sid].feed.filter((f): f is NoticeFeedItem => f.type === 'notice').at(-1)!;
    expect(errCard.uncertainLlmTicketId).toBe(`llm:${errCard.meta?.runId}`);
  });

  it('treats host_account subscriptions as $0 API spend and never warns about $25 limit', async () => {
    const sid = useStore.getState().activeSessionId;
    setSettings({
      budgetOn: true,
      budgetUsd: 25,
      activeHostAccountId: 'codex',
      agent: { ...useStore.getState().settings.agent, provider: 'host_account', model: 'host:codex/gpt-6-sol' },
    });
    useStore.setState((s) => ({
      sessions: {
        ...s.sessions,
        [sid]: {
          ...s.sessions[sid],
          agents: mainThread({ history: [{ role: 'user', content: 'hi' }], questionRound: 0, notes: [], busy: false }),
        },
      },
    }));

    expect(llmCallEstimate('host_account', 'host:codex/gpt-6-sol')).toEqual({ usd: 0, approximate: false });

    const fetchSpy = vi.fn(async (url: unknown) => {
      if (String(url).includes('/x/store/accounts/chat')) {
        return sse([{ choices: [{ delta: { content: 'Sub reply' } }] }]);
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    await llmTurn(sid, 'chat', { route: 'new', agentNodeId: 'main' });
    expect(useAlerts.getState().alerts).toHaveLength(0);
    expect(useStore.getState().sessions[sid].feed.some((f) => f.type === 'assistant' && f.text === 'Sub reply')).toBe(true);
  });
});

describe('3. Connection & Models & Access hierarchy', () => {
  it('distinguishes Connected vs In use in ConnectedProviders and provides a 1-click Use button for OpenRouter', () => {
    setSettings({
      keys: { ...useStore.getState().settings.keys, openrouter: 'sk-or-test' },
      agent: { ...useStore.getState().settings.agent, provider: 'offline', model: '' },
    });

    render(createElement(ConnectedProviders, { providers: ['openrouter'], onAdd: () => undefined }));
    expect(host.textContent).toContain('Local offline');
    expect(host.textContent).toContain('Connected');
    const useBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Use') as HTMLButtonElement;
    expect(useBtn).toBeTruthy();

    act(() => useBtn.click());
    expect(useStore.getState().settings.agent.provider).toBe('openrouter');
    expect(host.textContent).toContain('In use');
    expect(host.textContent).not.toContain('Local offline');
  });

  it('clarifies Free agent models only as an optional filter and mentions connected AI access providers in API keys', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 }));
    setSettings({
      keys: { openrouter: 'sk-or-test', fal: '', nanogpt: '', atlas: '', nvidia: '' },
      agent: { ...useStore.getState().settings.agent, provider: 'openrouter', model: 'openrouter/free' },
    });

    await act(async () => {
      render(createElement(ProvidersTab));
    });

    expect(host.textContent).toContain('Optional filter for OpenRouter models');
    expect(host.textContent).toContain('does not connect or activate your API key');

    const apiSection = host.querySelector('section[aria-label="API keys"]')!;
    expect(apiSection.textContent).toContain('OpenRouter connected in AI access');
    expect(apiSection.textContent).not.toContain('No extra keys saved');
  });

  it('auto-activates a newly saved LLM API key when starting from Local offline and updates ChatHeader + AgentModelControls immediately', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ mask: 'sk-or-****abcd' }), { status: 200 }));
    setSettings({
      keys: { openrouter: '', fal: '', nanogpt: '', atlas: '', nvidia: '' },
      agent: { ...useStore.getState().settings.agent, provider: 'offline', model: '' },
    });
    useStore.setState((s) => ({
      catalog: {
        ...s.catalog,
        llm: {
          ...s.catalog.llm,
          openrouter: [{ id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', tools: true, vision: true }],
        },
      },
    }));

    render(createElement(ConnectedProviders, { providers: ['openrouter'], onAdd: () => undefined }));
    const input = host.querySelector<HTMLInputElement>('input[aria-label="OpenRouter API key"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'sk-or-new-key');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const after = useStore.getState().settings;
    expect(after.agent.provider).toBe('openrouter');
    expect(after.agent.model).toBe('openai/gpt-6-luna');
    const sub = resolveProfileModelSubtitle(createDefaultProfile(), after.agent, (p) => Boolean(after.keys[p as keyof typeof after.keys]));
    expect(sub).not.toContain('Local offline');
    expect(sub).toBe('gpt-6-luna · Composer');

    render(createElement(AgentModelControls));
    const chip = host.querySelector('button.models-chip') as HTMLButtonElement;
    act(() => chip.click());
    expect(document.body.textContent).toContain('GPT-6 Luna');
  });

  it('collapses long technical error diagnostics and web-search incompatibility details inside <details> Mostrar más', () => {
    const sid = useStore.getState().activeSessionId;
    const longErr: NoticeFeedItem = {
      id: 'fd-long',
      createdAt: 1,
      workspace: 'chat',
      type: 'notice',
      level: 'error',
      text: 'Account: Claude Code sign-in check failed. CLI process exited with code 1 and stderr details about expired local token path',
    };
    render(createElement(NoticeView, { item: longErr, sessionId: sid }));
    expect(host.querySelector('.notice-title')?.textContent).toBe('Account request failed');
    expect(host.querySelector('.notice-cause')?.textContent).toBe('Claude Code sign-in check failed');
    const details = host.querySelector('details.notice-more')!;
    expect(details).toBeTruthy();
    expect(details.querySelector('summary')?.textContent).toBe('Mostrar más');
    expect(details.querySelector('.notice-more-body')?.textContent).toContain('expired local token path');
  });
});
