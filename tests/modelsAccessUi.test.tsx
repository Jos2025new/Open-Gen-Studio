// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));
vi.mock('../src/engine/catalog', async (orig) => ({
  ...(await orig<object>()),
  loadCatalogs: async () => undefined,
  loadLlmCatalog: async () => undefined,
}));

import { AccessBadge, accessKindForLlm } from '../src/components/ui/AccessBadge';
import { LlmFilterBar, LlmRowBody, filterLlmWithFree } from '../src/components/ui/LlmFilters';
import { AgentModelControls } from '../src/components/composer/AgentModelControls';
import { ProfileLlmPicker } from '../src/components/chat/ProfileLlmPicker';
import { SettingsPanel } from '../src/components/shell/SettingsPanel';
import { ProvidersTab } from '../src/components/shell/settings/ProvidersTab';
import { LocalGatewaysSection } from '../src/components/shell/settings/LocalGatewaysSection';
import { WelcomeModal, openWelcomeGuide } from '../src/components/shell/WelcomeModal';
import type { LlmModel } from '../src/engine/providers/llm';
import { DEFAULT_SETTINGS, setCatalog, setSettings, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

const initialSettings = useStore.getState().settings;
const initialUi = useStore.getState().ui;

let host: HTMLDivElement;
let root: Root;

function render(el: React.ReactElement) {
  act(() => {
    root.render(el);
  });
}

beforeEach(() => {
  localStorage.clear();
  setSettings({
    ...initialSettings,
    keys: { ...initialSettings.keys, nvidia: '' },
    localGateways: [],
    activeLocalGatewayId: undefined,
    openrouterFreeOnly: false,
    agent: { ...initialSettings.agent },
  });
  setUi({ ...initialUi, settingsOpen: false });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.restoreAllMocks();
});

describe('AccessBadge & accessKindForLlm', () => {
  it('renders compact accessible pills for Subscription, Free, API, and Local', () => {
    render(
      createElement(
        'div',
        null,
        createElement(AccessBadge, { kind: 'subscription' }),
        createElement(AccessBadge, { kind: 'free' }),
        createElement(AccessBadge, { kind: 'api' }),
        createElement(AccessBadge, { kind: 'local' }),
      ),
    );
    const pills = [...host.querySelectorAll('.access-badge')];
    expect(pills.map((p) => p.textContent)).toEqual(['Subscription', 'Free', 'API', 'Local']);
    expect(pills.map((p) => p.getAttribute('data-access'))).toEqual(['subscription', 'free', 'api', 'local']);
    expect(pills.map((p) => p.getAttribute('aria-label'))).toEqual([
      'Access: Subscription',
      'Access: Free',
      'Access: API',
      'Access: Local',
    ]);
  });

  it('classifies offline, local_gateway, nvidia, free OpenRouter, and paid API models accurately', () => {
    expect(accessKindForLlm('offline')).toBe('local');
    expect(accessKindForLlm('local_gateway', { id: 'qwen3:8b' })).toBe('local');
    expect(accessKindForLlm('nvidia', { id: 'meta/llama-3.3-70b-instruct' })).toBe('free');
    expect(accessKindForLlm('openrouter', { id: 'openrouter/free' })).toBe('free');
    expect(accessKindForLlm('openrouter', { id: 'google/gemma-3-27b-it:free', inputPrice: 0.1, outputPrice: 0.2 })).toBe('free');
    expect(accessKindForLlm('openrouter', { id: 'zero/priced', inputPrice: 0, outputPrice: 0 })).toBe('free');
    expect(accessKindForLlm('openrouter', { id: 'openai/gpt-6-luna', inputPrice: 0.5, outputPrice: 1.5 })).toBe('api');
    expect(accessKindForLlm('nanogpt', { id: 'openai/gpt-6-luna', inputPrice: 0, outputPrice: 0 })).toBe('api');
    expect(accessKindForLlm('atlas', { id: 'qwen/qwen3.8-max' })).toBe('api');
  });
});

describe('SettingsPanel & ProvidersTab (Models & Access)', () => {
  it('renames the providers tab to Models & Access while preserving persisted value "providers"', () => {
    render(createElement(SettingsPanel));
    const tabs = [...host.querySelectorAll('.set-nav [role="tab"]')];
    expect(tabs[0]?.textContent).toBe('Models & Access');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');

    act(() => {
      (tabs[1] as HTMLElement).click();
    });
    expect(localStorage.getItem('ogs:settings-tab')).toBe('"agent"');

    act(() => {
      (tabs[0] as HTMLElement).click();
    });
    expect(localStorage.getItem('ogs:settings-tab')).toBe('"providers"');
  });

  it('renders Accounts & agents, Free & API providers, Local gateways, and Notifications', async () => {
    const oauthSpy = vi.fn();
    window.addEventListener('ogs:openrouter-oauth', oauthSpy);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ mask: 'ogs:****abcd' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );

    render(createElement(ProvidersTab));

    const groups = [...host.querySelectorAll('.set-group-head')].map((h) => h.textContent);
    expect(groups).toEqual(['AI access', 'Accounts on this computer', 'Local apps', 'MCP servers', 'API keys', 'Notifications']);

    // Wave 2 account slots (friendly labels, no dev jargon)
    const slots = [...host.querySelectorAll('[data-account-slot]')].map((el) => el.textContent);
    expect(slots.some((t) => t?.includes('Antigravity'))).toBe(true);
    expect(slots.some((t) => t?.includes('Codex / ChatGPT'))).toBe(true);
    expect(slots.some((t) => t?.includes('Claude Code'))).toBe(true);

    // OpenRouter free-only toggle & friendly Continue button
    const freeToggle = host.querySelector('[role="switch"][aria-label="Free models only (:free)"]') as HTMLButtonElement;
    expect(freeToggle).not.toBeNull();
    expect(host.querySelector('.prov-sub-toggle')?.getAttribute('title')).toContain('Keeps your agent on $0 models');
    act(() => freeToggle.click());
    expect(useStore.getState().settings.openrouterFreeOnly).toBe(true);

    const oauthBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Sign in')!;
    expect(oauthBtn).toBeDefined();
    act(() => oauthBtn.click());
    expect(oauthSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener('ogs:openrouter-oauth', oauthSpy);

    // On-demand NVIDIA NIM key field opens only when requested (no 4 empty forms by default)
    expect(host.querySelector('[data-provider="nvidia"]')).toBeNull();
    const addNvidiaBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add key') as HTMLButtonElement;
    expect(addNvidiaBtn).toBeDefined();
    act(() => addNvidiaBtn.click());
    const nvidiaRow = host.querySelector('[data-provider="nvidia"]')!;
    expect(nvidiaRow).not.toBeNull();
    expect(nvidiaRow.querySelector('a')?.getAttribute('href')).toBe('https://build.nvidia.com');
    const nvidiaInput = nvidiaRow.querySelector('input[aria-label="NVIDIA NIM (Dev credits) API key"]') as HTMLInputElement;
    expect(nvidiaInput).not.toBeNull();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(nvidiaInput, 'nvapi-secret-abcd');
      nvidiaInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      nvidiaInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/x/store/keys/nvidia',
      expect.objectContaining({ method: 'PUT' }),
    );
  });
});

describe('LocalGatewaysSection', () => {
  it('adds via presets, tests connection, activates local_gateway, toggles, and removes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ data: [{ id: 'm1' }, { id: 'm2' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    render(createElement(LocalGatewaysSection));

    const addBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add') as HTMLButtonElement;
    act(() => addBtn.click());

    // Preset chips
    const freellmChip = [...host.querySelectorAll('.gw-preset-chip')].find((b) => b.textContent === 'FreeLLMAPI') as HTMLButtonElement;
    expect(freellmChip).toBeDefined();
    act(() => freellmChip.click());

    const nameInput = host.querySelector('input[aria-label="Gateway name"]') as HTMLInputElement;
    const urlInput = host.querySelector('input[aria-label="Gateway base URL"]') as HTMLInputElement;
    expect(nameInput.value).toBe('FreeLLMAPI');
    expect(urlInput.value).toBe('http://127.0.0.1:3001/v1');

    const saveBtn = [...host.querySelectorAll('button[type="submit"]')].find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement;
    act(() => saveBtn.click());

    const savedList = useStore.getState().settings.localGateways ?? [];
    expect(savedList).toHaveLength(1);
    expect(savedList[0].preset).toBe('freellm');
    expect(savedList[0].baseUrl).toBe('http://127.0.0.1:3001/v1');

    // Test connection
    const testBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Test') as HTMLButtonElement;
    await act(async () => {
      testBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalled();
    const [reqUrl, reqInit] = fetchSpy.mock.calls.at(-1) as [string, RequestInit];
    const reqHeaders = new Headers(reqInit.headers);
    expect(reqUrl).toBe('/x/store/local-gateway');
    expect(reqInit.method).toBe('POST');
    expect(reqHeaders.get('X-OGS-Target')).toBe('http://127.0.0.1:3001/v1/models');
    expect(reqHeaders.get('X-OGS-Method')).toBe('GET');
    expect(reqHeaders.get('X-OGS')).toBe('1');
    expect(host.textContent).toContain('Connected · 2 models');

    // Use as active
    const activeBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Use')!;
    act(() => activeBtn.click());
    expect(useStore.getState().settings.activeLocalGatewayId).toBe(savedList[0].id);
    expect(useStore.getState().settings.agent.provider).toBe('local_gateway');

    // Toggle disabled -> resets agent provider back to offline when no enabled gateway remains
    const toggle = host.querySelector('[role="switch"][aria-label="Enable FreeLLMAPI"]') as HTMLButtonElement;
    act(() => toggle.click());
    expect(useStore.getState().settings.localGateways?.[0].enabled).toBe(false);
    expect(useStore.getState().settings.agent.provider).toBe('offline');

    // Remove
    const moreBtn = host.querySelector('button[aria-label="More actions for FreeLLMAPI"]') as HTMLButtonElement;
    act(() => moreBtn.click());
    const removeMenu = [...document.querySelectorAll('[role="menuitem"]')].find((el) => /remove/i.test(el.textContent ?? '')) as HTMLButtonElement;
    act(() => removeMenu.click());
    const confirmRemove = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Remove') as HTMLButtonElement;
    act(() => confirmRemove.click());
    expect(useStore.getState().settings.localGateways).toEqual([]);
  });

  it('clears previous model and reloads catalog when switching between two local gateways', async () => {
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
      const target = new Headers(init?.headers).get('X-OGS-Target') ?? '';
      if (target.includes(':3001/')) {
        return new Response(JSON.stringify({ data: [{ id: 'gw-a/model-1' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [{ id: 'gw-b/llama3' }] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    setSettings({
      localGateways: [
        { id: 'gw-a', name: 'Gateway A', preset: 'freellm', baseUrl: 'http://127.0.0.1:3001/v1', enabled: true },
        { id: 'gw-b', name: 'Gateway B', preset: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', enabled: true },
      ],
      activeLocalGatewayId: 'gw-a',
      agent: { ...DEFAULT_SETTINGS.agent, provider: 'local_gateway', model: 'gw-a/model-1' },
    });

    render(createElement(LocalGatewaysSection));
    const useButtons = [...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Use');
    expect(useButtons.length).toBe(1);

    await act(async () => {
      useButtons[0].click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(useStore.getState().settings.activeLocalGatewayId).toBe('gw-b');
    expect(useStore.getState().settings.agent.model).toBe('');
    expect(useStore.getState().catalog.llm.local_gateway).toEqual([]);
  });

  it('replaces a paid OpenRouter model when Free agent models only is toggled ON', async () => {
    setCatalog({
      llm: {
        openrouter: [
          { id: 'openrouter/free', name: 'Free Models Router', tools: true, vision: true, inputPrice: 0, outputPrice: 0 },
          { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', tools: true, vision: true, inputPrice: 1, outputPrice: 2 },
        ],
      },
      llmStatus: { openrouter: 'ready' },
    });
    setSettings({
      openrouterFreeOnly: false,
      agent: { ...DEFAULT_SETTINGS.agent, provider: 'openrouter', model: 'openai/gpt-6-luna' },
    });

    render(createElement(ProvidersTab));
    const freeToggle = host.querySelector('[role="switch"][aria-label="Free models only (:free)"]') as HTMLButtonElement;
    await act(async () => {
      freeToggle.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(useStore.getState().settings.openrouterFreeOnly).toBe(true);
    expect(useStore.getState().settings.agent.model).toBe('openrouter/free');
  });
});

describe('WelcomeModal', () => {
  it('shows the 3 AI onboarding paths in setup and activates free mode on Start free', () => {
    render(createElement(WelcomeModal));
    act(() => {
      openWelcomeGuide();
    });

    const dialog = document.body.querySelector('.welcome-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('How do you want to use AI?');
    expect(dialog?.textContent).toContain('Start free');
    expect(dialog?.textContent).toContain('Local or free router');
    expect(dialog?.textContent).toContain('Use an account on this computer');

    const startFreeBtn = [...dialog!.querySelectorAll('.welcome-ai-card')].find((b) =>
      b.textContent?.includes('Start free'),
    ) as HTMLButtonElement;
    expect(startFreeBtn).toBeDefined();
    act(() => startFreeBtn.click());

    expect(useStore.getState().settings.openrouterFreeOnly).toBe(true);
    expect(useStore.getState().ui.settingsOpen).toBe(true);
    expect(localStorage.getItem('ogs:settings-tab')).toBe('"providers"');
  });
});

describe('LlmFilters', () => {
  const models: LlmModel[] = [
    { id: 'openrouter/free', name: 'Free Router', tools: true, vision: true },
    { id: 'meta-llama/llama-3.3-70b:free', name: 'Llama 3.3 Free', tools: true, inputPrice: 0.2, outputPrice: 0.2 },
    { id: 'zero/model', name: 'Zero Price', tools: true, inputPrice: 0, outputPrice: 0 },
    { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', tools: true, vision: true, inputPrice: 0.5, outputPrice: 1.5 },
  ];

  it('filters free models via filterLlmWithFree and renders the Free chip in LlmFilterBar', () => {
    expect(filterLlmWithFree(models, { freeOnly: true }).map((m) => m.id)).toEqual([
      'openrouter/free',
      'meta-llama/llama-3.3-70b:free',
      'zero/model',
    ]);

    const onFreeOnly = vi.fn();
    render(
      createElement(LlmFilterBar, {
        caps: [],
        onCaps: () => undefined,
        sort: 'recommended',
        onSort: () => undefined,
        freeOnly: false,
        onFreeOnly,
      }),
    );

    const freeChip = [...host.querySelectorAll('button.ml-filter')].find((b) => b.textContent?.trim() === 'Free') as HTMLButtonElement;
    expect(freeChip).toBeDefined();
    expect(freeChip.getAttribute('aria-pressed')).toBe('false');
    act(() => freeChip.click());
    expect(onFreeOnly).toHaveBeenCalledWith(true);
  });

  it('renders AccessBadge inside LlmRowBody for Free, Local, API, and Subscription', () => {
    render(
      createElement(
        'div',
        null,
        createElement(LlmRowBody, { m: models[1], provider: 'openrouter' }),
        createElement(LlmRowBody, { m: models[3], provider: 'openrouter' }),
        createElement(LlmRowBody, { m: models[3], provider: 'local_gateway' }),
        createElement(LlmRowBody, { m: models[3], accessKind: 'subscription' }),
      ),
    );
    const badges = [...host.querySelectorAll('.access-badge')].map((el) => el.textContent);
    expect(badges).toEqual(['Free', 'API', 'Local', 'Subscription']);
  });

  it('composer Director picker shows only :free, openrouter/free, and 0/0 models when openrouterFreeOnly is locked on', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    setCatalog({
      llm: { openrouter: models },
      llmStatus: { openrouter: 'ready' },
    });
    setSettings({
      openrouterFreeOnly: true,
      agent: { ...DEFAULT_SETTINGS.agent, provider: 'openrouter', model: 'openrouter/free' },
    });

    render(createElement(AgentModelControls));
    const chip = host.querySelector('button.models-chip') as HTMLButtonElement;
    act(() => chip.click());
    const dirBtn = [...document.querySelectorAll('button.agent-model-role')].find((b) => b.textContent?.trim() === 'Director') as HTMLButtonElement;
    act(() => dirBtn.click());

    // Expand any family groups to inspect visible model rows
    for (const fam of [...document.querySelectorAll('button.ml-family')]) {
      if (fam.getAttribute('aria-expanded') === 'false') act(() => (fam as HTMLButtonElement).click());
    }
    const text = document.body.textContent ?? '';
    expect(text).toContain('Free Router');
    expect(text).toContain('Llama 3.3 Free');
    expect(text).toContain('Zero Price');
    expect(text).not.toContain('GPT-6 Luna');
  });

  it('ProfileLlmPicker hides paid models when lockedFree is true (custom profile respects openrouterFreeOnly)', () => {
    const onChange = vi.fn();
    render(createElement(ProfileLlmPicker, { models, value: 'openai/gpt-4o', onChange, lockedFree: true }));
    const text = host.textContent ?? '';
    expect(text).toContain('Free Router');
    expect(text).toContain('Llama 3.3 Free');
    expect(text).toContain('Zero Price');
    expect(text).not.toContain('GPT-6 Luna');
  });

  it('ProvidersTab detects environment keys on click and imports them as masked markers', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/x/store/accounts/probe') {
        return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
      }
      if (url === '/x/store/keys/env/probe') {
        return new Response(
          JSON.stringify({
            detected: [
              { provider: 'nvidia', envVar: 'NVIDIA_API_KEY', last4: '9a2f', alreadySaved: false, sameAsSaved: false },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === '/x/store/keys/env/import') {
        return new Response(
          JSON.stringify({
            imported: [{ provider: 'nvidia', envVar: 'NVIDIA_API_KEY', mask: 'ogs:****9a2f' }],
            warning: '',
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }));

    await act(async () => {
      render(createElement(ProvidersTab));
    });
    const apiGroup = host.querySelector('section[aria-label="API keys"]')!;
    const detectBtn = [...apiGroup.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Detect');
    expect(detectBtn).toBeTruthy();

    await act(async () => {
      detectBtn!.click();
    });
    expect(host.textContent).toContain('NVIDIA_API_KEY · ••••9a2f');

    const importBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Import');
    expect(importBtn).toBeTruthy();
    expect(importBtn!.className).toContain('btn-secondary');

    await act(async () => {
      importBtn!.click();
    });
    expect(useStore.getState().settings.keys.nvidia).toBe('ogs:****9a2f');
  });

  it('LocalGatewaysSection Detect deduplicates localhost vs 127.0.0.1 and overflow Cancel preserves gateway', async () => {
    setSettings({
      localGateways: [
        { id: 'gw_ollama', name: 'Ollama', preset: 'ollama', baseUrl: 'http://localhost:11434/v1', enabled: true },
      ],
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const hdrs = Object.fromEntries(new Headers(init?.headers).entries());
      const target = `${String(url)} ${JSON.stringify(hdrs)} ${String(init?.body ?? '')}`;
      if (target.includes('11434')) {
        return new Response(JSON.stringify({ data: [{ id: 'llama3' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'offline' }), { status: 502 });
    }));

    render(createElement(LocalGatewaysSection));
    const detectBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Detect')!;
    await act(async () => { detectBtn.click(); });
    expect(useStore.getState().settings.localGateways).toHaveLength(1);
    expect(host.textContent).toContain('Up to date');

    // Open ⋯ -> Remove… -> Cancel keeps gateway intact
    const moreBtn = host.querySelector('button[aria-label="More actions for Ollama"]') as HTMLButtonElement;
    await act(async () => { moreBtn.click(); });
    const removeItem = [...document.querySelectorAll('[role="menuitem"]')].find((el) => /remove/i.test(el.textContent ?? '')) as HTMLButtonElement;
    await act(async () => { removeItem.click(); });
    const cancelBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
    await act(async () => { cancelBtn.click(); });
    expect(useStore.getState().settings.localGateways).toHaveLength(1);
  });
});
