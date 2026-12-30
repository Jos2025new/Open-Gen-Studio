// @ts-nocheck -- drives Node server proxy/localStore streams and tests end-to-end error/log traceability
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, {
  window: { setTimeout, clearTimeout, addEventListener: () => undefined, setInterval, clearInterval },
  document: { addEventListener: () => undefined, visibilityState: 'visible' },
}));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { localStore } from '../server/local-store.js';
import { handleProxy } from '../server/provider-proxy.js';
import { sendAgentMessage } from '../src/engine/agent/runtime';
import { extractHttpErrorDetail, summarizeProviderError } from '../src/engine/providers/llmError';
import type { NoticeFeedItem } from '../src/engine/types';
import { executeWebResearch } from '../src/engine/webResearch';
import { logSettled } from '../src/lib/log';
import { useStore } from '../src/store/store';
import { mainThread } from './helpers/threads';

function callProxyHandler(
  headers: Record<string, string>,
  keys: { get(p: string): Promise<string | null> },
  opts?: { onLog?: (entry: Record<string, unknown>) => void },
) {
  return new Promise<{ status: number; text: string }>((resolve) => {
    const req = Object.assign(Readable.from([Buffer.from('{"messages":[]}')]), {
      method: 'POST',
      headers,
      on: Readable.prototype.on,
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(Buffer.from(c)));
    const res = Object.assign(out, {
      statusCode: 0,
      hdrs: {} as Record<string, string>,
      setHeader(k: string, v: string) { res.hdrs[k.toLowerCase()] = v; },
    });
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    void handleProxy(req, res, keys, opts);
  });
}

function callMw(
  mw: (req: unknown, res: unknown, next: () => void) => void,
  method: string,
  url: string,
  headers: Record<string, string>,
  body?: string,
) {
  return new Promise<{ status: number; text: string }>((resolve) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      method,
      url,
      headers: { host: 'localhost:5173', 'x-ogs': '1', ...headers },
      socket: { remoteAddress: '127.0.0.1' },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(Buffer.from(c)));
    const res = Object.assign(out, {
      statusCode: 0,
      hdrs: {} as Record<string, string>,
      setHeader(k: string, v: string) { res.hdrs[k.toLowerCase()] = v; },
    });
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    mw(req, res, () => resolve({ status: 404, text: '', headers: {} }));
  });
}

beforeEach(() => {
  const st = useStore.getState();
  const sid = st.activeSessionId;
  useStore.setState({
    settings: {
      ...st.settings,
      budgetOn: false,
      keys: { ...st.settings.keys, openrouter: 'ogs:****1234' },
      agent: { ...st.settings.agent, provider: 'openrouter', model: 'openai/gpt-4o-mini', showThinking: false },
    },
    composer: { ...st.composer, agentStyle: 'direct', attachments: [], webResearch: true },
    catalog: {
      ...st.catalog,
      llmStatus: { ...st.catalog.llmStatus, openrouter: 'ready' },
      llm: { ...st.catalog.llm, openrouter: [{ id: 'openai/gpt-4o-mini', name: 'GPT-4o mini', tools: true, vision: true }] },
    },
    sessions: {
      ...st.sessions,
      [sid]: { ...st.sessions[sid], feed: [], agentMetrics: [], agents: mainThread({ history: [], questionRound: 0, notes: [], busy: false }) },
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.OGS_SECRET_TOOL;
});

describe('provider-proxy safe 502 causes and app.log proxy-error events', () => {
  it('extracts safe cause on 502 (ECONNRESET, ENOTFOUND, TLS, AbortError) without leaking keys or URLs', async () => {
    const SECRET = 'sk-or-v1-real-secret-999999';
    const cases: Array<{ label: string; err: unknown; expectCause: string }> = [
      {
        label: 'ECONNRESET',
        err: Object.assign(
          new TypeError('fetch failed https://alice:pw@openrouter.ai/api/v1/chat?api_key=sk-or-v1-leak888'),
          { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) },
        ),
        expectCause: 'connection closed',
      },
      {
        label: 'ENOTFOUND',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND openrouter.ai'), { code: 'ENOTFOUND' }) }),
        expectCause: 'DNS lookup failed (ENOTFOUND)',
      },
      {
        label: 'TLS',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('certificate has expired'), { code: 'CERT_HAS_EXPIRED' }) }),
        expectCause: 'TLS error (CERT_HAS_EXPIRED)',
      },
      {
        label: 'AbortError',
        err: new DOMException('The operation was aborted', 'AbortError'),
        expectCause: 'cancelled',
      },
    ];

    for (const c of cases) {
      const logs: Array<Record<string, unknown>> = [];
      vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(c.err));
      const res = await callProxyHandler(
        {
          'x-ogs-target': 'https://openrouter.ai/api/v1/chat/completions',
          'x-ogs-method': 'POST',
          'x-ogs-auth': '1',
        },
        { get: async () => SECRET },
        { onLog: (entry) => logs.push(entry) },
      );

      expect(res.status, c.label).toBe(502);
      const body = JSON.parse(res.text);
      expect(body.cause, c.label).toContain(c.expectCause === 'connection closed' ? 'ECONNRESET' : c.expectCause);
      expect(body.error, c.label).toBe(`Could not reach openrouter.ai (${body.cause})`);
      expect(res.text).not.toContain(SECRET);
      expect(res.text).not.toContain('sk-or-v1-leak888');
      expect(res.text).not.toContain('alice:pw');

      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        event: 'proxy-error',
        provider: 'openrouter',
        host: 'openrouter.ai',
        status: 502,
        cause: body.cause,
      });
      expect(typeof logs[0].ms).toBe('number');
    }
  });

  it('writes proxy-error events to data/logs/app.log when mounted in local-store on 502 and >= 400', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ogs-proxy-log-'));
    mkdirSync(join(root, 'data'));
    process.env.OGS_SECRET_TOOL = join(root, 'no-such-tool');
    let mw: (req: unknown, res: unknown, next: () => void) => void = () => undefined;
    (localStore(root).configureServer as unknown as (s: unknown) => void)({
      middlewares: { use: (fn: typeof mw) => (mw = fn) },
    });

    const SECRET = 'sk-or-v1-secret-stored-key';
    await callMw(mw, 'PUT', '/x/store/keys/openrouter', { 'content-type': 'application/json' }, JSON.stringify({ key: SECRET }));

    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))
      .mockResolvedValueOnce(new Response('{"error":{"message":"Upstream rate limit"}}', { status: 429 })));

    const r502 = await callMw(mw, 'POST', '/x/store/proxy', {
      'x-ogs-target': 'https://openrouter.ai/api/v1/chat/completions',
      'x-ogs-method': 'POST',
      'x-ogs-auth': '1',
    }, '{}');
    expect(r502.status).toBe(502);

    const r429 = await callMw(mw, 'POST', '/x/store/proxy', {
      'x-ogs-target': 'https://openrouter.ai/api/v1/chat/completions',
      'x-ogs-method': 'POST',
      'x-ogs-auth': '1',
    }, '{}');
    expect(r429.status).toBe(429);

    await new Promise((r) => setTimeout(r, 40));
    const logLines = readFileSync(join(root, 'data', 'logs', 'app.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(logLines).toHaveLength(2);
    expect(logLines[0]).toMatchObject({
      kind: 'provider-error',
      data: { event: 'proxy-error', provider: 'openrouter', host: 'openrouter.ai', status: 502, cause: 'DNS lookup failed (ENOTFOUND)' },
    });
    expect(logLines[1]).toMatchObject({
      kind: 'provider-error',
      data: { event: 'proxy-error', provider: 'openrouter', host: 'openrouter.ai', status: 429, cause: 'http 429' },
    });
    expect(JSON.stringify(logLines)).not.toContain(SECRET);
  });
});

describe('OpenRouter metadata.raw + proxy cause in NoticeFeedItem.detail and app.log traceability', () => {
  it('extracts sanitized metadata.raw + provider_name (<= 400 chars) and proxy cause', async () => {
    const detail = extractHttpErrorDetail({
      error: {
        message: 'Provider returned error',
        code: 429,
        metadata: {
          provider_name: 'Chutes',
          raw: `Rate limit reached with Authorization: Bearer sk-or-v1-secret987654321 ${'x'.repeat(500)}`,
        },
      },
    });
    expect(detail).toBeDefined();
    expect(detail!.length).toBeLessThanOrEqual(400);
    expect(detail).toContain('Chutes:');
    expect(detail).toContain('[REDACTED]');
    expect(detail).not.toContain('sk-or-v1-secret987654321');

    const proxyDetail = extractHttpErrorDetail({
      error: 'Could not reach openrouter.ai (connection reset or closed (ECONNRESET))',
      cause: 'connection reset or closed (ECONNRESET)',
    });
    expect(proxyDetail).toBe('connection reset or closed (ECONNRESET)');

    const summary = summarizeProviderError({ message: 'ignored' });
    expect(summary.cause).toBe('ignored');

    // Verify proxy 502 { error, cause } also populates detail
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/x/store/log') return new Response('', { status: 204 });
      return new Response(JSON.stringify({
        error: 'Could not reach openrouter.ai (connection reset or closed (ECONNRESET))',
        cause: 'connection reset or closed (ECONNRESET)',
      }), { status: 502, headers: { 'content-type': 'application/json' } });
    }));
    const sid = useStore.getState().activeSessionId;
    await sendAgentMessage('hello proxy 502');
    const notice502 = useStore.getState().sessions[sid].feed.find((f): f is NoticeFeedItem => f.type === 'notice');
    expect(notice502?.text).toBe('OpenRouter: Could not reach openrouter.ai (connection reset or closed (ECONNRESET))');
    expect(notice502?.detail).toBe('connection reset or closed (ECONNRESET)');
  });

  it('propagates metadata.raw to notice.detail and logs turn-start, provider-error, and turn-end to app.log', async () => {
    const postedLogs: Array<{ kind: string; data: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/x/store/log') {
        postedLogs.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 204 });
      }
      return new Response(JSON.stringify({
        error: {
          message: 'Provider returned error',
          code: 429,
          metadata: {
            provider_name: 'Chutes',
            raw: 'Upstream overloaded; token=secret_xyz_123',
          },
        },
      }), { status: 429, headers: { 'content-type': 'application/json' } });
    }));

    const sid = useStore.getState().activeSessionId;
    await sendAgentMessage('hello');
    await logSettled();

    const notice = useStore.getState().sessions[sid].feed.find((f): f is NoticeFeedItem => f.type === 'notice');
    expect(notice).toBeDefined();
    expect(notice!.text).toBe('OpenRouter: Provider returned error');
    expect(notice!.detail).toContain('Chutes: Upstream overloaded; token=[REDACTED]');
    expect(notice!.detail).not.toContain('secret_xyz_123');

    const turnStart = postedLogs.find((l) => l.data.event === 'turn-start');
    const providerErr = postedLogs.find((l) => l.kind === 'provider-error');
    const turnEnd = postedLogs.find((l) => l.data.event === 'turn-end');
    expect(turnStart?.data).toMatchObject({ event: 'turn-start', provider: 'openrouter', model: 'openai/gpt-4o-mini' });
    expect(providerErr?.data).toMatchObject({
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      status: 429,
      errorCode: '429',
    });
    expect(String(providerErr?.data.cause)).not.toContain('secret_xyz_123');
    expect(String(providerErr?.data.cause).length).toBeLessThanOrEqual(240);
    expect(turnEnd?.data).toMatchObject({
      event: 'turn-end',
      outcome: 'error',
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      status: 429,
      errorCode: '429',
    });
  });

  it('logs web-research events with searchProvider, queriesCount, sourcesCount, cachedCount, ms, and errorCode', async () => {
    const postedLogs: Array<{ kind: string; data: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/x/store/log') {
        postedLogs.push(JSON.parse(String(init?.body)));
        return new Response('', { status: 204 });
      }
      if (postedLogs.length === 0) {
        return new Response(JSON.stringify({
          provider: 'freeserp',
          scope: 'snippets-only',
          queriesSent: ['vite vitest'],
          cachedCount: 1,
          sources: [{ id: 1, title: 'Vitest', url: 'https://vitest.dev', domain: 'vitest.dev', snippet: 'Fast', state: 'snippet' }],
          elapsedMs: 142,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('bad gateway', { status: 504 });
    }));

    const sid = useStore.getState().activeSessionId;
    await executeWebResearch({
      sessionId: sid,
      workspace: 'chat',
      args: { question: 'What is vitest?', queries: ['vite vitest'] },
      signal: new AbortController().signal,
      meta: { timeZone: 'UTC', space: 'chat', runId: 'turn_1' },
    });
    await executeWebResearch({
      sessionId: sid,
      workspace: 'chat',
      args: { question: 'Fail query', queries: ['q1', 'q2'] },
      signal: new AbortController().signal,
      meta: { timeZone: 'UTC', space: 'chat', runId: 'turn_2' },
    });
    await logSettled();

    const webLogs = postedLogs.filter((l) => l.kind === 'web-research').map((l) => l.data);
    expect(webLogs).toHaveLength(2);
    expect(webLogs[0]).toMatchObject({
      event: 'web-research',
      turn: 'turn_1',
      searchProvider: 'freeserp',
      queriesCount: 1,
      sourcesCount: 1,
      cachedCount: 1,
      ms: 142,
    });
    expect(webLogs[0].errorCode).toBeUndefined();
    expect(webLogs[1]).toMatchObject({
      event: 'web-research',
      turn: 'turn_2',
      searchProvider: 'scaff',
      queriesCount: 2,
      sourcesCount: 0,
      cachedCount: 0,
      errorCode: 'timeout',
    });
    expect(typeof webLogs[1].ms).toBe('number');
  });
});
