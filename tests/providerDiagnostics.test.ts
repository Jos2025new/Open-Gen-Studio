// @ts-nocheck -- drives server/host-accounts.js with fake Node streams and tests llm.ts network diagnostics
import { EventEmitter } from 'node:events';
import { PassThrough, Readable, Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostAccountsHandler } from '../server/host-accounts.js';
import { createTurnDiag, sanitizeDiagText, STDERR_RING_MAX_CHARS } from '../server/host-accounts-diag.js';
import { chat } from '../src/engine/providers/llm';
import { classifyNetworkError, ProviderNetworkError } from '../src/engine/providers/llmError';
import { AbortedError, NetworkError } from '../src/lib/http';

function createFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdin: Writable;
    stdout: PassThrough;
    stderr: PassThrough;
    killed: boolean;
    exitCode: number | null;
    kill: ReturnType<typeof vi.fn>;
  };
  child.stdin = new Writable({ write(_c, _e, cb) { cb(); } });
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.exitCode = null;
  child.kill = vi.fn(() => {
    child.killed = true;
    return true;
  });
  return child;
}

function createMockRes() {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(Buffer.from(c)));
  const res = Object.assign(out, {
    statusCode: 0,
    hdrs: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      res.hdrs[k.toLowerCase()] = v;
    },
  });
  const done = new Promise<{ status: number; text: string }>((resolve) => {
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
  });
  return { res, done };
}

async function startChatCall(
  handler: (req: unknown, res: unknown, path: string) => Promise<void>,
  body: Record<string, unknown>,
) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    method: 'POST',
    url: '/x/store/accounts/chat',
    headers: { host: 'localhost:5173', 'x-ogs': '1' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  const { res, done } = createMockRes();
  await handler(req, res, '/accounts/chat');
  return done;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('host-accounts diagnostics', () => {
  it('redacts tokens, API keys, Bearer headers, cookies, and URL creds and bounds stderr ring-buffer to ~500 chars', () => {
    const diag = createTurnDiag();
    diag.pushStderr(`${'x'.repeat(700)}\n`);
    diag.pushStderr(
      'Authorization: Bearer sk-or-v1-secret9876543210\n' +
      'OPENAI_API_KEY=sk-proj-abc1234567890xyz\n' +
      'Cookie: session=supersecretcookie\n' +
      'https://alice:hunter2@api.example.com/cb?api_key=AIzaSySecretKey1234567890123\n' +
      'Final stderr error: upstream stalled',
    );
    const tail = diag.getStderr();
    expect(tail.length).toBeLessThanOrEqual(STDERR_RING_MAX_CHARS);
    expect(tail).not.toContain('secret9876543210');
    expect(tail).not.toContain('abc1234567890xyz');
    expect(tail).not.toContain('supersecretcookie');
    expect(tail).not.toContain('hunter2');
    expect(tail).not.toContain('AIzaSySecretKey1234567890123');
    expect(tail).toContain('[REDACTED]');
    expect(tail).toContain('Final stderr error: upstream stalled');

    expect(sanitizeDiagText('Bearer eyJhbGciOiJIUzI1NiJ9.abcdef1234.sig12345678')).toBe('Bearer [REDACTED]');
  });

  it('distinguishes 60s idle timeout with no output at all', async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const spawnFn = vi.fn(() => createFakeChild());
    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });

    const pending = startChatCall(handler, { id: 'codex', prompt: 'hello' });
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await pending;

    expect(res.status).toBe(504);
    const body = JSON.parse(res.text);
    expect(body.error).toContain('60s of inactivity');
    expect(body.error).toContain('no stdout or stderr output received');
    expect(body.diagnostic).toEqual({
      lastCliEvent: null,
      recognizedEvents: 0,
      unrecognizedStdoutLines: 0,
      stderr: '',
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('no stdout or stderr output received'));
  });

  it('distinguishes 60s idle timeout when stdout arrived but parser did not recognize it', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const spawnFn = vi.fn(() => {
      const child = createFakeChild();
      setTimeout(() => {
        child.stdout.write('Warming up CLI...\n');
        child.stdout.write('{"unexpected":"payload"}\n');
        child.stdout.write('Another unrecognized banner\n');
      }, 10);
      return child;
    });
    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });

    const pending = startChatCall(handler, { id: 'codex', prompt: 'hello' });
    await vi.advanceTimersByTimeAsync(60_000);
    const res = await pending;

    expect(res.status).toBe(504);
    const body = JSON.parse(res.text);
    expect(body.error).toContain('received 3 unrecognized stdout lines, no recognized CLI events');
    expect(body.diagnostic.lastCliEvent).toBeNull();
    expect(body.diagnostic.unrecognizedStdoutLines).toBe(3);
  });

  it('reports last recognized CLI event and sanitized stderr on 60s idle timeout and mid-stream SSE failure', async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const spawnCodex = vi.fn(() => {
      const child = createFakeChild();
      setTimeout(() => {
        child.stdout.write('{"type":"thread.started","thread_id":"th_1"}\n');
        child.stdout.write('{"type":"turn.started"}\n');
        child.stderr.write(`${'z'.repeat(600)}\nAuthorization: Bearer sk-secret-token-value\nConnection reset by peer\n`);
      }, 10);
      return child;
    });
    const hCodex = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn: spawnCodex });
    const pCodex = startChatCall(hCodex, { id: 'codex', prompt: 'hello' });
    await vi.advanceTimersByTimeAsync(60_000);
    const rCodex = await pCodex;

    expect(rCodex.status).toBe(504);
    const body = JSON.parse(rCodex.text);
    expect(body.error).toContain('last CLI event: turn.started');
    expect(body.error).toContain('Connection reset by peer');
    expect(body.error).not.toContain('sk-secret-token-value');
    expect(body.diagnostic.lastCliEvent).toBe('turn.started');
    expect(body.diagnostic.stderr.length).toBeLessThanOrEqual(STDERR_RING_MAX_CHARS);
    expect(body.diagnostic.stderr).toContain('[REDACTED]');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('lastEvent=turn.started'));

    const spawnClaude = vi.fn(() => {
      const child = createFakeChild();
      setTimeout(() => {
        child.stdout.write('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Partial"}}}\n');
        child.stdout.write('non-json-stdout-noise\n');
        child.stderr.write('x-api-key: nvapi-secret-key-999999999\nStream stalled upstream\n');
      }, 10);
      return child;
    });
    const hClaude = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn: spawnClaude });
    const pClaude = startChatCall(hClaude, { id: 'claude', prompt: 'hello' });
    await vi.advanceTimersByTimeAsync(60_050);
    const rClaude = await pClaude;

    expect(rClaude.status).toBe(200);
    expect(rClaude.text).toContain('last CLI event: stream_event:content_block_delta');
    expect(rClaude.text).toContain('1 unrecognized stdout line');
    expect(rClaude.text).toContain('Stream stalled upstream');
    expect(rClaude.text).not.toContain('nvapi-secret-key-999999999');
  });

  it('includes sanitized diagnostics on non-zero CLI exit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const spawnFn = vi.fn(() => {
      const child = createFakeChild();
      queueMicrotask(() => {
        child.stdout.write('{"type":"thread.started"}\n');
        child.stdout.write('bad-line\n');
        child.stderr.write('Fatal error with token=secret_abc_123\n');
        child.exitCode = 1;
        child.emit('close', 1);
      });
      return child;
    });
    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await startChatCall(handler, { id: 'codex', prompt: 'hi' });

    expect(res.status).toBe(502);
    const body = JSON.parse(res.text);
    expect(body.error).toContain('Fatal error with token=[REDACTED]');
    expect(body.error).toContain('last CLI event: thread.started');
    expect(body.error).toContain('1 unrecognized stdout line');
    expect(body.error).not.toContain('secret_abc_123');
  });
});

describe('llm.ts safe network error classification', () => {
  const baseOpts = () => ({
    provider: 'openrouter' as const,
    apiKey: 'sk-or-test-key',
    model: 'openai/gpt-4o-mini',
    system: 'Be brief',
    messages: [{ role: 'user' as const, content: 'hi' }],
    tools: [],
    signal: new AbortController().signal,
  });

  it('classifies timeout, DNS, TLS, connection, offline, and abort causes safely without leaking URLs or keys', async () => {
    const cases: Array<{
      label: string;
      err: unknown;
      online?: boolean;
      kind: ProviderNetworkError['kind'];
      code?: string;
      snippet: string;
    }> = [
      {
        label: 'timeout',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) }),
        kind: 'timeout',
        code: 'UND_ERR_CONNECT_TIMEOUT',
        snippet: 'connection timed out (UND_ERR_CONNECT_TIMEOUT)',
      },
      {
        label: 'dns',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND openrouter.ai'), { code: 'ENOTFOUND' }) }),
        kind: 'dns',
        code: 'ENOTFOUND',
        snippet: 'DNS lookup failed (ENOTFOUND)',
      },
      {
        label: 'tls',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('certificate has expired'), { code: 'CERT_HAS_EXPIRED' }) }),
        kind: 'tls',
        code: 'CERT_HAS_EXPIRED',
        snippet: 'TLS/certificate error (CERT_HAS_EXPIRED)',
      },
      {
        label: 'connection refused',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:443'), { code: 'ECONNREFUSED' }) }),
        kind: 'connection',
        code: 'ECONNREFUSED',
        snippet: 'connection refused (ECONNREFUSED)',
      },
      {
        label: 'connection reset',
        err: Object.assign(
          new TypeError('request to https://openrouter.ai/api/v1/chat?api_key=sk-or-v1-leak999 failed Authorization: Bearer secret_hdr'),
          { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) },
        ),
        kind: 'connection',
        code: 'ECONNRESET',
        snippet: 'connection closed or reset (ECONNRESET)',
      },
      {
        label: 'offline',
        err: new TypeError('Failed to fetch'),
        online: false,
        kind: 'offline',
        snippet: 'no network connection (offline)',
      },
      {
        label: 'abort',
        err: new DOMException('The operation was aborted', 'AbortError'),
        kind: 'abort',
        snippet: 'request aborted',
      },
      {
        label: 'abort code',
        err: Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('aborted'), { code: 'ABORT_ERR' }) }),
        kind: 'abort',
        code: 'ABORT_ERR',
        snippet: 'request aborted (ABORT_ERR)',
      },
    ];

    for (const c of cases) {
      const diag = classifyNetworkError(c.err, { online: c.online });
      expect(diag.kind, c.label).toBe(c.kind);
      expect(diag.code, c.label).toBe(c.code);
      expect(diag.detail, c.label).toBe(c.snippet);

      vi.stubGlobal('navigator', { onLine: c.online ?? true });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(c.err));

      let caught: unknown;
      try {
        await chat(baseOpts());
      } catch (e) {
        caught = e;
      }
      expect(caught, c.label).toBeInstanceOf(NetworkError);
      expect(caught, c.label).toBeInstanceOf(ProviderNetworkError);
      const pErr = caught as ProviderNetworkError;
      expect(pErr.kind, c.label).toBe(c.kind);
      expect(pErr.diagnostic, c.label).toBe(c.snippet);
      expect(pErr.message, c.label).toBe(`Could not reach OpenRouter: ${c.snippet}.`);
      expect(pErr.message).not.toContain('sk-or-v1-leak999');
      expect(pErr.message).not.toContain('secret_hdr');
      expect(pErr.message).not.toContain('https://');
      expect(pErr.message).not.toContain('Authorization');
    }
  });

  it('still throws AbortedError when caller AbortSignal is aborted', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn((_u: string, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })));

    const opts = { ...baseOpts(), signal: controller.signal };
    const promise = chat(opts);
    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(AbortedError);
  });
});
