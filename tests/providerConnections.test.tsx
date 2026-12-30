// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));

const catalogMocks = vi.hoisted(() => ({
  loadCatalogs: vi.fn(async () => undefined),
  loadLlmCatalog: vi.fn(async () => undefined),
}));

vi.mock('../src/engine/catalog', async (orig) => ({
  ...(await orig<object>()),
  loadCatalogs: catalogMocks.loadCatalogs,
  loadLlmCatalog: catalogMocks.loadLlmCatalog,
}));

import { ChatHeader } from '../src/components/chat/ChatHeader';
import { AgentModelControls } from '../src/components/composer/AgentModelControls';
import { ConnectedProviders } from '../src/components/shell/ConnectedProviders';
import { ProvidersTab } from '../src/components/shell/settings/ProvidersTab';
import {
  activateConnection,
  addProviderConnection,
  pickConnectionModel,
  setConnectionFreeOnly,
} from '../src/engine/llmCatalog';
import {
  activeConnection,
  formatConnectionProvenance,
  isConnectionFreeOnly,
  resolveProviderConnections,
  type ProviderConnection,
} from '../src/engine/providerConnections';
import { resetHostAccountsCache } from '../src/engine/providers/hostAccount';
import type { LlmModel } from '../src/engine/providers/llm';
import { createDefaultProfile } from '../src/store/chatProfileModel';
import { DEFAULT_SETTINGS, setCatalog, setSettings, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

const initialSettings = useStore.getState().settings;
const initialCatalog = useStore.getState().catalog;
const initialUi = useStore.getState().ui;

let host: HTMLDivElement;
let root: Root;

function render(el: React.ReactElement) {
  act(() => {
    root.render(el);
  });
}

const OR_MODELS: LlmModel[] = [
  { id: 'openrouter/free', name: 'Free Models Router', tools: true, vision: true, inputPrice: 0, outputPrice: 0 },
  { id: 'meta-llama/llama-3.3-70b:free', name: 'Llama 3.3 Free', tools: true, inputPrice: 0, outputPrice: 0 },
  { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', tools: true, vision: true, inputPrice: 1.5, outputPrice: 4 },
];

const NVIDIA_MODELS: LlmModel[] = [
  { id: 'nvidia/nemotron-70b', name: 'Nemotron 70B', tools: true },
];

const CODEX_CONN: ProviderConnection = {
  id: 'host:codex',
  provider: 'host_account',
  label: 'Codex / ChatGPT',
  credentialOrigin: 'subscription',
  hostAccountId: 'codex',
};

const OR_OAUTH_FREE_CONN: ProviderConnection = {
  id: 'or:oauth-free',
  provider: 'openrouter',
  label: 'OpenRouter Free',
  credentialOrigin: 'oauth',
  freeOnly: true,
};

const OR_API_KEY_CONN: ProviderConnection = {
  id: 'or:api-key',
  provider: 'openrouter',
  label: 'OpenRouter',
  credentialOrigin: 'keyring',
  freeOnly: false,
};

const NVIDIA_ENV_CONN: ProviderConnection = {
  id: 'key:nvidia',
  provider: 'nvidia',
  label: 'NVIDIA NIM',
  credentialOrigin: 'env',
};

beforeEach(() => {
  vi.clearAllMocks();
  resetHostAccountsCache();
  setSettings({
    ...initialSettings,
    keys: { openrouter: 'sk-or-test', nvidia: 'nvapi-env-test', fal: '', nanogpt: '', atlas: '' },
    keySources: { openrouter: 'keyring', nvidia: 'env' },
    providerConnections: undefined,
    openrouterFreeOnly: false,
    activeHostAccountId: '',
    agent: { ...DEFAULT_SETTINGS.agent, provider: 'offline', model: '', modelPinned: false, connectionId: undefined },
  });
  useStore.setState({ catalog: initialCatalog, ui: { ...initialUi, home: false, space: undefined, omni: false } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  useStore.setState({ settings: initialSettings, catalog: initialCatalog, ui: initialUi });
  vi.unstubAllGlobals();
});

describe('Parallel providerConnections + connectionId + per-connection freeOnly', () => {
  it('supports parallel coexistence of Codex (sub), OpenRouter Free (OAuth), OpenRouter API key, and NVIDIA NIM (env)', () => {
    setSettings({
      activeHostAccountId: 'codex',
      providerConnections: [CODEX_CONN, OR_OAUTH_FREE_CONN, OR_API_KEY_CONN, NVIDIA_ENV_CONN],
      agent: {
        ...DEFAULT_SETTINGS.agent,
        provider: 'host_account',
        connectionId: CODEX_CONN.id,
        model: 'host:codex',
      },
    });

    const st = useStore.getState().settings;
    const resolved = resolveProviderConnections(st);
    expect(resolved.map((c) => c.id)).toEqual([
      'host:codex',
      'or:oauth-free',
      'or:api-key',
      'key:nvidia',
    ]);
    expect(activeConnection(st)?.id).toBe('host:codex');

    render(createElement(ConnectedProviders, { providers: ['openrouter'], onAdd: () => undefined }));
    expect(host.textContent).toContain('Codex / ChatGPT');
    expect(host.textContent).toContain('Subscription');
    expect(host.textContent).toContain('OAuth');
    expect(host.textContent).toContain('API key');
    expect(host.textContent).toContain('Env');

    // Switch to OpenRouter Free OAuth in 1 click without losing Codex or OpenRouter API key
    const orOauthRow = host.querySelector('[data-conn-id="or:oauth-free"]')!;
    const useOrBtn = [...orOauthRow.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Use') as HTMLButtonElement;
    act(() => useOrBtn.click());

    const after = useStore.getState().settings;
    expect(after.agent.provider).toBe('openrouter');
    expect(after.agent.connectionId).toBe('or:oauth-free');
    expect(after.providerConnections).toHaveLength(4);
    expect(activeConnection(after)?.credentialOrigin).toBe('oauth');

    // Switch right back to Codex in 1 click
    const codexRow = host.querySelector('[data-conn-id="host:codex"]')!;
    const useCodexBtn = [...codexRow.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Use') as HTMLButtonElement;
    act(() => useCodexBtn.click());
    expect(useStore.getState().settings.agent.connectionId).toBe('host:codex');
    expect(useStore.getState().settings.providerConnections).toHaveLength(4);
  });

  it('renders each connection once in Connection popover without duplicate banners, overlapping API+API key badges, or exposed key inputs until Key is clicked', () => {
    setSettings({
      keys: { openrouter: 'sk-or-single', fal: '', nanogpt: '', atlas: '', nvidia: '' },
      keySources: { openrouter: 'keyring' },
      providerConnections: undefined,
      agent: {
        ...DEFAULT_SETTINGS.agent,
        provider: 'openrouter',
        connectionId: 'key:openrouter',
        model: 'openai/gpt-6-luna',
      },
    });

    render(createElement(ConnectedProviders, { providers: ['openrouter'], onAdd: () => undefined }));
    expect(host.querySelectorAll('[data-conn-id="key:openrouter"]')).toHaveLength(1);
    expect(host.querySelector('.conn-agent-banner')).toBeNull();
    expect(host.querySelectorAll('.access-badge')).toHaveLength(0);
    expect([...host.querySelectorAll('.acc-origin')].map((el) => el.textContent)).toEqual(['API key']);
    expect(host.querySelectorAll('.key-input')).toHaveLength(0);

    const keyBtn = host.querySelector('button[aria-label="Edit OpenRouter API key"]') as HTMLButtonElement;
    act(() => keyBtn.click());
    expect(host.querySelectorAll('.conn-key-editor .key-input')).toHaveLength(1);
    expect(host.querySelectorAll('[data-conn-id="key:openrouter"]')).toHaveLength(1);
  });

  it('switches connections in Models -> Director, triggers loadLlmCatalog if missing, and saves connectionId + modelId with provenance', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 }));
    setCatalog({
      llm: { openrouter: OR_MODELS },
      llmStatus: { openrouter: 'ready' },
    });
    setSettings({
      activeHostAccountId: 'codex',
      providerConnections: [CODEX_CONN, OR_OAUTH_FREE_CONN, OR_API_KEY_CONN, NVIDIA_ENV_CONN],
      agent: {
        ...DEFAULT_SETTINGS.agent,
        provider: 'host_account',
        connectionId: CODEX_CONN.id,
        model: 'host:codex',
      },
    });

    render(createElement(AgentModelControls));
    const chip = host.querySelector('button.models-chip') as HTMLButtonElement;
    act(() => chip.click());

    // Director summary shows provenance
    expect(document.body.textContent).toContain(formatConnectionProvenance('Codex / ChatGPT', CODEX_CONN));

    const dirBtn = [...document.querySelectorAll('button.agent-model-role')].find((b) => b.textContent?.trim() === 'Director') as HTMLButtonElement;
    act(() => dirBtn.click());

    const bar = document.querySelector('.ml-sub-bar')!;
    expect(bar.textContent).toContain('Codex');
    expect(bar.textContent).toContain('OpenRouter Free · OAuth');
    expect(bar.textContent).toContain('OpenRouter · API key');
    expect(bar.textContent).toContain('NVIDIA NIM');

    // Click NVIDIA NIM chip (catalog missing -> triggers loadLlmCatalog('nvidia'))
    const nvidiaChip = bar.querySelector('[data-conn-id="key:nvidia"]') as HTMLButtonElement;
    act(() => nvidiaChip.click());
    expect(catalogMocks.loadLlmCatalog).toHaveBeenCalledWith('nvidia');

    // Inject NVIDIA catalog and switch to OpenRouter API key to verify full paid+free catalog vs OAuth free-only
    act(() => setCatalog({ llm: { openrouter: OR_MODELS, nvidia: NVIDIA_MODELS }, llmStatus: { openrouter: 'ready', nvidia: 'ready' } }));

    const oauthChip = bar.querySelector('[data-conn-id="or:oauth-free"]') as HTMLButtonElement;
    act(() => oauthChip.click());
    for (const fam of [...document.querySelectorAll('button.ml-family')]) {
      if (fam.getAttribute('aria-expanded') === 'false') act(() => (fam as HTMLButtonElement).click());
    }
    expect(document.body.textContent).toContain('Llama 3.3 Free');
    expect(document.body.textContent).not.toContain('GPT-6 Luna');

    const apiKeyChip = bar.querySelector('[data-conn-id="or:api-key"]') as HTMLButtonElement;
    act(() => apiKeyChip.click());
    for (const fam of [...document.querySelectorAll('button.ml-family')]) {
      if (fam.getAttribute('aria-expanded') === 'false') act(() => (fam as HTMLButtonElement).click());
    }
    expect(document.body.textContent).toContain('GPT-6 Luna');

    // Pick GPT-6 Luna on OpenRouter API key -> saves connectionId + modelId
    const lunaRow = [...document.querySelectorAll('button.ml-row')].find((b) => b.textContent?.includes('GPT-6 Luna')) as HTMLButtonElement;
    act(() => lunaRow.click());

    const after = useStore.getState().settings;
    expect(after.agent.provider).toBe('openrouter');
    expect(after.agent.connectionId).toBe('or:api-key');
    expect(after.agent.model).toBe('openai/gpt-6-luna');
    expect(after.agent.modelPinned).toBe(true);
    expect(after.providerConnections).toHaveLength(4);

    // ChatHeader shows connection provenance when multiple connections exist
    render(
      createElement(
        'div',
        null,
        createElement('div', { id: 'workspace-actions-start' }),
        createElement(ChatHeader, {
          sessionId: 's1',
          profile: createDefaultProfile(),
          searchOpen: false,
          searchQuery: '',
          matchCount: 0,
          onToggleSearch: () => undefined,
          onSearchChange: () => undefined,
          onOpenInfo: () => undefined,
          onCreateProfile: () => undefined,
        }),
      ),
    );
    expect(document.body.textContent).toContain('gpt-6-luna · OpenRouter · API key · Composer');
  });

  it('isolates freeOnly per connection in store and ProvidersTab without mutating sibling connections', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 }));
    setCatalog({
      llm: { openrouter: OR_MODELS },
      llmStatus: { openrouter: 'ready' },
    });
    setSettings({
      providerConnections: [OR_OAUTH_FREE_CONN, OR_API_KEY_CONN],
      agent: {
        ...DEFAULT_SETTINGS.agent,
        provider: 'openrouter',
        connectionId: OR_API_KEY_CONN.id,
        model: 'openai/gpt-6-luna',
      },
    });

    // Toggle freeOnly on API key connection -> only API key changes; OAuth stays true
    setConnectionFreeOnly(OR_API_KEY_CONN.id, true);
    let conns = useStore.getState().settings.providerConnections!;
    expect(isConnectionFreeOnly(useStore.getState().settings, conns.find((c) => c.id === 'or:api-key'))).toBe(true);
    expect(isConnectionFreeOnly(useStore.getState().settings, conns.find((c) => c.id === 'or:oauth-free'))).toBe(true);

    // Toggle API key freeOnly back off -> OAuth connection stays freeOnly: true
    setConnectionFreeOnly(OR_API_KEY_CONN.id, false);
    conns = useStore.getState().settings.providerConnections!;
    expect(isConnectionFreeOnly(useStore.getState().settings, conns.find((c) => c.id === 'or:api-key'))).toBe(false);
    expect(isConnectionFreeOnly(useStore.getState().settings, conns.find((c) => c.id === 'or:oauth-free'))).toBe(true);

    // Render ProvidersTab and verify both OpenRouter connections render with isolated Free toggles
    await act(async () => {
      render(createElement(ProvidersTab));
    });
    const list = host.querySelector('[data-testid="or-parallel-connections"]')!;
    expect(list).toBeTruthy();
    const apiToggle = list.querySelector('[role="switch"][aria-label="Free models only (OpenRouter)"]') as HTMLButtonElement;
    const oauthToggle = list.querySelector('[role="switch"][aria-label="Free models only (OpenRouter Free)"]') as HTMLButtonElement;
    expect(apiToggle.getAttribute('aria-checked')).toBe('false');
    expect(oauthToggle.getAttribute('aria-checked')).toBe('true');

    act(() => apiToggle.click());
    conns = useStore.getState().settings.providerConnections!;
    expect(conns.find((c) => c.id === 'or:api-key')?.freeOnly).toBe(true);
    expect(conns.find((c) => c.id === 'or:oauth-free')?.freeOnly).toBe(true);

    // pickConnectionModel updates model + connectionId cleanly
    pickConnectionModel(OR_API_KEY_CONN, 'openai/gpt-6-luna');
    expect(useStore.getState().settings.agent.connectionId).toBe('or:api-key');
    expect(useStore.getState().settings.agent.model).toBe('openai/gpt-6-luna');
    activateConnection(CODEX_CONN);
    expect(useStore.getState().settings.agent.connectionId).toBe('host:codex');
  });

  it('remains 100% backward-compatible with legacy settings lacking providerConnections and connectionId', () => {
    const legacy = {
      keys: { openrouter: 'sk-or-legacy', nvidia: 'nvapi-legacy', fal: '', nanogpt: '', atlas: '' },
      openrouterFreeOnly: true,
      localGateways: [{ id: 'gw-1', name: 'Ollama', preset: 'ollama' as const, baseUrl: 'http://127.0.0.1:11434/v1', enabled: true }],
      activeHostAccountId: 'claude' as const,
      agent: { provider: 'openrouter' as const, model: 'openrouter/free' },
    };

    const conns = resolveProviderConnections(legacy);
    expect(conns.map((c) => c.id)).toEqual(['key:openrouter', 'key:nvidia', 'gw:gw-1']);
    const active = activeConnection(legacy);
    expect(active?.id).toBe('key:openrouter');
    expect(active?.credentialOrigin).toBe('keyring');
    expect(isConnectionFreeOnly(legacy, active)).toBe(true);

    const legacyHostActive = {
      ...legacy,
      agent: { provider: 'host_account' as const, model: 'host:claude' },
    };
    expect(resolveProviderConnections(legacyHostActive).map((c) => c.id)).toEqual(['host:claude', 'key:openrouter', 'key:nvidia', 'gw:gw-1']);
    expect(activeConnection(legacyHostActive)?.id).toBe('host:claude');
    expect(activeConnection(legacyHostActive)?.credentialOrigin).toBe('subscription');

    // addProviderConnection preserves implicit connections while adding a parallel OpenRouter connection
    setSettings({
      keys: { openrouter: 'sk-or-test', nvidia: 'nvapi-env-test', fal: '', nanogpt: '', atlas: '' },
      keySources: { openrouter: 'keyring', nvidia: 'env' },
      providerConnections: undefined,
    });
    addProviderConnection(OR_OAUTH_FREE_CONN);
    const addedIds = useStore.getState().settings.providerConnections!.map((c) => c.id);
    expect(addedIds).toContain('or:oauth-free');
    expect(addedIds).toContain('key:nvidia');
  });
});
