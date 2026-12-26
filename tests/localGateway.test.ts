// @ts-nocheck -- drives the Node server with fake streams and ephemeral loopback HTTP servers
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleLocalGatewayProxy, validateLoopbackGatewayUrl } from '../server/local-gateway.js';
import { localStore } from '../server/local-store.js';
import { loadLlmCatalog } from '../src/engine/catalog';
import { setCatalog, setSettings, useStore } from '../src/store/store';
import {
  chatLocalGateway,
  isLoopbackUrl,
  listLocalGatewayModels,
  localGatewayFetch,
  normalizeGatewayBaseUrl,
  parseOpenAiModels,
  testLocalGateway,
} from '../src/engine/providers/localGateway';

type Mw = (req: unknown, res: unknown, next: () => void) => void;

function setupMiddleware() {
  const root = mkdtempSync(join(tmpdir(), 'ogs-lgw-'));
  mkdirSync(join(root, 'data'));
  let mw: Mw = () => undefined;
  (localStore(root).configureServer as unknown as (s: unknown) => void)({
    middlewares: { use: (fn: Mw) => (mw = fn) },
  });
  return () => mw;
}

function callMw(
  mw: Mw,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: string,
  remoteAddress = '127.0.0.1',
): Promise<{ status: number; text: string; headers: Record<string, string> }> {
  return new Promise((resolve) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      method,
      url,
      headers: { host: 'localhost:5173', 'x-ogs': '1', ...headers },
      socket: { remoteAddress },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, {
      statusCode: 0,
      hdrs: {} as Record<string, string>,
      setHeader(k: string, v: string) {
        res.hdrs[k.toLowerCase()] = v;
      },
    });
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString(), headers: res.hdrs }));
    mw(req, res, () => resolve({ status: 404, text: '', headers: {} }));
  });
}

async function withLoopbackServer(
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void,
  fn: (baseUrl: string) => Promise<void>,
) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('validateLoopbackGatewayUrl (security & SSRF guard)', () => {
  it('accepts valid loopback /models and /chat/completions endpoints', () => {
    for (const url of [
      'http://127.0.0.1:3001/v1/models',
      'http://localhost:11434/v1/chat/completions',
      'http://[::1]:1234/v1/models',
      'https://127.0.0.1:8443/api/v1/models',
      'http://localhost/models',
      'http://127.0.0.1:20128/v1/models?detailed=true',
    ]) {
      const res = validateLoopbackGatewayUrl(url);
      expect(res.ok, url).toBe(true);
    }
  });

  it('rejects metadata IPs, LAN/private IPs, 0.0.0.0, public domains, credentials, bad schemes, and non-API paths', () => {
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'http://169.254.169.254/v1/models',
      'http://192.168.1.5/v1/models',
      'http://192.168.1.5:11434/v1/models',
      'http://10.0.0.1/v1/models',
      'http://172.16.0.1:8000/v1/models',
      'http://0.0.0.0:11434/v1/models',
      'https://evil.com/v1/models',
      'http://localhost.evil.com/v1/models',
      'http://127.0.0.1.nip.io/v1/models',
      'http://127.0.0.2:11434/v1/models',
      'http://user:pass@127.0.0.1:11434/v1/models',
      'http://user@127.0.0.1:11434/v1/models',
      'http://:pass@127.0.0.1:11434/v1/models',
      'file:///etc/passwd',
      'ftp://127.0.0.1:21/v1/models',
      'http://127.0.0.1:11434/admin',
      'http://127.0.0.1:11434/v1/models/../admin',
      'http://127.0.0.1:11434/v1/models/extra',
      '',
      'not-a-url',
    ]) {
      const res = validateLoopbackGatewayUrl(url);
      expect(res.ok, url).toBe(false);
      if (!res.ok) expect(res.error.length).toBeGreaterThan(0);
    }
  });
});

describe('handleLocalGatewayProxy & /x/store/local-gateway', () => {
  it('enforces local-store loopback and X-OGS/Origin write guards', async () => {
    const mw = setupMiddleware();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const headers = { 'x-ogs-target': 'http://127.0.0.1:3001/v1/models', 'x-ogs-method': 'GET' };

    expect((await callMw(mw(), 'POST', '/x/store/local-gateway', { ...headers, 'x-ogs': '0' })).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/local-gateway', { ...headers, origin: 'https://evil.example' })).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/local-gateway', headers, undefined, '192.168.1.25')).status).toBe(403);
    expect((await callMw(mw(), 'GET', '/x/store/local-gateway', headers)).status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 403 JSON on invalid target and 400 JSON on disallowed method without calling fetch', async () => {
    const mw = setupMiddleware();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const badTarget = await callMw(mw(), 'POST', '/x/store/local-gateway', {
      'x-ogs-target': 'http://169.254.169.254/v1/models',
      'x-ogs-method': 'GET',
    });
    expect(badTarget.status).toBe(403);
    expect(JSON.parse(badTarget.text).error).toBeTruthy();

    const badMethod = await callMw(mw(), 'POST', '/x/store/local-gateway', {
      'x-ogs-target': 'http://127.0.0.1:3001/v1/models',
      'x-ogs-method': 'DELETE',
    });
    expect(badMethod.status).toBe(400);
    expect(JSON.parse(badMethod.text).error).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects 3xx redirects with 502 (prevents SSRF via redirect) against a real loopback HTTP server', async () => {
    const mw = setupMiddleware();
    await withLoopbackServer((_req, res) => {
      res.statusCode = 302;
      res.setHeader('Location', 'http://169.254.169.254/latest/meta-data');
      res.end();
    }, async (baseUrl) => {
      const r = await callMw(mw(), 'POST', '/x/store/local-gateway', {
        'x-ogs-target': `${baseUrl}/v1/models`,
        'x-ogs-method': 'GET',
      });
      expect(r.status).toBe(502);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(JSON.parse(r.text).error).toBe('Redirects are not allowed for local gateways.');
    });
  });

  it('also uses redirect: manual directly in handleLocalGatewayProxy and strips unsafe headers', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), init });
      return new Response(JSON.stringify({ data: [{ id: 'llama3' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'secret=1' },
      });
    }));

    const req = Object.assign(Readable.from([]), {
      headers: {
        host: 'localhost:5173',
        cookie: 'session=secret',
        origin: 'http://localhost:5173',
        referer: 'http://localhost:5173/',
        authorization: 'Bearer stale-page-token',
        'x-ogs': '1',
        'x-ogs-target': 'http://127.0.0.1:20128/v1/models',
        'x-ogs-method': 'GET',
        'x-ogs-local-auth': 'Bearer local-token-123',
      },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, {
      statusCode: 0,
      hdrs: {} as Record<string, string>,
      setHeader(k: string, v: string) {
        res.hdrs[k.toLowerCase()] = v;
      },
    });
    const done = new Promise<void>((resolve) => out.on('finish', resolve));
    await handleLocalGatewayProxy(req, res);
    await done;

    expect(res.statusCode).toBe(200);
    expect(res.hdrs['cache-control']).toBe('no-store');
    expect(res.hdrs['set-cookie']).toBeUndefined();
    expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({ data: [{ id: 'llama3' }] });
    expect(seen[0].init.redirect).toBe('manual');
    const forwarded = new Headers(seen[0].init.headers as Record<string, string>);
    expect(forwarded.get('authorization')).toBe('Bearer local-token-123');
    expect(forwarded.get('cookie')).toBeNull();
    expect(forwarded.get('origin')).toBeNull();
    expect(forwarded.get('x-ogs-target')).toBeNull();
  });

  it('proxies GET /v1/models and POST /v1/chat/completions cleanly against a real loopback mock server', async () => {
    const mw = setupMiddleware();
    let seenAuth: string | undefined;
    let seenChatBody = '';
    await withLoopbackServer((req, res) => {
      seenAuth = req.headers.authorization;
      if (req.url === '/v1/models' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Set-Cookie', 'leak=no');
        res.end(JSON.stringify({ data: [{ id: 'omni/gpt-4o-mini' }] }));
        return;
      }
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          seenChatBody = Buffer.concat(chunks).toString();
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ id: 'chat-1', choices: [{ message: { content: 'pong' } }] }));
        });
        return;
      }
      res.statusCode = 404;
      res.end();
    }, async (baseUrl) => {
      const modelsRes = await callMw(mw(), 'POST', '/x/store/local-gateway', {
        'x-ogs-target': `${baseUrl}/v1/models`,
        'x-ogs-method': 'GET',
        'x-ogs-local-auth': 'Bearer gw-secret',
        cookie: 'bad=1',
      });
      expect(modelsRes.status).toBe(200);
      expect(modelsRes.headers['cache-control']).toBe('no-store');
      expect(modelsRes.headers['set-cookie']).toBeUndefined();
      expect(seenAuth).toBe('Bearer gw-secret');
      expect(JSON.parse(modelsRes.text)).toEqual({ data: [{ id: 'omni/gpt-4o-mini' }] });

      const chatRes = await callMw(
        mw(),
        'POST',
        '/x/store/local-gateway',
        {
          'x-ogs-target': `${baseUrl}/v1/chat/completions`,
          'x-ogs-method': 'POST',
          'content-type': 'application/json',
        },
        JSON.stringify({ model: 'omni/gpt-4o-mini', messages: [{ role: 'user', content: 'ping' }] }),
      );
      expect(chatRes.status).toBe(200);
      expect(JSON.parse(seenChatBody).model).toBe('omni/gpt-4o-mini');
      expect(JSON.parse(chatRes.text).choices[0].message.content).toBe('pong');
    });
  });
});

describe('client localGateway helpers', () => {
  it('normalizeGatewayBaseUrl and isLoopbackUrl follow loopback rules', () => {
    expect(normalizeGatewayBaseUrl('  http://127.0.0.1:3001/v1///  ')).toBe('http://127.0.0.1:3001/v1');
    expect(isLoopbackUrl('http://127.0.0.1:3001/v1')).toBe(true);
    expect(isLoopbackUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLoopbackUrl('http://[::1]:1234/v1')).toBe(true);
    expect(isLoopbackUrl('https://evil.com/v1')).toBe(false);
    expect(isLoopbackUrl('http://user:pass@127.0.0.1:11434/v1')).toBe(false);
    expect(isLoopbackUrl('http://169.254.169.254/latest')).toBe(false);
    expect(isLoopbackUrl('file:///etc/passwd')).toBe(false);
  });

  it('parseOpenAiModels leaves router prices unpriced by default and sets $0 only for localOnly runtimes', () => {
    const raw = [
      { id: 'qwen2.5:14b', context_window: 32768 },
      { id: 'qwen2.5:14b' }, // duplicate skipped
      { id: 'omni/claude-sonnet', name: 'Claude Sonnet', context_length: 200000, vision: true, reasoning: true, description: 'Routed locally' },
      { owned_by: 'nobody' }, // missing id skipped
      null,
    ];
    expect(parseOpenAiModels(raw)).toEqual([
      { id: 'qwen2.5:14b', name: 'qwen2.5:14b', tools: true, contextLength: 32768 },
      { id: 'omni/claude-sonnet', name: 'Claude Sonnet', tools: true, vision: true, reasoning: true, description: 'Routed locally', contextLength: 200000 },
    ]);
    expect(parseOpenAiModels(raw, { localOnly: true })).toEqual([
      { id: 'qwen2.5:14b', name: 'qwen2.5:14b', tools: true, contextLength: 32768, inputPrice: 0, outputPrice: 0 },
      { id: 'omni/claude-sonnet', name: 'Claude Sonnet', tools: true, vision: true, reasoning: true, description: 'Routed locally', contextLength: 200000, inputPrice: 0, outputPrice: 0 },
    ]);
  });

  it('parseOpenAiModels respects declared tools=false, capabilities.tools/function_calling=false, and supported_parameters', () => {
    const raw = [
      { id: 'no-tools-flag', tools: false },
      { id: 'no-caps-tools', capabilities: { tools: false } },
      { id: 'no-caps-fc', capabilities: { function_calling: false } },
      { id: 'no-supported-tools', supported_parameters: ['temperature', 'max_tokens'] },
      { id: 'has-supported-tools', supported_parameters: ['temperature', 'tools'] },
      { id: 'undeclared-model' },
    ];
    const parsed = parseOpenAiModels(raw);
    expect(parsed.map((m) => [m.id, m.tools])).toEqual([
      ['no-tools-flag', false],
      ['no-caps-tools', false],
      ['no-caps-fc', false],
      ['no-supported-tools', false],
      ['has-supported-tools', true],
      ['undeclared-model', true],
    ]);
  });

  it('localGatewayFetch, testLocalGateway, listLocalGatewayModels, and chatLocalGateway call /x/store/local-gateway', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const target = (init.headers as Headers).get('X-OGS-Target') ?? '';
      if (target.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'llama3.2:latest' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));

    const gw = {
      id: 'gw-1',
      name: 'Ollama',
      preset: 'ollama' as const,
      baseUrl: ' http://127.0.0.1:11434/v1/ ',
      apiKey: 'local-key',
      enabled: true,
    };

    const probe = await testLocalGateway(gw);
    expect(probe.ok).toBe(true);
    expect(probe.latencyMs).toBeGreaterThanOrEqual(0);
    expect(probe.models).toEqual([{ id: 'llama3.2:latest', name: 'llama3.2:latest', tools: true, inputPrice: 0, outputPrice: 0 }]);
    expect(calls[0].url).toBe('/x/store/local-gateway');
    const h0 = calls[0].init.headers as Headers;
    expect(h0.get('x-ogs')).toBe('1');
    expect(h0.get('x-ogs-target')).toBe('http://127.0.0.1:11434/v1/models');
    expect(h0.get('x-ogs-method')).toBe('GET');
    expect(h0.get('x-ogs-local-auth')).toBe('Bearer local-key');

    const listed = await listLocalGatewayModels(gw);
    expect(listed).toHaveLength(1);

    const chatRes = await chatLocalGateway(gw, { model: 'llama3.2:latest', messages: [] });
    expect(chatRes.ok).toBe(true);
    const h2 = calls[2].init.headers as Headers;
    expect(h2.get('x-ogs-target')).toBe('http://127.0.0.1:11434/v1/chat/completions');
    expect(h2.get('x-ogs-method')).toBe('POST');
    expect(h2.get('content-type')).toBe('application/json');

    await expect(localGatewayFetch('https://evil.com/v1/models')).rejects.toThrow(/loopback/i);
  });

  it('testLocalGateway reports HTTP errors and non-loopback URLs without throwing', async () => {
    const bad = await testLocalGateway({ baseUrl: 'https://evil.com/v1' });
    expect(bad.ok).toBe(false);
    expect(bad.models).toEqual([]);
    expect(bad.error).toMatch(/loopback/i);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Invalid local token' } }), { status: 401 })));
    const authFail = await testLocalGateway({ baseUrl: 'http://127.0.0.1:3001/v1' });
    expect(authFail.ok).toBe(false);
    expect(authFail.error).toBe('Invalid local token');
  });

  it('loadLlmCatalog reloads models and replaces stale model when activeLocalGatewayId changes between two gateways', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const target = new Headers(init?.headers).get('X-OGS-Target') ?? '';
      if (target.includes(':3001/')) {
        return new Response(JSON.stringify({ data: [{ id: 'gw-a/model-1' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [{ id: 'gw-b/llama3' }] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const prevSettings = useStore.getState().settings;
    try {
      setCatalog({ llm: {}, llmStatus: {} });
      setSettings({
        localGateways: [
          { id: 'gw-a', name: 'Gateway A', preset: 'freellm', baseUrl: 'http://127.0.0.1:3001/v1', enabled: true },
          { id: 'gw-b', name: 'Gateway B', preset: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', enabled: true },
        ],
        activeLocalGatewayId: 'gw-a',
        agent: { ...prevSettings.agent, provider: 'local_gateway', model: '' },
      });
      await loadLlmCatalog('local_gateway', { force: true });
      expect(useStore.getState().catalog.llm.local_gateway?.map((m) => m.id)).toEqual(['gw-a/model-1']);
      expect(useStore.getState().settings.agent.model).toBe('gw-a/model-1');

      // Switch to Gateway B even without force: staleGw detects activeLocalGatewayId change!
      setSettings({ activeLocalGatewayId: 'gw-b' });
      await loadLlmCatalog('local_gateway');
      expect(useStore.getState().catalog.llm.local_gateway?.map((m) => m.id)).toEqual(['gw-b/llama3']);
      expect(useStore.getState().settings.agent.model).toBe('gw-b/llama3');
    } finally {
      setSettings(prevSettings);
    }
  });
});
