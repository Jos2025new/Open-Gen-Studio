// @ts-nocheck -- drives the Node server with fake streams and injected child_process mocks
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALLOWED_ACCOUNTS, createHostAccountsHandler } from '../server/host-accounts.js';
import { localStore } from '../server/local-store.js';
import { WAVE2_ACCOUNT_SLOTS } from '../src/engine/accessTypes';
import {
  chatHostAccount,
  fetchHostAccounts,
  listHostAccountModels,
  testHostAccount,
} from '../src/engine/providers/hostAccount';

type Mw = (req: unknown, res: unknown, next: () => void) => void;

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
  const done = new Promise<{ status: number; text: string; headers: Record<string, string> }>((resolve) => {
    out.on('finish', () => {
      resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8'), headers: res.hdrs });
    });
  });
  return { res, done };
}

async function callHandler(
  handler: (req: unknown, res: unknown, path: string) => Promise<void>,
  method: string,
  path: string,
  body?: unknown,
) {
  const raw = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
    method,
    url: `/x/store${path}`,
    headers: { host: 'localhost:5173', 'x-ogs': '1' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  const { res, done } = createMockRes();
  await handler(req, res, path);
  return done;
}

function setupMiddleware() {
  const root = mkdtempSync(join(tmpdir(), 'ogs-ha-'));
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
    const { res, done } = createMockRes();
    void done.then(resolve);
    mw(req, res, () => resolve({ status: 404, text: '', headers: {} }));
  });
}

function createFakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdin: Writable & { written: string; ended: boolean };
    stdout: PassThrough;
    stderr: PassThrough;
    killed: boolean;
    exitCode: number | null;
    kill: ReturnType<typeof vi.fn>;
  };
  let written = '';
  let ended = false;
  const stdin = new Writable({
    write(chunk, _enc, cb) {
      written += chunk.toString();
      cb();
    },
    final(cb) {
      ended = true;
      cb();
    },
  });
  Object.defineProperty(stdin, 'written', { get: () => written });
  Object.defineProperty(stdin, 'ended', { get: () => ended });
  const origEnd = stdin.end.bind(stdin);
  stdin.end = ((...args: unknown[]) => {
    ended = true;
    return origEnd(...(args as []));
  }) as typeof stdin.end;

  child.stdin = stdin as typeof child.stdin;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.exitCode = null;
  child.kill = vi.fn(() => {
    child.killed = true;
  });
  return child;
}

function enoentError(bin: string) {
  return Object.assign(new Error(`spawn ${bin} ENOENT`), { code: 'ENOENT' });
}

function parseSseContents(sseText: string): { deltas: string[]; finishReason: string | null; done: boolean } {
  const lines = sseText.split('\n').filter((l) => l.startsWith('data: '));
  const deltas: string[] = [];
  let finishReason: string | null = null;
  let done = false;
  for (const line of lines) {
    const payload = line.slice(6).trim();
    if (payload === '[DONE]') {
      done = true;
      continue;
    }
    const obj = JSON.parse(payload);
    const choice = obj.choices?.[0];
    if (choice?.delta?.content) deltas.push(choice.delta.content);
    if (choice?.finish_reason) finishReason = choice.finish_reason;
  }
  return { deltas, finishReason, done };
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('probeHostAccount (codex, claude, antigravity)', () => {
  it('probes codex across available, login_required, expired, and not_detected', async () => {
    const mode = { state: 'available' as 'available' | 'login_required' | 'expired' | 'not_detected' };
    const execFileFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>, cb: (err: unknown, out?: string, errOut?: string) => void) => {
      expect(bin).toBe('codex');
      expect(opts.shell).toBe(false);
      if (mode.state === 'not_detected') return cb(enoentError('codex'));
      if (args[0] === '--version') return cb(null, 'codex-cli 0.9.1\n', '');
      if (mode.state === 'available') return cb(null, 'Logged in using ChatGPT\n', '');
      if (mode.state === 'expired') return cb(Object.assign(new Error('exit 1'), { code: 1 }), '', 'Session expired. Run codex login.');
      return cb(Object.assign(new Error('exit 1'), { code: 1 }), '', 'Not logged in');
    });
    const handler = createHostAccountsHandler({ execFileFn, spawnFn: vi.fn() });

    expect(await handler.probeHostAccount('codex')).toMatchObject({
      id: 'codex',
      status: 'available',
      version: 'codex-cli 0.9.1',
    });

    mode.state = 'login_required';
    expect((await handler.probeHostAccount('codex')).status).toBe('login_required');

    mode.state = 'expired';
    expect((await handler.probeHostAccount('codex')).status).toBe('expired');

    mode.state = 'not_detected';
    expect((await handler.probeHostAccount('codex')).status).toBe('not_detected');
  });

  it('probes claude across available, login_required, expired, and not_detected', async () => {
    const mode = { state: 'available' as 'available' | 'login_required' | 'expired' | 'not_detected' };
    const execFileFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>, cb: (err: unknown, out?: string, errOut?: string) => void) => {
      expect(bin).toBe('claude');
      expect(opts.shell).toBe(false);
      if (mode.state === 'not_detected') return cb(enoentError('claude'));
      if (args[0] === '--version') return cb(null, '2.1.0 (Claude Code)\n', '');
      if (mode.state === 'available') return cb(null, '{"loggedIn":true}\n', '');
      if (mode.state === 'expired') return cb(Object.assign(new Error('exit 1'), { code: 1 }), '', 'OAuth token expired');
      return cb(null, '{"loggedIn":false}\n', '');
    });
    const handler = createHostAccountsHandler({ execFileFn, spawnFn: vi.fn() });

    expect(await handler.probeHostAccount('claude')).toMatchObject({
      id: 'claude',
      status: 'available',
      version: '2.1.0 (Claude Code)',
    });

    mode.state = 'login_required';
    expect((await handler.probeHostAccount('claude')).status).toBe('login_required');

    mode.state = 'expired';
    expect((await handler.probeHostAccount('claude')).status).toBe('expired');

    mode.state = 'not_detected';
    expect((await handler.probeHostAccount('claude')).status).toBe('not_detected');
  });

  it('probes antigravity via agy --version + agy acp JSON-RPC initialize across all 4 states', async () => {
    const mode = { state: 'available' as 'available' | 'login_required' | 'expired' | 'not_detected' };
    const execFileFn = vi.fn((bin: string, _args: string[], _opts: unknown, cb: (err: unknown, out?: string) => void) => {
      expect(bin).toBe('agy');
      if (mode.state === 'not_detected') return cb(enoentError('agy'));
      return cb(null, 'agy 1.4.0\n');
    });
    const spawnFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>) => {
      expect(bin).toBe('agy');
      expect(args).toEqual(['acp']);
      expect(opts.shell).toBe(false);
      const child = createFakeChild();
      const origWrite = child.stdin.write.bind(child.stdin);
      let buf = '';
      child.stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
        const ret = origWrite(chunk as string, ...(rest as []));
        buf += String(chunk);
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const req = JSON.parse(line);
          queueMicrotask(() => {
            if (req.method === 'initialize') {
              expect(child.stdin.ended).toBe(false);
              expect(req.params).toMatchObject({ protocolVersion: 1, clientCapabilities: {} });
              if (mode.state === 'expired') {
                child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32001, message: 'Session expired' } }) + '\n');
              } else {
                child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1 } }) + '\n');
              }
            } else if (req.method === 'session/new') {
              if (mode.state === 'available') {
                child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { sessionId: 'ses_probe' } }) + '\n');
              } else {
                child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: 'Authentication required' } }) + '\n');
              }
            }
          });
        }
        return ret;
      }) as typeof child.stdin.write;
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn, spawnFn });
    expect(await handler.probeHostAccount('antigravity')).toMatchObject({
      id: 'antigravity',
      status: 'available',
      version: 'agy 1.4.0',
    });

    mode.state = 'login_required';
    expect((await handler.probeHostAccount('antigravity')).status).toBe('login_required');

    mode.state = 'expired';
    expect((await handler.probeHostAccount('antigravity')).status).toBe('expired');

    mode.state = 'not_detected';
    expect((await handler.probeHostAccount('antigravity')).status).toBe('not_detected');
  });

  it('POST /accounts/probe probes all 3 accounts and POST /accounts/test tests one account', async () => {
    const execFileFn = vi.fn((bin: string, args: string[], _opts: unknown, cb: (err: unknown, out?: string) => void) => {
      if (args[0] === '--version') return cb(null, `${bin} 1.0.0`);
      return cb(null, 'ok');
    });
    const spawnFn = vi.fn(() => {
      const child = createFakeChild();
      const origWrite = child.stdin.write.bind(child.stdin);
      child.stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
        const ret = origWrite(chunk as string, ...(rest as []));
        const msg = JSON.parse(String(chunk).trim());
        queueMicrotask(() => {
          if (msg.method === 'initialize') child.stdout.write('{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}\n');
          if (msg.method === 'session/new') child.stdout.write('{"jsonrpc":"2.0","id":2,"result":{"sessionId":"s1"}}\n');
        });
        return ret;
      }) as typeof child.stdin.write;
      return child;
    });
    const handler = createHostAccountsHandler({ execFileFn, spawnFn });

    const listRes = await callHandler(handler, 'POST', '/accounts/probe', {});
    expect(listRes.status).toBe(200);
    expect(listRes.headers['cache-control']).toBe('no-store');
    const { accounts } = JSON.parse(listRes.text);
    expect(accounts.map((a: { id: string }) => a.id)).toEqual([...ALLOWED_ACCOUNTS]);
    expect(accounts.every((a: { status: string }) => a.status === 'available')).toBe(true);

    const testRes = await callHandler(handler, 'POST', '/accounts/test', { id: 'codex' });
    expect(testRes.status).toBe(200);
    expect(JSON.parse(testRes.text)).toMatchObject({ ok: true, account: { id: 'codex', status: 'available' } });
  });
});

describe('POST /accounts/chat streaming conversion', () => {
  it('streams codex exec --json JSONL events to OpenAI SSE and calls stdin.end()', async () => {
    let capturedChild: ReturnType<typeof createFakeChild> | null = null;
    const spawnFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>) => {
      expect(bin).toBe('codex');
      expect(args).toEqual(['exec', '--sandbox', 'read-only', '--json', '--skip-git-repo-check', '-']);
      expect(opts.shell).toBe(false);
      const child = createFakeChild();
      capturedChild = child;
      queueMicrotask(() => {
        child.stdout.write('{"type":"item.delta","item_id":"m1","delta":"Hello "}\n');
        child.stdout.write('{"type":"item.completed","item":{"id":"m1","type":"agent_message","text":"Hello world"}}\n');
        child.stdout.write('{"type":"message","content":"!"}\n');
        child.stdout.write('raw fallback line\n');
        child.stdout.end();
        child.exitCode = 0;
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callHandler(handler, 'POST', '/accounts/chat', {
      id: 'codex',
      system: 'Be concise',
      messages: [{ role: 'user', content: 'Say hi' }],
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/event-stream');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(capturedChild?.stdin.ended).toBe(true);
    expect(capturedChild?.stdin.written).toContain('System:\nBe concise');
    expect(capturedChild?.stdin.written).toContain('User:\nSay hi');

    const sse = parseSseContents(res.text);
    // Non-JSON stdout banners/lines are kept for diagnostics, never leaked into assistant SSE deltas.
    expect(sse.deltas).toEqual(['Hello ', 'world', '!']);
    expect(sse.finishReason).toBe('stop');
    expect(sse.done).toBe(true);
  });

  it('streams claude -p --output-format stream-json events to OpenAI SSE and deduplicates result', async () => {
    let capturedChild: ReturnType<typeof createFakeChild> | null = null;
    const spawnFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>) => {
      expect(bin).toBe('claude');
      expect(args.slice(0, 4)).toEqual(['-p', '--tools', '', '--strict-mcp-config']);
      expect(args[4]).toBe('--mcp-config');
      expect(args[5]).toMatch(/empty-mcp\.json$/);
      expect(args.slice(6)).toEqual(['--output-format', 'stream-json', '--verbose']);
      expect(opts.shell).toBe(false);
      const child = createFakeChild();
      capturedChild = child;
      queueMicrotask(() => {
        child.stdout.write('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Direct "}}}\n');
        child.stdout.write('{"type":"assistant","message":{"content":[{"type":"text","text":"Direct reply"}]}}\n');
        child.stdout.write('{"type":"result","subtype":"success","result":"Direct reply"}\n');
        child.stdout.end();
        child.exitCode = 0;
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callHandler(handler, 'POST', '/accounts/chat', {
      id: 'claude',
      prompt: 'Ping',
    });

    expect(res.status).toBe(200);
    expect(capturedChild?.stdin.ended).toBe(true);
    expect(capturedChild?.stdin.written).toBe('Ping');
    const sse = parseSseContents(res.text);
    expect(sse.deltas).toEqual(['Direct ', 'reply']);
    expect(sse.finishReason).toBe('stop');
    expect(sse.done).toBe(true);
  });

  it('runs agy acp initialize -> session/new -> session/prompt -> session/update -> OpenAI SSE', async () => {
    let capturedChild: ReturnType<typeof createFakeChild> | null = null;
    const sentMethods: string[] = [];

    const spawnFn = vi.fn((bin: string, args: string[], opts: Record<string, unknown>) => {
      expect(bin).toBe('agy');
      expect(args).toEqual(['acp']);
      expect(opts.shell).toBe(false);
      const child = createFakeChild();
      capturedChild = child;

      let buf = '';
      const origWrite = child.stdin.write.bind(child.stdin);
      child.stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
        const ret = origWrite(chunk as string, ...(rest as []));
        buf += String(chunk);
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.method) sentMethods.push(msg.method);
          queueMicrotask(() => {
            if (msg.method === 'initialize') {
              expect(msg.params).toMatchObject({ protocolVersion: 1, clientCapabilities: {} });
              child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
            } else if (msg.method === 'session/new') {
              child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'ses_acp_1' } }) + '\n');
            } else if (msg.method === 'session/prompt') {
              expect(msg.params.sessionId).toBe('ses_acp_1');
              expect(msg.params.prompt).toEqual([{ type: 'text', text: 'Create a shot list' }]);
              // Simulate a bidirectional permission request from the ACP server: bridge must cancel it, not deadlock!
              child.stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                id: 99,
                method: 'session/request_permission',
                params: { sessionId: 'ses_acp_1', toolCall: { title: 'Write file' } },
              }) + '\n');
            } else if (msg.id === 99 && msg.result?.outcome?.outcome === 'cancelled') {
              child.stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                method: 'session/update',
                params: { sessionId: 'ses_acp_1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Shot 1: ' } } },
              }) + '\n');
              child.stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                method: 'session/update',
                params: { sessionId: 'ses_acp_1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Wide angle' } } },
              }) + '\n');
              child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: 3, result: { stopReason: 'end_turn' } }) + '\n');
            }
          });
        }
        return ret;
      }) as typeof child.stdin.write;

      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callHandler(handler, 'POST', '/accounts/chat', {
      id: 'antigravity',
      prompt: 'Create a shot list',
    });

    expect(res.status).toBe(200);
    expect(sentMethods).toEqual(['initialize', 'session/new', 'session/prompt']);
    expect(capturedChild?.killed).toBe(true);
    const sse = parseSseContents(res.text);
    expect(sse.deltas).toEqual(['Shot 1: ', 'Wide angle']);
    expect(sse.finishReason).toBe('stop');
    expect(sse.done).toBe(true);
  });
});

describe('security, adversarial inputs, and abort handling', () => {
  it('rejects unknown ids and command injection attempts with 400 without spawning', async () => {
    const execFileFn = vi.fn();
    const spawnFn = vi.fn();
    const handler = createHostAccountsHandler({ execFileFn, spawnFn });

    for (const badId of ['openai', '', null, 'codex; rm -rf /', 'claude && whoami', '$(id)', '../codex']) {
      const rTest = await callHandler(handler, 'POST', '/accounts/test', { id: badId });
      expect(rTest.status, String(badId)).toBe(400);
      const rChat = await callHandler(handler, 'POST', '/accounts/chat', { id: badId, prompt: 'hi' });
      expect(rChat.status, String(badId)).toBe(400);
    }
    expect(execFileFn).not.toHaveBeenCalled();
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it('returns 503 on missing binary (ENOENT) and 401 on auth failure during chat', async () => {
    const spawnMissing = vi.fn(() => {
      const child = createFakeChild();
      queueMicrotask(() => child.emit('error', enoentError('codex')));
      return child;
    });
    const hMissing = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn: spawnMissing });
    const r503 = await callHandler(hMissing, 'POST', '/accounts/chat', { id: 'codex', prompt: 'hi' });
    expect(r503.status).toBe(503);

    const spawnUnauth = vi.fn(() => {
      const child = createFakeChild();
      queueMicrotask(() => {
        child.stderr.write('Not logged in. Please run codex login.\n');
        child.exitCode = 1;
        child.emit('close', 1);
      });
      return child;
    });
    const hUnauth = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn: spawnUnauth });
    const r401 = await callHandler(hUnauth, 'POST', '/accounts/chat', { id: 'codex', prompt: 'hi' });
    expect(r401.status).toBe(401);
  });

  it('enforces local-store loopback, X-OGS, Origin, and HTTP method checks (403/405) without spawning processes', async () => {
    const mw = setupMiddleware();

    expect((await callMw(mw(), 'POST', '/x/store/accounts/probe', {}, '{}', '192.168.1.10')).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/accounts/probe', { 'x-ogs': '0' }, '{}')).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/accounts/probe', { origin: 'https://evil.example' }, '{}')).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/accounts/test', { 'x-ogs': '0' }, JSON.stringify({ id: 'codex' }))).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/accounts/chat', { origin: 'https://evil.example' }, JSON.stringify({ id: 'codex', prompt: 'hi' }))).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/accounts/chat', {}, JSON.stringify({ id: 'codex', prompt: 'hi' }), '10.0.0.5')).status).toBe(403);

    // GET on any /accounts/* route is rejected (404/405), preventing cross-origin GET process spawning
    expect((await callMw(mw(), 'GET', '/x/store/accounts/probe')).status).toBe(405);
    expect((await callMw(mw(), 'GET', '/x/store/accounts/test')).status).toBe(405);
    expect((await callMw(mw(), 'GET', '/x/store/accounts/chat')).status).toBe(405);
  });

  it('kills the spawned child process when the HTTP client aborts', async () => {
    let spawnedChild: ReturnType<typeof createFakeChild> | null = null;
    const spawnFn = vi.fn(() => {
      spawnedChild = createFakeChild();
      return spawnedChild;
    });
    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });

    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ id: 'codex', prompt: 'hi' }))]), {
      method: 'POST',
      url: '/x/store/accounts/chat',
      headers: { host: 'localhost:5173', 'x-ogs': '1' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    const { res } = createMockRes();
    const pending = handler(req, res, '/accounts/chat');
    await new Promise((r) => setTimeout(r, 10));
    expect(spawnedChild).not.toBeNull();
    expect(spawnedChild!.kill).not.toHaveBeenCalled();

    res.emit('close');
    await pending;
    expect(spawnedChild!.kill).toHaveBeenCalledTimes(1);
  });
});

describe('client hostAccount helpers', () => {
  it('fetchHostAccounts merges server statuses with WAVE2_ACCOUNT_SLOTS and falls back on network errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      accounts: [{ id: 'codex', status: 'available', detail: 'Signed in via ChatGPT' }],
    }), { status: 200 })));

    const res = await fetchHostAccounts();
    expect(res.ok).toBe(true);
    expect(res.accounts).toHaveLength(3);
    const codex = res.accounts.find((a) => a.id === 'codex');
    expect(codex?.status).toBe('available');
    expect(codex?.detail).toBe('Signed in via ChatGPT');
    expect(codex?.loginHint).toContain('codex login');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const fallback = await fetchHostAccounts();
    expect(fallback.ok).toBe(false);
    expect(fallback.accounts).toEqual(WAVE2_ACCOUNT_SLOTS);
  });

  it('testHostAccount, listHostAccountModels, and chatHostAccount call the right endpoints and headers', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url === '/x/store/accounts/test') {
        return new Response(JSON.stringify({
          ok: true,
          account: { id: 'claude', status: 'available', detail: 'Logged in' },
        }), { status: 200 });
      }
      return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\n', { status: 200 });
    }));

    const tested = await testHostAccount('claude');
    expect(tested.ok).toBe(true);
    expect(tested.account.status).toBe('available');
    expect(calls[0].url).toBe('/x/store/accounts/test');
    expect((calls[0].init.headers as Record<string, string>)['X-OGS']).toBe('1');

    expect(listHostAccountModels('antigravity')).toEqual([
      {
        id: 'host:antigravity',
        name: 'Antigravity (Local account)',
        tools: false,
        vision: false,
        description: "Chat & creative direction via Antigravity — chat-only mode (no app tools, MCP, or image analysis); uses your CLI's active sign-in.",
      },
    ]);

    const chatRes = await chatHostAccount('codex', { system: 'Sys', messages: [{ role: 'user', content: 'Hi' }] });
    expect(chatRes.ok).toBe(true);
    expect(calls[1].url).toBe('/x/store/accounts/chat');
    expect((calls[1].init.headers as Record<string, string>)['X-OGS']).toBe('1');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      id: 'codex',
      system: 'Sys',
      messages: [{ role: 'user', content: 'Hi' }],
    });
  });

  it('isolates spawned CLIs with allowlisted env (strips canary secrets), empty temp cwd, and enforces max concurrency (429)', async () => {
    const prevCanary = process.env.OGS_CANARY_SECRET_KEY;
    const prevOpenAi = process.env.OPENAI_API_KEY;
    process.env.OGS_CANARY_SECRET_KEY = 'canary-do-not-leak';
    process.env.OPENAI_API_KEY = 'sk-do-not-leak';
    const spawned: Array<{ opts: Record<string, unknown>; child: ReturnType<typeof createFakeChild> }> = [];
    const spawnFn = vi.fn((_bin: string, _args: string[], opts: Record<string, unknown>) => {
      const child = createFakeChild();
      spawned.push({ opts, child });
      return child;
    });
    try {
      const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
      const p1 = callHandler(handler, 'POST', '/accounts/chat', { id: 'codex', prompt: 'turn 1' });
      const p2 = callHandler(handler, 'POST', '/accounts/chat', { id: 'claude', prompt: 'turn 2' });
      await new Promise((r) => setTimeout(r, 15));
      expect(spawned).toHaveLength(2);
      for (const s of spawned) {
        const env = s.opts.env as Record<string, string>;
        expect(env.OGS_CANARY_SECRET_KEY).toBeUndefined();
        expect(env.OPENAI_API_KEY).toBeUndefined();
        expect(String(s.opts.cwd)).not.toBe(process.cwd());
        expect(String(s.opts.cwd)).toContain('ogs-host-');
      }
      // 3rd concurrent chat must be rejected with 429 Too Many Requests
      const r429 = await callHandler(handler, 'POST', '/accounts/chat', { id: 'codex', prompt: 'turn 3' });
      expect(r429.status).toBe(429);
      for (const s of spawned) { s.child.emit('close', 0); }
      await Promise.all([p1, p2]);
    } finally {
      if (prevCanary === undefined) delete process.env.OGS_CANARY_SECRET_KEY; else process.env.OGS_CANARY_SECRET_KEY = prevCanary;
      if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenAi;
    }
  });
});
