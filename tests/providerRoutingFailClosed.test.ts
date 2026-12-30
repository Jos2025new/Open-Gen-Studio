import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTurnRoutingSnapshot } from '../src/engine/providerConnections';
import { sendLlmViaPaidGate } from '../src/engine/money/transport';
import { useStore } from '../src/store/store';

type AppSettings = ReturnType<typeof useStore.getState>['settings'];

function makeSettings(partial: Partial<AppSettings> = {}): AppSettings {
  const base = useStore.getState().settings;
  return {
    ...base,
    keys: { ...base.keys, ...(partial.keys ?? {}) },
    agent: { ...base.agent, ...(partial.agent ?? {}) },
    ...partial,
  };
}

describe('TurnRoutingSnapshot host prefix validation & fail-closed direct transport', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('routes host:<account>/<slug> to the prefixed account even when another host account is globally active', () => {
    const settings = makeSettings({
      activeHostAccountId: 'codex',
      providerConnections: [
        { id: 'conn_codex', provider: 'host_account', label: 'ChatGPT', credentialOrigin: 'subscription', freeOnly: false, hostAccountId: 'codex' },
        { id: 'conn_claude', provider: 'host_account', label: 'Claude', credentialOrigin: 'subscription', freeOnly: false, hostAccountId: 'claude' },
      ],
    });
    const snap = resolveTurnRoutingSnapshot(settings, {
      provider: 'host_account',
      model: 'host:claude/sonnet',
      inheritsGlobalAgent: false,
    });
    expect(snap.error).toBeUndefined();
    expect(snap.hostAccountId).toBe('claude');
    expect(snap.connectionId).toBe('conn_claude');
  });

  it('fails closed with zero fetches when only Codex is connected and host:claude/sonnet or unknown account is requested', async () => {
    const settings = makeSettings({
      activeHostAccountId: 'codex',
      providerConnections: [
        { id: 'conn_codex', provider: 'host_account', label: 'ChatGPT', credentialOrigin: 'subscription', freeOnly: false, hostAccountId: 'codex' },
      ],
    });
    useStore.setState({ settings });

    const snapClaude = resolveTurnRoutingSnapshot(settings, {
      provider: 'host_account',
      model: 'host:claude/sonnet',
      inheritsGlobalAgent: false,
    });
    expect(snapClaude.error).toMatch(/claude/i);

    const snapUnknown = resolveTurnRoutingSnapshot(settings, {
      provider: 'host_account',
      model: 'host:unknown/foo',
      inheritsGlobalAgent: false,
    });
    expect(snapUnknown.error).toMatch(/unknown/i);

    await expect(sendLlmViaPaidGate({
      ticketId: 't_host_mismatch',
      sessionId: useStore.getState().activeSessionId,
      provider: 'host_account',
      model: 'host:claude/sonnet',
      apiKey: 'host:codex',
      system: '',
      tools: [],
      signal: new AbortController().signal,
      messages: [{ role: 'user', content: 'hi' }],
      computeUsd: () => 0,
    })).rejects.toThrow(/claude/i);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('preserves compatibility for bare host:codex model IDs without /slug', () => {
    const settings = makeSettings({
      activeHostAccountId: 'codex',
      providerConnections: [
        { id: 'conn_codex', provider: 'host_account', label: 'ChatGPT', credentialOrigin: 'subscription', freeOnly: false, hostAccountId: 'codex' },
      ],
    });
    const snap = resolveTurnRoutingSnapshot(settings, {
      provider: 'host_account',
      model: 'host:codex',
      inheritsGlobalAgent: false,
    });
    expect(snap.error).toBeUndefined();
    expect(snap.hostAccountId).toBe('codex');
  });

  it('fails closed with zero fetches on direct sendLlmViaPaidGate() without routing when two OpenRouter connections are ambiguous', async () => {
    const settings = makeSettings({
      keys: { ...useStore.getState().settings.keys, openrouter: 'sk-or-test' },
      agent: { ...useStore.getState().settings.agent, provider: 'openrouter', model: 'openai/gpt-4o-mini', connectionId: undefined },
      providerConnections: [
        { id: 'conn_or_free', provider: 'openrouter', label: 'OR Free', credentialOrigin: 'oauth', freeOnly: true },
        { id: 'conn_or_paid', provider: 'openrouter', label: 'OR Paid', credentialOrigin: 'keyring', freeOnly: false },
      ],
    });
    useStore.setState({ settings });

    await expect(sendLlmViaPaidGate({
      ticketId: 't_or_ambiguous',
      sessionId: useStore.getState().activeSessionId,
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      apiKey: 'sk-or-test',
      system: '',
      tools: [],
      signal: new AbortController().signal,
      messages: [{ role: 'user', content: 'hi' }],
      computeUsd: () => 0.001,
    })).rejects.toThrow(/multiple connections/i);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
