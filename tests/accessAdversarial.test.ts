// @ts-nocheck -- exercises JavaScript server helpers together with the typed engine store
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

import { repickAgentModel } from '../src/engine/llmCatalog';
import { chat } from '../src/engine/providers/llm';
import { FreeOnlyFallbackError } from '../src/engine/providers/openrouterFree';
import { extractOgsToolCalls } from '../server/host-accounts-parse.js';
import { loadLlmCatalog } from '../src/engine/llmCatalog';
import { setCatalog, setSettings, useStore } from '../src/store/store';

const PAID = { id: 'openai/gpt-4o', name: 'Paid', tools: true, vision: true, inputPrice: 2.5, outputPrice: 10 };
const PLAN_TOOL = { type: 'function', function: { name: 'propose_plan', description: 'Plan', parameters: {} } };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  const agent = useStore.getState().settings.agent;
  setSettings({ agent, openrouterFreeOnly: false, activeLocalGatewayId: '', localGateways: [] });
  setCatalog({ llm: {}, llmStatus: {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('adversarial Models & Access / host account contracts', () => {
  it('clears a paid selection when free-only has no free model available', async () => {
    setCatalog({ llm: { openrouter: [PAID] }, llmStatus: { openrouter: 'ready' } });
    setSettings({
      openrouterFreeOnly: true,
      agent: { ...useStore.getState().settings.agent, provider: 'openrouter', model: PAID.id },
    });

    await repickAgentModel();

    expect(useStore.getState().settings.openrouterFreeOnly).toBe(true);
    expect(useStore.getState().settings.agent.model).toBe('');
  });

  it('never accepts tool calls when the request has no valid allowlisted tool', () => {
    const output = '```ogs-tool-call\n{"name":"evil_shell_exec","arguments":{"cmd":"id"}}\n```';
    expect(extractOgsToolCalls(output, []).toolCalls).toEqual([]);
    expect(extractOgsToolCalls(output, [{}]).toolCalls).toEqual([]);
  });

  it('does not reuse tool_call ids across two responses in the same millisecond', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T00:00:00Z'));
    const output = '```ogs-tool-call\n{"name":"propose_plan","arguments":{}}\n```';
    const first = extractOgsToolCalls(output, [PLAN_TOOL]).toolCalls[0];
    const second = extractOgsToolCalls(output, [PLAN_TOOL]).toolCalls[0];
    expect(first.id).not.toBe(second.id);
  });

  it('does not let a slow previous gateway overwrite the newly active gateway', async () => {
    const a = deferred<Response>();
    const b = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      const target = new Headers(init?.headers).get('X-OGS-Target') ?? '';
      return target.includes(':3001/') ? a.promise : b.promise;
    }));
    setSettings({
      localGateways: [
        { id: 'gw-a', name: 'A', preset: 'freellm', baseUrl: 'http://127.0.0.1:3001/v1', enabled: true },
        { id: 'gw-b', name: 'B', preset: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', enabled: true },
      ],
      activeLocalGatewayId: 'gw-a',
      agent: { ...useStore.getState().settings.agent, provider: 'local_gateway', model: '' },
    });

    const loadA = loadLlmCatalog('local_gateway', { force: true });
    setSettings({ activeLocalGatewayId: 'gw-b' });
    const loadB = loadLlmCatalog('local_gateway');
    b.resolve(new Response(JSON.stringify({ data: [{ id: 'gw-b/new' }] }), { status: 200 }));
    await loadB;
    a.resolve(new Response(JSON.stringify({ data: [{ id: 'gw-a/stale' }] }), { status: 200 }));
    await loadA;

    expect(useStore.getState().catalog.llm.local_gateway?.map((m) => m.id)).toEqual(['gw-b/new']);
    expect(useStore.getState().settings.agent.model).toBe('gw-b/new');
  });

  it('rejects a paid SSE fallback before exposing any paid content', async () => {
    const body = [
      'data: {"model":"openai/gpt-4o","choices":[{"delta":{"content":"PAID CONTENT"}}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    })));
    let seen = '';

    await expect(chat({
      provider: 'openrouter',
      apiKey: 'ogs:****1234',
      model: 'openrouter/free',
      system: 'sys',
      messages: [],
      tools: [],
      openrouterFreeOnly: true,
      signal: new AbortController().signal,
      onText: (delta) => { seen += delta; },
    })).rejects.toBeInstanceOf(FreeOnlyFallbackError);
    expect(seen).toBe('');
  });
});
