// @ts-nocheck -- tests server-side MCP discovery, SSRF validation, HTTP/SSE and stdio bridge
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { localStore } from '../server/local-store.js';
import { createMcpBridge, validateMcpUrl } from '../server/mcp-bridge.js';
import { discoverLocalMcpServers } from '../server/mcp-discover.js';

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

describe('validateMcpUrl (SSRF & protocol guard)', () => {
  it('accepts loopback http/https and remote https URLs', () => {
    for (const u of [
      'http://127.0.0.1:8787/mcp',
      'http://localhost:3000/mcp',
      'http://[::1]:9000/mcp',
      'https://mcp.example.com/v1/mcp',
    ]) {
      expect(validateMcpUrl(u).ok, u).toBe(true);
    }
  });

  it('rejects remote http, credentials, metadata/private/CGNAT/IPv4-mapped-IPv6 IPs, and bad schemes', () => {
    for (const u of [
      'http://mcp.example.com/mcp',
      'https://user:pass@mcp.example.com/mcp',
      'https://169.254.169.254/latest',
      'https://[::ffff:169.254.169.254]/mcp',
      'https://100.64.0.1/mcp',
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
  });
});

describe('discoverLocalMcpServers (passive & zero secret leak)', () => {
  it('discovers Claude, Cursor, Codex TOML, and Workspace configs without returning env or header values', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ogs-mcp-home-'));
    const ws = mkdtempSync(join(tmpdir(), 'ogs-mcp-ws-'));
    mkdirSync(join(home, '.cursor'), { recursive: true });
    mkdirSync(join(home, '.codex'), { recursive: true });

    writeFileSync(
      join(home, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: 'ghp_secret_value_123' } },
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
    expect(res.servers.map((s) => `${s.source}:${s.name}`)).toEqual([
      'claude:github',
      'cursor:remoteDocs',
      'codex:context7',
      'workspace:localTools',
    ]);
    const gh = res.servers.find((s) => s.name === 'github');
    expect(gh.envKeys).toEqual(['GITHUB_TOKEN']);
    const rd = res.servers.find((s) => s.name === 'remoteDocs');
    expect(rd.headerNames).toEqual(['Authorization']);
    expect(rd.url).toBe('https://docs.example.com/mcp');
    const c7 = res.servers.find((s) => s.name === 'context7');
    expect(c7.envKeys).toEqual(['CONTEXT7_KEY']);
  });
});

describe('createMcpBridge (HTTP/SSE + stdio + consent)', () => {
  const bridges: Array<ReturnType<typeof createMcpBridge>> = [];
  afterEach(() => {
    while (bridges.length) bridges.pop()?.cleanupAll();
  });

  it('requires explicit consent, supports Streamable HTTP (JSON & SSE), blocks 3xx redirects, and calls tools', async () => {
    let seenAuth = '';
    let seenSession = '';
    await withServer((req, res) => {
      if (req.url === '/redirect') {
        res.statusCode = 302;
        res.setHeader('Location', 'http://169.254.169.254/latest');
        res.end();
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
      const bridge = createMcpBridge();
      bridges.push(bridge);

      await expect(bridge.connect({ id: 's1', transport: 'http', url: `${baseUrl}/mcp`, consent: false }))
        .rejects.toThrow(/consent/i);

      await expect(bridge.connect({ id: 's-redir', transport: 'http', url: `${baseUrl}/redirect`, consent: true }))
        .rejects.toThrow(/redirect/i);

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

      await expect(bridge.callTool({ serverId: 's1', toolName: 'unknown_tool', args: {} }))
        .rejects.toThrow(/not available/i);

      bridge.disconnect('s1');
      expect(bridge.status().servers).toHaveLength(0);
    });
  });

  it('rejects arbitrary non-discovered stdio commands and connects discovered stdio MCP servers safely', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogs-mcp-stdio-'));
    const mockScript = join(dir, 'mock-mcp.mjs');
    writeFileSync(
      mockScript,
      `
      import readline from 'node:readline';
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
        }
      });
      `,
    );
    writeFileSync(
      join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { mockStdio: { command: process.execPath, args: [mockScript] } } }),
    );

    const bridge = createMcpBridge({ workspaceRoot: dir, homeDir: dir });
    bridges.push(bridge);

    // P0 guard: arbitrary stdio command not discovered on disk is rejected
    await expect(bridge.connect({
      id: 'arbitrary-1',
      transport: 'stdio',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      consent: true,
    })).rejects.toThrow(/discovered/i);

    const connected = await bridge.connect({
      id: 'mcp_workspace_mockstdio',
      consent: true,
    });
    expect(connected.tools.map((t) => t.name)).toEqual(['echo']);

    const call = await bridge.callTool({ serverId: 'mcp_workspace_mockstdio', toolName: 'echo', args: { text: 'hola' } });
    expect(call.text).toBe('echo:hola');

    expect(bridge.disconnect('mcp_workspace_mockstdio').disconnected).toBe(true);
    expect(bridge.status().servers).toHaveLength(0);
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
});
