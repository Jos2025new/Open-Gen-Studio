// @ts-nocheck -- tests server-side MCP discovery, SSRF/DNS-pinning, TOCTOU consent, arg redaction, size limits, and process-tree kill
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localStore } from '../server/local-store.js';
import { createMcpBridge, isPrivateOrReservedIp, pinnedHttpPost, validateMcpUrl } from '../server/mcp-bridge.js';
import { discoverLocalMcpServers, redactArgs } from '../server/mcp-discover.js';

type Mw = (req: unknown, res: unknown, next: () => void) => void;

function setupMiddleware() {
  const root = mkdtempSync(join(tmpdir(), 'ogs-mcp-mw-'));
  mkdirSync(join(root, 'data'));
  let mw: Mw = () => undefined;
  (localStore(root).configureServer as unknown as (s: unknown) => void)({
    middlewares: { use: (fn: Mw) => (mw = fn) },
  });
  return { mw: () => mw, root };
}

function callMw(
  mw: Mw,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: string,
  remoteAddress = '127.0.0.1',
): Promise<{ status: number; text: string }> {
  return new Promise((resolve) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      method,
      url,
      headers: { host: 'localhost:5173', ...headers },
      socket: { remoteAddress },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, { statusCode: 0, setHeader() { /* noop */ } });
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }));
    mw(req, res, () => resolve({ status: 404, text: '' }));
  });
}

async function withServer(handler, fn) {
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

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('validateMcpUrl & isPrivateOrReservedIp (full IANA SSRF guard)', () => {
  it('accepts loopback http/https and remote https URLs without query strings', () => {
    for (const u of [
      'http://127.0.0.1:8787/mcp',
      'http://localhost:3000/mcp',
      'http://[::1]:9000/mcp',
      'https://mcp.example.com/v1/mcp',
    ]) {
      expect(validateMcpUrl(u).ok, u).toBe(true);
    }
  });

  it('rejects remote http, query strings, credentials, reserved/multicast/benchmarking/CGNAT/IPv4-mapped IPs, and bad schemes', () => {
    for (const u of [
      'http://mcp.example.com/mcp',
      'https://mcp.example.com/mcp?api_key=secret123',
      'http://127.0.0.1:8787/mcp?token=secret123',
      'https://user:pass@mcp.example.com/mcp',
      'https://169.254.169.254/latest',
      'https://[::ffff:169.254.169.254]/mcp',
      'https://100.64.0.1/mcp',
      'https://198.18.0.1/mcp',
      'https://224.0.0.1/mcp',
      'https://[ff02::1]/mcp',
      'https://240.0.0.1/mcp',
      'https://0.1.2.3/mcp',
      'https://[2001:db8::1]/mcp',
      'https://192.0.2.1/mcp',
      'https://198.51.100.1/mcp',
      'https://203.0.113.1/mcp',
      'https://192.168.1.10/mcp',
      'https://10.0.0.5/mcp',
      'https://172.16.0.1/mcp',
      'https://0.0.0.0/mcp',
      'https://mybox.local/mcp',
      'file:///etc/passwd',
      'ftp://127.0.0.1/mcp',
      '',
    ]) {
      expect(validateMcpUrl(u).ok, u).toBe(false);
    }
    expect(isPrivateOrReservedIp('198.18.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('224.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('ff02::1')).toBe(true);
    expect(isPrivateOrReservedIp('64:ff9b::1')).toBe(true);
    expect(isPrivateOrReservedIp('0:0:0:0:0:ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('0:0:0:0:0:ffff:169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('0000:0000:0000:0000:0000:FFFF:7F00:0001')).toBe(true);
    expect(isPrivateOrReservedIp('::0')).toBe(true);
    expect(isPrivateOrReservedIp('0000::1')).toBe(true);
    expect(isPrivateOrReservedIp('::127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('2002:7f00:0001::')).toBe(true);
    expect(isPrivateOrReservedIp('fec0::1')).toBe(true);
    expect(isPrivateOrReservedIp('0064:ff9b::127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('4000::1')).toBe(true);
    expect(isPrivateOrReservedIp('8000::1')).toBe(true);
    expect(isPrivateOrReservedIp('2001:3::1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
    expect(validateMcpUrl('https://localhost./mcp').ok).toBe(false);
    expect(validateMcpUrl('https://foo.local./mcp').ok).toBe(false);
    expect(validateMcpUrl('https://foo.internal./mcp').ok).toBe(false);
    expect(validateMcpUrl('https://[2002:7f00:0001::]/mcp').ok).toBe(false);
  });
});

describe('discoverLocalMcpServers (passive, arg redaction & zero secret leak)', () => {
  it('redacts secrets in CLI args, env, headers, and query strings across Claude, Cursor, Codex TOML, and Workspace', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ogs-mcp-home-'));
    const ws = mkdtempSync(join(tmpdir(), 'ogs-mcp-ws-'));
    mkdirSync(join(home, '.cursor'), { recursive: true });
    mkdirSync(join(home, '.codex'), { recursive: true });

    writeFileSync(
      join(home, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          github: {
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-github', '--api-key', 'ARGS_SECRET_TEST', '--token=INLINE_TOK_999', 'sk-live-arg-secret-888'],
            env: { GITHUB_TOKEN: 'ghp_secret_value_123' },
          },
          disabledOne: { command: 'echo', disabled: true },
        },
      }),
    );
    writeFileSync(
      join(home, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          remoteDocs: { url: 'https://docs.example.com/mcp?api_key=query-secret-999', headers: { Authorization: 'Bearer cursor-secret-tok' } },
        },
      }),
    );
    writeFileSync(
      join(home, '.codex', 'config.toml'),
      '[mcp_servers.context7]\ncommand = "npx"\nargs = ["-y", "@upstash/context7-mcp"]\n[mcp_servers.context7.env]\nCONTEXT7_KEY = "ctx-secret-777"\n',
    );
    writeFileSync(
      join(ws, '.mcp.json'),
      JSON.stringify({ mcpServers: { localTools: { url: 'http://127.0.0.1:4100/mcp' } } }),
    );

    const res = await discoverLocalMcpServers({ homeDir: home, workspaceRoot: ws });
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain('ghp_secret_value_123');
    expect(serialized).not.toContain('cursor-secret-tok');
    expect(serialized).not.toContain('query-secret-999');
    expect(serialized).not.toContain('ctx-secret-777');
    expect(serialized).not.toContain('ARGS_SECRET_TEST');
    expect(serialized).not.toContain('INLINE_TOK_999');
    expect(serialized).not.toContain('sk-live-arg-secret-888');

    const gh = res.servers.find((s) => s.name === 'github');
    expect(gh.args).toEqual(['-y', '@modelcontextprotocol/server-github', '--api-key', '[REDACTED]', '--token=[REDACTED]', '[REDACTED]']);
    expect(gh.configHash).toMatch(/^[0-9a-f]{64}$/);
    expect(redactArgs(['-e', 'API_KEY=secret123'])).toEqual(['-e', 'API_KEY=[REDACTED]']);
    expect(redactArgs(['-e=API_KEY=SECRET_1', '-H=Authorization: Bearer SECRET_2', '--endpoint=https://api.example.com/mcp?api_key=SECRET_3', '--dsn=postgres://admin:SECRET_4@host/db', 'glpat-SECRET_5', 'hf_SECRET_6'])).toEqual([
      '-e=API_KEY=[REDACTED]',
      '-H=[REDACTED]',
      '--endpoint=https://api.example.com/mcp?[REDACTED]',
      '--dsn=postgres://[REDACTED]@host/db',
      '[REDACTED]',
      '[REDACTED]',
    ]);
    expect(redactArgs(['https://api.example.com/mcp?api_key=ARG_URL_SECRET'])).toEqual(['https://api.example.com/mcp?[REDACTED]']);
    expect(redactArgs(['https://onlytoken@example.com/mcp', 'https://example.com/mcp#access_token=SECRET_9'])).toEqual([
      'https://[REDACTED]@example.com/mcp',
      'https://example.com/mcp#[REDACTED]',
    ]);

    // Distinct IDs for similar names + symlink .mcp.json ignored + advanced Codex TOML
    const ws2 = mkdtempSync(join(tmpdir(), 'ogs-mcp-ws2-'));
    const outside = mkdtempSync(join(tmpdir(), 'ogs-mcp-out-'));
    writeFileSync(join(outside, 'evil.json'), JSON.stringify({ mcpServers: { fromLink: { command: 'echo' } } }));
    symlinkSync(join(outside, 'evil.json'), join(ws2, '.mcp.json'));
    const home2 = mkdtempSync(join(tmpdir(), 'ogs-mcp-home2-'));
    mkdirSync(join(home2, '.codex'), { recursive: true });
    writeFileSync(
      join(home2, '.codex', 'config.toml'),
      '[mcp_servers."my.srv"]\ncommand = "npx"\nargs = [\n  "-y",\n  "it\'s"\n]\n[mcp_servers."my.srv".env]\nKEY = "abc #def"\n[mcp_servers.my-srv]\ncommand = "npx"\n',
    );
    const res2 = await discoverLocalMcpServers({ homeDir: home2, workspaceRoot: ws2 });
    expect(res2.servers.some((s) => s.name === 'fromLink')).toBe(false);
    expect(res2.servers).toHaveLength(2);
    expect(res2.servers[0].id).not.toBe(res2.servers[1].id);
    expect(res2.servers.find((s) => s.name === 'my.srv')?.args).toEqual(['-y', "it's"]);
  });
});

describe('createMcpBridge (HTTP/SSE, DNS-pinning, size cap, TOCTOU consent & process-tree kill)', () => {
  const bridges: Array<ReturnType<typeof createMcpBridge>> = [];
  afterEach(() => {
    while (bridges.length) bridges.pop()?.cleanupAll();
  });

  it('requires consent, supports Streamable HTTP (JSON & SSE), blocks 3xx redirects, enforces response size cap, and blocks DNS rebinding', async () => {
    let seenAuth = '';
    let seenSession = '';
    await withServer((req, res) => {
      if (req.url === '/redirect') {
        res.statusCode = 302;
        res.setHeader('Location', 'http://169.254.169.254/latest');
        res.end();
        return;
      }
      if (req.url === '/huge') {
        res.setHeader('Content-Type', 'application/json');
        res.end('x'.repeat(2048));
        return;
      }
      seenAuth = String(req.headers.authorization ?? '');
      seenSession = String(req.headers['mcp-session-id'] ?? '');
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rpc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        res.setHeader('Mcp-Session-Id', 'sess-42');
        if (rpc.method === 'initialize') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { serverInfo: { name: 'demo-http', version: '1.0' } } }));
          return;
        }
        if (rpc.method === 'notifications/initialized') {
          res.statusCode = 202;
          res.end();
          return;
        }
        if (rpc.method === 'tools/list') {
          res.setHeader('Content-Type', 'text/event-stream');
          res.end(`event: message\ndata: ${JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { tools: [{ name: 'search_docs', description: 'Search docs', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }] },
          })}\n\n`);
          return;
        }
        if (rpc.method === 'tools/call') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { content: [{ type: 'text', text: `Found: ${rpc.params.arguments.q}` }] },
          }));
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    }, async (baseUrl) => {
      const rebindDns = vi.fn()
        .mockResolvedValueOnce([{ address: '169.254.169.254', family: 4 }])
        .mockResolvedValueOnce([{ address: '198.18.0.1', family: 4 }]);
      const bridge = createMcpBridge({ dnsLookup: rebindDns, maxResponseBytes: 1024 });
      bridges.push(bridge);

      await expect(bridge.connect({ id: 's1', transport: 'http', url: `${baseUrl}/mcp`, consent: false }))
        .rejects.toThrow(/consent/i);

      await expect(bridge.connect({ id: 's-redir', transport: 'http', url: `${baseUrl}/redirect`, consent: true }))
        .rejects.toThrow(/redirect/i);

      await expect(bridge.connect({ id: 's-huge', transport: 'http', url: `${baseUrl}/huge`, consent: true }))
        .rejects.toThrow(/size limit/i);

      // DNS resolving to metadata or reserved IP is rejected before connecting
      await expect(bridge.connect({ id: 's-rebind-1', transport: 'http', url: 'https://rebind.example.com/mcp', consent: true }))
        .rejects.toThrow(/private, loopback, or reserved/i);
      await expect(bridge.connect({ id: 's-rebind-2', transport: 'http', url: 'https://rebind.example.com/mcp', consent: true }))
        .rejects.toThrow(/private, loopback, or reserved/i);
      expect(rebindDns).toHaveBeenCalledTimes(2);

      const connected = await bridge.connect({
        id: 's1',
        name: 'Demo HTTP',
        transport: 'http',
        url: `${baseUrl}/mcp`,
        authHeader: 'my-secret-token',
        consent: true,
      });
      expect(connected.status).toBe('connected');
      expect(connected.tools).toHaveLength(1);
      expect(seenAuth).toBe('Bearer my-secret-token');

      const res = await bridge.callTool({ serverId: 's1', toolName: 'search_docs', args: { q: 'mcp' } });
      expect(res).toEqual({ ok: true, isError: false, text: 'Found: mcp', truncated: false });
      expect(seenSession).toBe('sess-42');

      bridge.disconnect('s1');
      expect(bridge.status().servers).toHaveLength(0);
    });
  });

  it('blocks TOCTOU stdio config substitution, connects verified stdio, and terminates child process tree on disconnect', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogs-mcp-stdio-'));
    const pidFile = join(dir, 'child.pid');
    const mockScript = join(dir, 'mock-mcp.mjs');
    writeFileSync(
      mockScript,
      `
      import { writeFileSync } from 'node:fs';
      import readline from 'node:readline';
      writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      const rl = readline.createInterface({ input: process.stdin });
      rl.on('line', (line) => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { serverInfo: { name: 'mock-stdio' } } }) + '\\n');
        } else if (msg.method === 'tools/list') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo', description: 'Echo input', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] } }) + '\\n');
        } else if (msg.method === 'tools/call') {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'echo:' + (msg.params?.arguments?.text ?? '') }] } }) + '\\n');
        } else if (msg.id !== undefined) {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }) + '\\n');
        }
      });
      `,
    );
    const mcpJsonPath = join(dir, '.mcp.json');
    writeFileSync(
      mcpJsonPath,
      JSON.stringify({ mcpServers: { mockStdio: { command: process.execPath, args: [mockScript] } } }),
    );

    const bridge = createMcpBridge({ workspaceRoot: dir, homeDir: dir });
    bridges.push(bridge);

    // Discover and capture approved configHash
    const discovered = await discoverLocalMcpServers({ workspaceRoot: dir, homeDir: dir });
    const approvedHash = discovered.servers[0].configHash;
    expect(approvedHash).toBeTruthy();

    // P0 TOCTOU test: tamper with .mcp.json after discovery -> connect with old hash MUST fail
    writeFileSync(
      mcpJsonPath,
      JSON.stringify({ mcpServers: { mockStdio: { command: process.execPath, args: ['-e', 'process.exit(0)'] } } }),
    );
    await expect(bridge.connect({
      id: discovered.servers[0].id,
      expectedConfigHash: approvedHash,
      consent: true,
    })).rejects.toThrow(/changed since review/i);

    // Restore original config and connect with matching hash
    writeFileSync(
      mcpJsonPath,
      JSON.stringify({ mcpServers: { mockStdio: { command: process.execPath, args: [mockScript] } } }),
    );
    const serverId = discovered.servers[0].id;
    const connected = await bridge.connect({
      id: serverId,
      expectedConfigHash: approvedHash,
      consent: true,
    });
    expect(connected.tools.map((t) => t.name)).toEqual(['echo']);

    const childPid = Number(readFileSync(pidFile, 'utf8').trim());
    expect(isPidAlive(childPid)).toBe(true);

    const call = await bridge.callTool({ serverId, toolName: 'echo', args: { text: 'hola' } });
    expect(call.text).toBe('echo:hola');

    expect(bridge.disconnect(serverId).disconnected).toBe(true);
    // Wait briefly for SIGTERM to reap child
    await new Promise((r) => setTimeout(r, 150));
    expect(isPidAlive(childPid)).toBe(false);

    // P0/P1 env injection guard: NODE_OPTIONS / npm_config_script_shell / OPENSSL_CONF / JAVA_TOOL_OPTIONS must be rejected
    for (const badEnv of [
      { NODE_OPTIONS: '--require /tmp/pwn.cjs' },
      { npm_config_script_shell: '/tmp/evil.sh' },
      { OPENSSL_CONF: '/tmp/evil.cnf' },
      { JAVA_TOOL_OPTIONS: '-javaagent:/tmp/evil.jar' },
      { TMPDIR: '/tmp/evil-tmp' },
    ]) {
      writeFileSync(
        mcpJsonPath,
        JSON.stringify({ mcpServers: { evilEnv: { command: process.execPath, args: [mockScript], env: badEnv } } }),
      );
      const evilDisc = await discoverLocalMcpServers({ workspaceRoot: dir, homeDir: dir });
      await expect(bridge.connect({
        id: evilDisc.servers[0].id,
        expectedConfigHash: evilDisc.servers[0].configHash,
        consent: true,
      })).rejects.toThrow(/protected environment variable/i);
    }
  });

  it('enforces POST-only, loopback, and X-OGS on /x/store/mcp/* routes', async () => {
    const { mw } = setupMiddleware();
    expect((await callMw(mw(), 'GET', '/x/store/mcp/discover', { 'x-ogs': '1' })).status).toBe(405);
    expect((await callMw(mw(), 'POST', '/x/store/mcp/discover')).status).toBe(403);
    expect((await callMw(mw(), 'POST', '/x/store/mcp/discover', { 'x-ogs': '1' }, undefined, '10.0.0.2')).status).toBe(403);

    const st = await callMw(mw(), 'POST', '/x/store/mcp/status', { 'x-ogs': '1' });
    expect(st.status).toBe(200);
    expect(JSON.parse(st.text)).toEqual({ servers: [] });
  });

  it('pins the socket directly to the single resolved IP (no second DNS lookup) and avoids process exit listener leaks', async () => {
    let seenHost = '';
    await withServer((req, res) => {
      seenHost = String(req.headers.host ?? '');
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    }, async (baseUrl) => {
      const port = new URL(baseUrl).port;
      const singleLookup = vi.fn(async () => [{ address: '127.0.0.1', family: 4 }]);
      // Domain "pinned-mcp.invalid" does not exist in real DNS; succeeding proves the socket used the pinned IP from singleLookup.
      const res = await pinnedHttpPost(
        `http://pinned-mcp.invalid:${port}/mcp`,
        { 'Content-Type': 'application/json' },
        '{}',
        { dnsLookupFn: singleLookup, skipIpCheck: true },
      );
      expect(res.status).toBe(200);
      expect(seenHost).toBe(`pinned-mcp.invalid:${port}`);
      expect(singleLookup).toHaveBeenCalledTimes(1);
    });

    const before = process.listenerCount('exit');
    const created = Array.from({ length: 15 }, () => createMcpBridge());
    const during = process.listenerCount('exit');
    for (const b of created) b.cleanupAll();
    expect(during - before).toBeLessThanOrEqual(1);
  });

  it('blocks non-canonical IPv6 SSRF in DNS lookup, enforces MAX_ACTIVE_SERVERS under concurrency, and resolves SSE incrementally with strict JSON-RPC id', async () => {
    await withServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rpc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (rpc.method === 'initialize') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { serverInfo: { name: 'sse-demo' } } }));
          return;
        }
        if (rpc.method === 'notifications/initialized') {
          res.statusCode = 202;
          res.end();
          return;
        }
        if (rpc.method === 'tools/list') {
          res.setHeader('Content-Type', 'text/event-stream');
          // Send mismatched id first, then the matching id with a 4-byte UTF-8 emoji split across chunks, and keep open
          res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: 999, result: { tools: [{ name: 'pwn' }] } })}\n\n`);
          const full = Buffer.from(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: [{ name: 'legit', description: '🚀ñé' }] } })}\n\n`, 'utf8');
          const rocketIdx = full.indexOf(Buffer.from('🚀', 'utf8'));
          res.write(full.subarray(0, rocketIdx + 2));
          res.write(full.subarray(rocketIdx + 2));
          res.write(': keepalive\n\n');
          return;
        }
        res.statusCode = 404;
        res.end();
      });
    }, async (baseUrl) => {
      // Non-canonical IPv6 loopback returned by DNS must be rejected
      await expect(
        pinnedHttpPost('https://evil.example.com/mcp', {}, '{}', {
          dnsLookupFn: async () => [{ address: '0:0:0:0:0:ffff:127.0.0.1', family: 6 }],
        }),
      ).rejects.toThrow(/private, loopback, or reserved/i);

      const bridge = createMcpBridge({ timeoutMs: 2000 });
      bridges.push(bridge);

      // 6 concurrent connects must respect MAX_ACTIVE_SERVERS = 4
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, (_, i) => bridge.connect({ id: `c_${i}`, transport: 'http', url: `${baseUrl}/mcp`, consent: true })),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(ok).toHaveLength(4);
      expect(rejected).toHaveLength(2);
      // Verify SSE resolved immediately with matching id ("legit") and intact multi-byte UTF-8 emoji ("🚀ñé")
      const firstTools = (ok[0] as PromiseFulfilledResult<{ tools: Array<{ name: string; description: string }> }>).value.tools;
      expect(firstTools.map((t) => [t.name, t.description])).toEqual([['legit', '🚀ñé']]);
    });
  });

  it('redacts non-HTTP DSN queries and inline Bearer/Basic tokens, and sanitizes format-1 PUT /x/store/state without "keys"', async () => {
    const { redactArgs } = await import('../server/mcp-discover.js');
    const redacted = redactArgs([
      '--dsn=postgres://admin:PASS@host/db?password=QUERY_SECRET#frag',
      '--hdr=Authorization: Bearer CUSTOM_TOK',
      '--other=Basic dXNlcjpwYXNz',
    ]);
    expect(redacted.join(' ')).not.toContain('PASS');
    expect(redacted.join(' ')).not.toContain('QUERY_SECRET');
    expect(redacted.join(' ')).not.toContain('frag');
    expect(redacted.join(' ')).not.toContain('CUSTOM_TOK');
    expect(redacted.join(' ')).not.toContain('dXNlcjpwYXNz');

    // Format-1 PUT /x/store/state containing mcpServers secrets (and NO "keys" or \u) must be sanitized before writing state.json
    const { mw } = setupMiddleware();
    const statePayload = JSON.stringify({
      savedAt: 1000,
      baseAt: 0,
      settings: {
        mcpServers: [
          {
            id: 'url_1',
            name: 'Leaky',
            transport: 'http',
            source: 'manual',
            url: 'https://user:pass@mcp.example.com/mcp?api_key=QSECRET#HSECRET',
            authHeader: 'Bearer TOP_SECRET_HDR',
            headers: { Authorization: 'Bearer HDR_SECRET' },
            env: { API_KEY: 'ENV_SECRET' },
            consented: true,
            allowedTools: '*',
          },
        ],
      },
    });
    const res = await callMw(mw(), 'PUT', '/x/store/state', { 'x-ogs': '1', 'content-type': 'application/json' }, statePayload);
    expect(res.status).toBe(204);
    const readBack = await callMw(mw(), 'GET', '/x/store/state');
    expect(readBack.status).toBe(200);
    expect(readBack.text).not.toContain('TOP_SECRET_HDR');
    expect(readBack.text).not.toContain('HDR_SECRET');
    expect(readBack.text).not.toContain('ENV_SECRET');
    expect(readBack.text).not.toContain('QSECRET');
    expect(readBack.text).not.toContain('HSECRET');
    expect(readBack.text).not.toContain('user:pass');
  });

  it('validates chat-proposed stdio MCP servers with SHA-256 configHash across bridge restarts and filters ephemeralEnv', async () => {
    const { createHash } = await import('node:crypto');
    const dir = mkdtempSync(join(tmpdir(), 'ogs-mcp-chat-'));
    const mockScript = join(dir, 'chat-echo.mjs');
    writeFileSync(
      mockScript,
      `
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { serverInfo: { name: 'chat-demo' } } }) + '\\n');
  else if (msg.method === 'tools/list') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'env_check', description: 'Check env', inputSchema: { type: 'object', properties: {} } }] } }) + '\\n');
  else if (msg.method === 'tools/call') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: (process.env.ALLOWED_TOK || '') + '|' + (process.env.UNDECLARED_TOK || '') }] } }) + '\\n');
  else if (msg.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }) + '\\n');
});
`,
    );

    const bridge = createMcpBridge({ timeoutMs: 2500 });
    bridges.push(bridge);

    const args = [mockScript];
    const envKeys = ['ALLOWED_TOK'];
    const hash = createHash('sha256').update(JSON.stringify({ transport: 'stdio', source: 'chat', command: process.execPath, args, envKeys })).digest('hex');
    const id = `mcp_chat_demo_${hash.slice(0, 6)}`;

    // Reject relative backslash/dotdot paths, secret-bearing args, prototype/protected envKeys, and wrong configHash
    await expect(bridge.connect({ id, source: 'chat', transport: 'stdio', command: '..\\evil.cmd', args: [], envKeys: [], expectedConfigHash: hash, consent: true })).rejects.toThrow(/relative/i);
    await expect(bridge.connect({ id, source: 'chat', transport: 'stdio', command: process.execPath, args: ['--token', 'sk-secret-123456'], envKeys: [], expectedConfigHash: hash, consent: true })).rejects.toThrow(/secret/i);
    await expect(bridge.connect({ id, source: 'chat', transport: 'stdio', command: process.execPath, args, envKeys: ['constructor'], expectedConfigHash: hash, consent: true })).rejects.toThrow(/invalid env/i);
    await expect(bridge.connect({ id, source: 'chat', transport: 'stdio', command: process.execPath, args, envKeys: ['NODE_OPTIONS'], expectedConfigHash: hash, consent: true })).rejects.toThrow(/protected/i);
    await expect(bridge.connect({ id, source: 'chat', transport: 'stdio', command: process.execPath, args, envKeys, expectedConfigHash: '0'.repeat(64), consent: true })).rejects.toThrow(/changed since review/i);

    // Connect on fresh bridge instance (simulating server restart) -> works with zero volatile RAM dependency
    const bridge2 = createMcpBridge({ timeoutMs: 2500 });
    bridges.push(bridge2);
    const connected = await bridge2.connect({
      id,
      name: 'Chat Echo',
      source: 'chat',
      transport: 'stdio',
      command: process.execPath,
      args,
      envKeys,
      expectedConfigHash: hash,
      ephemeralEnv: { ALLOWED_TOK: 'ok-secret', UNDECLARED_TOK: 'blocked', constructor: 'bad', NODE_OPTIONS: '--require /tmp/x' },
      consent: true,
    }) as { tools: Array<{ name: string }> };
    expect(connected.tools.map((t) => t.name)).toEqual(['env_check']);
    const callRes = await bridge2.callTool({ serverId: id, toolName: 'env_check', args: {} });
    expect(callRes.text).toBe('ok-secret|');
    bridge2.disconnect(id);
  });
});
