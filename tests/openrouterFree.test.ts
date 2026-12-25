import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, {
  window: { setTimeout, clearTimeout, addEventListener: () => undefined, open: vi.fn() },
  document: { addEventListener: () => undefined, visibilityState: 'visible' },
}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { fetchOpenRouterQuota } from '../src/engine/providers/llm';
import {
  assertNoPaidFallback,
  buildOpenRouterAuthUrl,
  completeOpenRouterPkceFromUrl,
  createPkcePair,
  exchangeOpenRouterPkceCode,
  FreeOnlyFallbackError,
  isFreeLlmModel,
  OPENROUTER_FREE_ROUTER,
  OR_PKCE_VERIFIER_KEY,
  startOpenRouterPkce,
} from '../src/engine/providers/openrouterFree';
import { useStore } from '../src/store/store';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

let storage: ReturnType<typeof makeMemoryStorage>;

beforeEach(() => {
  storage = makeMemoryStorage();
  vi.stubGlobal('sessionStorage', storage);
  const st = useStore.getState();
  useStore.setState({ settings: { ...st.settings, keys: { ...st.settings.keys, openrouter: '' } } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isFreeLlmModel', () => {
  it('detects local_gateway, openrouter/free, :free suffix, and 0/0 OpenRouter pricing', () => {
    expect(isFreeLlmModel('local_gateway', { id: 'llama3.2:latest' })).toBe(true);
    expect(isFreeLlmModel('openrouter', { id: OPENROUTER_FREE_ROUTER })).toBe(true);
    expect(isFreeLlmModel('openrouter', { id: 'meta-llama/llama-3.3-70b-instruct:free', inputPrice: 0.2 })).toBe(true);
    expect(isFreeLlmModel('openrouter', { id: 'custom/zero-priced', inputPrice: 0, outputPrice: 0 })).toBe(true);
    expect(isFreeLlmModel('openrouter', { id: 'openai/gpt-4o', inputPrice: 2.5, outputPrice: 10 })).toBe(false);
    expect(isFreeLlmModel('openrouter', { id: 'openai/gpt-4o' })).toBe(false);
    expect(isFreeLlmModel('nanogpt', { id: 'some/model', inputPrice: 0, outputPrice: 0 })).toBe(false);
    expect(isFreeLlmModel('nvidia', { id: 'meta/llama-3.3-70b-instruct', inputPrice: 0, outputPrice: 0 })).toBe(false);
  });
});

describe('assertNoPaidFallback', () => {
  it('allows free models staying free and non-OpenRouter providers', () => {
    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: 'meta-llama/llama-3.3-70b-instruct:free',
      actualModel: 'meta-llama/llama-3.3-70b-instruct:free',
      openrouterFreeOnly: true,
    })).not.toThrow();

    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: OPENROUTER_FREE_ROUTER,
      actualModel: 'google/gemma-3-27b-it:free',
    })).not.toThrow();

    expect(() => assertNoPaidFallback({
      provider: 'nvidia',
      requestedModel: 'meta/llama-3.3-70b-instruct',
      openrouterFreeOnly: true,
    })).not.toThrow();

    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: 'openai/gpt-4o',
      openrouterFreeOnly: false,
      modelMeta: { inputPrice: 2.5, outputPrice: 10 },
    })).not.toThrow();
  });

  it('blocks paid models when openrouterFreeOnly is true', () => {
    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: 'openai/gpt-4o',
      openrouterFreeOnly: true,
      modelMeta: { inputPrice: 2.5, outputPrice: 10 },
    })).toThrow(FreeOnlyFallbackError);
  });

  it('strictly blocks silent fallback from :free or openrouter/free to a paid model even when openrouterFreeOnly is false', () => {
    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: 'meta-llama/llama-3.3-70b-instruct:free',
      actualModel: 'meta-llama/llama-3.3-70b-instruct',
      openrouterFreeOnly: false,
    })).toThrow(FreeOnlyFallbackError);

    expect(() => assertNoPaidFallback({
      provider: 'openrouter',
      requestedModel: OPENROUTER_FREE_ROUTER,
      actualModel: 'openai/gpt-4o',
      modelMeta: { inputPrice: 0, outputPrice: 0 },
    })).toThrow(FreeOnlyFallbackError);
  });
});

describe('fetchOpenRouterQuota', () => {
  it('parses the documented GET /api/v1/key free_model_daily_requests { used, limit, remaining } object', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      data: {
        label: 'My Free Key',
        usage_daily: 0.12,
        limit: 10,
        limit_remaining: 4.5,
        is_free_tier: true,
        free_model_daily_requests: { used: 12, limit: 50, remaining: 38 },
      },
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const quota = await fetchOpenRouterQuota('ogs:****1234');
    expect(quota).toMatchObject({
      label: 'My Free Key',
      usageDaily: 0.12,
      limit: 10,
      limitRemaining: 4.5,
      isFreeTier: true,
      freeModelDailyRequests: 12,
      freeModelDailyLimit: 50,
      freeModelDailyRemaining: 38,
    });
    expect(typeof quota?.fetchedAt).toBe('number');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/x/store/proxy');
    expect((init.headers as Headers).get('x-ogs-target')).toBe('https://openrouter.ai/api/v1/key');

    // Does not fabricate freeModelDailyLimit when free_model_daily_requests is omitted
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      data: { label: 'Paid', limit: null, limit_remaining: null, is_free_tier: false },
    }), { status: 200 }));
    const paidQuota = await fetchOpenRouterQuota('sk-or-v1-real');
    expect(paidQuota).toMatchObject({ isFreeTier: false, limit: null, limitRemaining: null });
    expect(paidQuota?.freeModelDailyLimit).toBeUndefined();
    expect(paidQuota?.freeModelDailyRequests).toBeUndefined();
  });

  it('never throws on HTTP error or network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unauthorized', { status: 401 })));
    await expect(fetchOpenRouterQuota('ogs:****1234')).resolves.toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    await expect(fetchOpenRouterQuota('ogs:****1234')).resolves.toBeNull();
    await expect(fetchOpenRouterQuota('   ')).resolves.toBeNull();
  });
});

describe('OpenRouter OAuth PKCE helpers', () => {
  it('generates valid S256 PKCE verifier/challenge and auth URL', async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifier).not.toBe(challenge);

    const url = new URL(buildOpenRouterAuthUrl('http://localhost:5173/callback', challenge));
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
    expect(url.searchParams.get('callback_url')).toBe('http://localhost:5173/callback');
    expect(url.searchParams.get('code_challenge')).toBe(challenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('starts PKCE by storing verifier in sessionStorage without navigating, exchanges code, and saves masked key', async () => {
    const authUrl = await startOpenRouterPkce('http://localhost:5173/');
    const storedVerifier = storage.getItem(OR_PKCE_VERIFIER_KEY);
    expect(storedVerifier).toBeTruthy();
    expect(new URL(authUrl).searchParams.get('code_challenge_method')).toBe('S256');

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://openrouter.ai/api/v1/auth/keys') {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({
          code: 'auth-code-999',
          code_verifier: storedVerifier,
          code_challenge_method: 'S256',
        });
        return new Response(JSON.stringify({ key: 'sk-or-v1-secretkey9876' }), { status: 200 });
      }
      if (url === '/x/store/keys/openrouter' && init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({ key: 'sk-or-v1-secretkey9876' });
        return new Response(JSON.stringify({ mask: 'ogs:****9876', warning: '' }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const completed = await completeOpenRouterPkceFromUrl('http://localhost:5173/?code=auth-code-999');
    expect(completed).toBe(true);
    expect(storage.getItem(OR_PKCE_VERIFIER_KEY)).toBeNull();
    expect(useStore.getState().settings.keys.openrouter).toBe('ogs:****9876');
  });

  it('returns false when callback URL has no code and clears verifier on exchange error', async () => {
    expect(await completeOpenRouterPkceFromUrl('http://localhost:5173/')).toBe(false);

    storage.setItem(OR_PKCE_VERIFIER_KEY, 'v-test');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad code', { status: 400 })));
    await expect(exchangeOpenRouterPkceCode('bad-code')).rejects.toThrow(/400/);
    expect(storage.getItem(OR_PKCE_VERIFIER_KEY)).toBeNull();
  });
});
