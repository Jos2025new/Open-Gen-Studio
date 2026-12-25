// @ts-nocheck -- drives the Node server with fake streams; the project has no Node typings for tests
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, {
  window: { setTimeout, clearTimeout, addEventListener: () => undefined },
  document: { addEventListener: () => undefined, visibilityState: 'visible' },
}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { createKeyStore, PROVIDERS as SERVER_PROVIDERS, sanitizeKeysInText } from '../server/keys.js';
import { localStore } from '../server/local-store.js';
import { handleProxy, KEYED_HOSTS as SERVER_HOSTS } from '../server/provider-proxy.js';
import { saveKey, syncKeys } from '../src/engine/providerKeys';
import { NVIDIA_BASE, NVIDIA_KEYS_URL, parseNvidiaModels } from '../src/engine/providers/nvidia';
import { KEYED_HOSTS, providerFetch } from '../src/lib/providerFetch';
import { useStore } from '../src/store/store';

beforeEach(() => {
  const st = useStore.getState();
  useStore.setState({ settings: { ...st.settings, keys: { ...st.settings.keys, nvidia: '' } } });
});

afterEach(() => {
  delete process.env.OGS_SECRET_TOOL;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('NVIDIA NIM constants and model parser', () => {
  it('exposes the hosted NIM base and keys URL', () => {
    expect(NVIDIA_BASE).toBe('https://integrate.api.nvidia.com/v1');
    expect(NVIDIA_KEYS_URL).toBe('https://build.nvidia.com');
  });

  it('normalizes OpenAI-style /v1/models into LlmModel[] with tools, vision, and reasoning detection', () => {
    const models = parseNvidiaModels([
      null,
      { id: '' },
      { id: 'nvidia/nv-embedqa-e5-v5', object: 'model' },
      { id: 'nvidia/nv-rerankqa-mistral-4b-v3', object: 'model' },
      { id: 'nvidia/parakeet-ctc-1.1b-asr', object: 'model' },
      { id: 'meta/llama-3.3-70b-instruct', context_length: 131072 },
      { id: 'meta/llama-3.3-70b-instruct' }, // duplicate
      { id: 'meta/llama-3.2-90b-vision-instruct' },
      { id: 'deepseek-ai/deepseek-r1' },
      { id: 'qwen/qwq-32b' },
      { id: 'nvidia/llama-3.3-nemotron-super-49b-v1' },
      { id: 'nvidia/nemotron-nano-12b-v2-vl' },
      { id: 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3' },
      { id: 'custom/vendor-model', supported_features: ['tools'], input_modalities: ['text', 'image'], max_model_len: 65536 },
    ]);

    expect(models.map((m) => m.id)).toEqual([
      'meta/llama-3.3-70b-instruct',
      'meta/llama-3.2-90b-vision-instruct',
      'deepseek-ai/deepseek-r1',
      'qwen/qwq-32b',
      'nvidia/llama-3.3-nemotron-super-49b-v1',
      'nvidia/nemotron-nano-12b-v2-vl',
      'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
      'custom/vendor-model',
    ]);

    expect(models[0]).toMatchObject({ id: 'meta/llama-3.3-70b-instruct', tools: true, contextLength: 131072 });
    expect(models[1]).toMatchObject({ id: 'meta/llama-3.2-90b-vision-instruct', tools: true, vision: true });
    expect(models[2]).toMatchObject({ id: 'deepseek-ai/deepseek-r1', tools: true, reasoning: true });
    expect(models[3]).toMatchObject({ id: 'qwen/qwq-32b', tools: true, reasoning: true });
    expect(models[4]).toMatchObject({ id: 'nvidia/llama-3.3-nemotron-super-49b-v1', tools: true, reasoning: true });
    expect(models[5]).toMatchObject({ id: 'nvidia/nemotron-nano-12b-v2-vl', tools: true, vision: true, reasoning: true });
    expect(models[6]).toMatchObject({ id: 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3', tools: false });
    expect(models[7]).toMatchObject({ id: 'custom/vendor-model', tools: true, vision: true, contextLength: 65536 });
  });
});

describe('NVIDIA key storage, proxy host parity, and providerKeys integration', () => {
  it('keeps KEYED_HOSTS in exact parity and includes integrate.api.nvidia.com -> nvidia', () => {
    expect(SERVER_HOSTS).toEqual(KEYED_HOSTS);
    expect(KEYED_HOSTS['integrate.api.nvidia.com']).toBe('nvidia');
    expect(SERVER_PROVIDERS).toContain('nvidia');
  });

  it('stores, masks, proxies, and sanitizes nvidia keys in server/keys.js and provider-proxy.js', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ogs-nv-'));
    mkdirSync(join(root, 'data'));
    const bin = join(root, 'secret-tool');
    writeFileSync(bin, `#!/bin/sh\nstore=${JSON.stringify(join(root, 'ring'))}\nmkdir -p "$store"\ncmd=$1; shift\nwhile [ $# -gt 0 ]; do case $1 in provider) p=$2; shift;; esac; shift; done\ncase $cmd in store) cat > "$store/$p";; lookup) [ -s "$store/$p" ] && cat "$store/$p" || exit 1;; clear) rm -f "$store/$p";; esac\n`);
    chmodSync(bin, 0o755);

    const store = createKeyStore(join(root, 'data'), { tool: bin });
    expect(await store.set('nvidia', 'nvapi-secret-xyz9')).toBe('keyring');
    expect(await store.get('nvidia')).toBe('nvapi-secret-xyz9');
    expect((await store.status()).providers.nvidia).toEqual({ set: true, last4: 'xyz9', where: 'keyring' });

    const sanitized = sanitizeKeysInText(JSON.stringify({ settings: { keys: { nvidia: 'nvapi-secret-xyz9' } } }));
    expect(sanitized).not.toContain('nvapi-secret-xyz9');

    const fetchMock = vi.fn(async (_url: URL, init: RequestInit) => {
      expect(new Headers(init.headers as Record<string, string>).get('authorization')).toBe('Bearer nvapi-secret-xyz9');
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const req = Object.assign(Readable.from([]), {
      method: 'POST',
      url: '/x/store/proxy',
      headers: {
        'x-ogs-target': 'https://integrate.api.nvidia.com/v1/models',
        'x-ogs-method': 'GET',
        'x-ogs-auth': '1',
      },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, { statusCode: 0, setHeader: () => undefined });
    await handleProxy(req, res, store);
    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // localStore route accepts /x/store/keys/nvidia
    process.env.OGS_SECRET_TOOL = bin;
    let mw: (req: unknown, res: unknown, next: () => void) => void = () => undefined;
    (localStore(root).configureServer as unknown as (s: unknown) => void)({ middlewares: { use: (fn: typeof mw) => { mw = fn; } } });
    const putStatus = await new Promise<number>((resolve) => {
      const r = Object.assign(Readable.from([Buffer.from(JSON.stringify({ key: 'nvapi-local-1234' }))]), {
        method: 'PUT',
        url: '/x/store/keys/nvidia',
        headers: { host: 'localhost:5173', 'x-ogs': '1', 'content-type': 'application/json' },
        socket: { remoteAddress: '127.0.0.1' },
      });
      const o = Object.assign(new PassThrough(), { statusCode: 0, setHeader: () => undefined });
      o.on('finish', () => resolve(o.statusCode));
      mw(r, o, () => resolve(404));
    });
    expect(putStatus).toBe(200);
  });

  it('routes nvidia calls with marker through providerFetch and syncs/saves nvidia keys via providerKeys', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/x/store/proxy') return new Response('ok', { status: 200 });
      if (url === '/x/store/keys/nvidia' && init?.method === 'PUT') {
        return new Response(JSON.stringify({ mask: 'ogs:****4321', warning: '' }), { status: 200 });
      }
      if (url === '/x/store/keys') {
        return new Response(JSON.stringify({ providers: { nvidia: { set: true, last4: '4321' } }, warning: '' }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await providerFetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ogs:****4321' },
      body: '{}',
    });
    expect(fetchMock.mock.calls[0][0]).toBe('/x/store/proxy');
    expect((fetchMock.mock.calls[0][1]?.headers as Headers).get('x-ogs-target')).toBe('https://integrate.api.nvidia.com/v1/chat/completions');

    await saveKey('nvidia', 'nvapi-raw-4321');
    expect(useStore.getState().settings.keys.nvidia).toBe('ogs:****4321');

    useStore.setState((s) => ({ settings: { ...s.settings, keys: { ...s.settings.keys, nvidia: '' } } }));
    await syncKeys();
    expect(useStore.getState().settings.keys.nvidia).toBe('ogs:****4321');
  });
});
