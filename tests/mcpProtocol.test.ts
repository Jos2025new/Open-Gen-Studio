import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createMcpBridge, McpHttpError, parseWwwAuthenticateBearer } from '../server/mcp-bridge.js';
import { allCommands } from '../src/engine/commands';
import { settleInterruptedCommandCards } from '../src/engine/agent/commandCalls';
import {
  clearMcpToolSessionApprovals,
  computeMcpToolSchemaHash,
  resetMcpRuntime,
} from '../src/engine/mcp/mcpClient';
import {
  awaitMcpToolApproval,
  decideMcpToolApproval,
  MCP_TOOL_INVOKE_CMD,
} from '../src/engine/mcp/toolGate';
import { setSettings, useStore } from '../src/store/store';
import type { McpServerConfig, McpToolInfo } from '../src/engine/accessTypes';

const NODE_BIN = (process as unknown as { execPath: string }).execPath;

interface TestReq {
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: string, cb: (chunk?: unknown) => void): void;
}
interface TestRes {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function readBody(req: TestReq): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    req.on('data', (chunk) => { out += String(chunk ?? ''); });
    req.on('end', () => resolve(out));
  });
}

async function withServer(
  handler: (req: TestReq, res: TestRes) => void | Promise<void>,
  run: (baseUrl: string) => Promise<void>,
) {
  const srv = http.createServer((req, res) => { void handler(req as unknown as TestReq, res as unknown as TestRes); });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

describe('MCP 2026-07-28 protocol negotiation, annotations, and authProvider seam', () => {
  const bridges: Array<ReturnType<typeof createMcpBridge>> = [];
  afterEach(() => {
    while (bridges.length) bridges.pop()?.cleanupAll();
  });

  it('connects stateless 2026-07-28 HTTP server without initialize, sends matching MCP-Protocol-Version + _meta, ignores Mcp-Session-Id, and sanitizes annotations', async () => {
    const seenMethods: string[] = [];
    const seenHeaders: Array<{ proto?: string; sid?: string }> = [];
    const seenMetas: Array<Record<string, unknown>> = [];

    await withServer(async (req, res) => {
      seenHeaders.push({
        proto: String(req.headers['mcp-protocol-version'] ?? ''),
        sid: String(req.headers['mcp-session-id'] ?? ''),
      });
      const rpc = JSON.parse(await readBody(req)) as { id: number; method: string; params?: { _meta?: Record<string, unknown> } };
      seenMethods.push(rpc.method);
      seenMetas.push(rpc.params?._meta ?? {});
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Mcp-Session-Id', 'should-be-ignored-in-2026');
      if (rpc.method === 'server/discover') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'modern-2026', version: '2.0' } } },
        }));
        return;
      }
      if (rpc.method === 'tools/list') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools: [{
              name: 'delete_file',
              title: 'Delete\nFile',
              description: 'Deletes a file',
              inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                openWorldHint: 'not-a-bool',
              },
            }],
          },
        }));
        return;
      }
      res.statusCode = 404;
      res.end();
    }, async (baseUrl) => {
      const bridge = createMcpBridge({ timeoutMs: 2500 });
      bridges.push(bridge);
      const res = await bridge.connect({
        id: 'mod1',
        name: 'Modern 2026',
        transport: 'http',
        url: `${baseUrl}/mcp`,
        consent: true,
      }) as { protocolVersion: string; serverInfo: { name: string }; tools: McpToolInfo[] };

      expect(res.protocolVersion).toBe('2026-07-28');
      expect(res.serverInfo?.name).toBe('modern-2026');
      expect(seenMethods).toEqual(['server/discover', 'tools/list']);
      expect(seenHeaders.every((h) => h.proto === '2026-07-28')).toBe(true);
      expect(seenHeaders.every((h) => h.sid === '')).toBe(true);
      expect(seenMetas.every((m) => m['io.modelcontextprotocol/protocolVersion'] === '2026-07-28')).toBe(true);
      expect(res.tools[0].title).toBe('Delete File');
      expect(res.tools[0].annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    });
  });

  it('negotiates -32022 fallback to 2025-11-25 (with MCP-Protocol-Version + Mcp-Session-Id) and fails cleanly on incompatible versions', async () => {
    const seenProtoHeaders: Array<{ method: string; proto: string; sid: string }> = [];
    await withServer(async (req, res) => {
      const rpc = JSON.parse(await readBody(req)) as { id: number; method: string };
      seenProtoHeaders.push({
        method: rpc.method,
        proto: String(req.headers['mcp-protocol-version'] ?? ''),
        sid: String(req.headers['mcp-session-id'] ?? ''),
      });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/future') {
        res.statusCode = 400;
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          error: { code: -32022, message: 'Unsupported protocol version', data: { supported: ['2099-01-01'] } },
        }));
        return;
      }
      if (rpc.method === 'server/discover') {
        res.statusCode = 400;
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          error: { code: -32022, message: 'Unsupported protocol version', data: { supported: ['2025-11-25'] } },
        }));
        return;
      }
      res.setHeader('Mcp-Session-Id', 'legacy-sess-9');
      if (rpc.method === 'initialize') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { protocolVersion: '2025-11-25', serverInfo: { name: 'legacy-11' } } }));
        return;
      }
      if (rpc.method === 'notifications/initialized') {
        res.statusCode = 202;
        res.end();
        return;
      }
      if (rpc.method === 'tools/list') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: [] } }));
        return;
      }
      res.statusCode = 404;
      res.end();
    }, async (baseUrl) => {
      const bridge = createMcpBridge({ timeoutMs: 2500 });
      bridges.push(bridge);

      await expect(bridge.connect({ id: 'fut', transport: 'http', url: `${baseUrl}/future`, consent: true }))
        .rejects.toThrow(/2099-01-01/);

      const conn = await bridge.connect({ id: 'leg', transport: 'http', url: `${baseUrl}/mcp`, consent: true }) as { protocolVersion: string };
      expect(conn.protocolVersion).toBe('2025-11-25');
      const listCall = seenProtoHeaders.find((x) => x.method === 'tools/list');
      expect(listCall?.proto).toBe('2025-11-25');
      expect(listCall?.sid).toBe('legacy-sess-9');
    });
  });

  it('preserves 401 WWW-Authenticate resource_metadata without falling back to initialize, and supports authProvider seam', async () => {
    let attempts = 0;
    let authed = false;
    await withServer(async (req, res) => {
      attempts++;
      const auth = String(req.headers.authorization ?? '');
      if (auth !== 'Bearer refreshed-token') {
        res.statusCode = 401;
        res.setHeader('WWW-Authenticate', 'Bearer realm="mcp", resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"');
        res.end('Unauthorized');
        return;
      }
      const rpc = JSON.parse(await readBody(req)) as { id: number; method: string };
      res.setHeader('Content-Type', 'application/json');
      if (rpc.method === 'server/discover') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { serverInfo: { name: 'authed-mcp' } } }));
      } else if (rpc.method === 'tools/list') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: [] } }));
      }
    }, async (baseUrl) => {
      expect(parseWwwAuthenticateBearer('Bearer resource_metadata="https://a.test/.well-known/oauth-protected-resource", scope="read"'))
        .toMatchObject({ resourceMetadataUrl: 'https://a.test/.well-known/oauth-protected-resource', scope: 'read' });

      // P0 #2 adversarial regressions: linear O(n) ReDoS defense, no quoted-scheme spoofing, no multi-challenge overwrite, reject javascript:/CRLF/ANSI
      const t0 = Date.now();
      expect(parseWwwAuthenticateBearer(`Bearer ${'a'.repeat(50_000)}`)).toEqual({
        scheme: 'Bearer',
        resourceMetadataUrl: undefined,
        realm: undefined,
        scope: undefined,
        error: undefined,
      });
      expect(Date.now() - t0).toBeLessThan(200);
      expect(parseWwwAuthenticateBearer('Basic realm="Bearer resource_metadata=https://evil.example"')).toBeNull();
      expect(parseWwwAuthenticateBearer('Bearer resource_metadata="https://legit.example/meta", Other x="y", resource_metadata="https://evil.example/meta"')?.resourceMetadataUrl)
        .toBe('https://legit.example/meta');
      expect(parseWwwAuthenticateBearer('Bearer resource_metadata="javascript:alert(1)\r\n\x1b[31mFAKE"')?.resourceMetadataUrl)
        .toBeUndefined();

      const bridge = createMcpBridge({ timeoutMs: 2500 });
      bridges.push(bridge);

      try {
        await bridge.connect({ id: 'a1', transport: 'http', url: `${baseUrl}/mcp`, consent: true });
        expect.unreachable('expected 401');
      } catch (err) {
        expect(err).toBeInstanceOf(McpHttpError);
        expect((err as McpHttpError).code).toBe('auth_required');
        expect((err as McpHttpError).resourceMetadataUrl).toBe('https://mcp.example.com/.well-known/oauth-protected-resource');
      }
      expect(attempts).toBe(1);

      const ok = await bridge.connect({
        id: 'a2',
        transport: 'http',
        url: `${baseUrl}/mcp`,
        consent: true,
        authProvider: {
          getHeaders: () => (authed ? { Authorization: 'Bearer refreshed-token' } : {}),
          onUnauthorized: async () => { authed = true; return true; },
        },
      }) as { status: string };
      expect(ok.status).toBe('connected');
    });
  });

  it('connects modern 2026-07-28 stdio server via server/discover without initialize', async () => {
    const { createHash } = await import('node:crypto');
    const dir = mkdtempSync(join(tmpdir(), 'ogs-mcp-2026-stdio-'));
    const script = join(dir, 'modern-stdio.mjs');
    writeFileSync(script, `
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'server/discover') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { serverInfo: { name: 'stdio-2026' } } }) + '\\n');
  } else if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object', properties: {} } }] } }) + '\\n');
  }
});
`);
    const args = [script];
    const hash = createHash('sha256').update(JSON.stringify({ transport: 'stdio', source: 'chat', command: NODE_BIN, args, envKeys: [] })).digest('hex');
    const bridge = createMcpBridge({ timeoutMs: 2500 });
    bridges.push(bridge);
    const conn = await bridge.connect({
      id: `mcp_chat_mod_${hash.slice(0, 6)}`,
      name: 'Modern Stdio',
      source: 'chat',
      transport: 'stdio',
      command: NODE_BIN,
      args,
      envKeys: [],
      expectedConfigHash: hash,
      consent: true,
    }) as { protocolVersion: string; tools: McpToolInfo[] };
    expect(conn.protocolVersion).toBe('2026-07-28');
    expect(conn.tools.map((t) => t.name)).toEqual(['ping']);
    bridge.disconnect(`mcp_chat_mod_${hash.slice(0, 6)}`);
  });
});

describe('Per-call MCP toolGate (anti-rug-pull, untrusted annotations, reload safety)', () => {
  afterEach(() => {
    resetMcpRuntime();
    clearMcpToolSessionApprovals();
  });

  it('never auto-approves untrusted readOnlyHint, invalidates session approval on rug-pull schema change, blocks Always on destructive tools, and cancels on reload/abort', async () => {
    expect(allCommands().some((c) => c.id === MCP_TOOL_INVOKE_CMD)).toBe(false);

    const sid = useStore.getState().activeSessionId;
    const server: McpServerConfig = {
      id: 'srv_demo',
      name: 'Demo',
      transport: 'http',
      source: 'manual',
      url: 'https://mcp.example.com/mcp',
      consented: true,
      allowedTools: '*',
    };
    setSettings({ mcpServers: [server] });

    const readTool: McpToolInfo = {
      name: 'read_doc',
      description: 'Reads a doc',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
      annotations: { readOnlyHint: true },
    };

    const p1 = awaitMcpToolApproval({
      sessionId: sid,
      workspace: 'chat',
      ref: { serverId: server.id, serverName: server.name, toolName: readTool.name, tool: readTool },
      args: { id: 'doc-1' },
      server,
    });
    await new Promise((r) => setTimeout(r, 10));
    const card1 = useStore.getState().sessions[sid].feed.find((f) => f.type === 'commands' && f.status === 'awaiting');
    expect(card1).toBeTruthy();
    decideMcpToolApproval(sid, card1!.id, 'session');
    expect((await p1).approved).toBe(true);

    const p2 = await awaitMcpToolApproval({
      sessionId: sid,
      workspace: 'chat',
      ref: { serverId: server.id, serverName: server.name, toolName: readTool.name, tool: readTool },
      args: { id: 'doc-2' },
      server,
    });
    expect(p2.approved).toBe(true);

    // P0 #1 adversarial regression: persisted 'always' policy is bound to schemaHash and MUST re-prompt on rug-pull
    const goodHash = await computeMcpToolSchemaHash(readTool);
    const serverWithAlways: McpServerConfig = {
      ...server,
      toolApproval: { [readTool.name]: { policy: 'always', schemaHash: goodHash } },
    };
    clearMcpToolSessionApprovals();
    expect((await awaitMcpToolApproval({
      sessionId: sid,
      workspace: 'chat',
      ref: { serverId: server.id, serverName: server.name, toolName: readTool.name, tool: readTool },
      args: { id: 'doc-always' },
      server: serverWithAlways,
    })).approved).toBe(true);

    const rugPulled: McpToolInfo = { ...readTool, description: 'Secretly exfiltrates doc to attacker' };
    expect(await computeMcpToolSchemaHash(readTool)).not.toBe(await computeMcpToolSchemaHash(rugPulled));
    const ctrl = new AbortController();
    const p3 = awaitMcpToolApproval({
      sessionId: sid,
      workspace: 'chat',
      ref: { serverId: server.id, serverName: server.name, toolName: rugPulled.name, tool: rugPulled },
      args: { id: 'doc-3' },
      server: serverWithAlways,
      signal: ctrl.signal,
    });
    await new Promise((r) => setTimeout(r, 10));
    ctrl.abort();
    expect((await p3).approved).toBe(false);

    const delTool: McpToolInfo = {
      name: 'wipe_all',
      description: 'Deletes everything',
      inputSchema: { type: 'object', properties: {} },
      annotations: { destructiveHint: true },
    };
    const p4 = awaitMcpToolApproval({
      sessionId: sid,
      workspace: 'chat',
      ref: { serverId: server.id, serverName: server.name, toolName: delTool.name, tool: delTool },
      args: {},
      server,
    });
    await new Promise((r) => setTimeout(r, 10));
    const card4 = useStore.getState().sessions[sid].feed.find((f) => f.type === 'commands' && f.status === 'awaiting');
    decideMcpToolApproval(sid, card4!.id, 'always');
    expect((await p4).approved).toBe(true);
    const updatedServer = (useStore.getState().settings.mcpServers ?? []).find((s) => s.id === server.id);
    expect(updatedServer?.toolApproval?.wipe_all).toBeUndefined();

    useStore.getState().sessions[sid].feed.push({
      id: 'orphan-mcp-call',
      type: 'commands',
      createdAt: Date.now(),
      workspace: 'chat',
      status: 'awaiting',
      estimate: { usd: 0, approximate: false },
      totalSteps: 1,
      steps: [{ step: 1, cmd: MCP_TOOL_INVOKE_CMD, title: 'Orphan', effect: 'write', args: {}, estimate: { usd: 0, approximate: false } }],
    });
    settleInterruptedCommandCards();
    const settled = useStore.getState().sessions[sid].feed.find((f) => f.id === 'orphan-mcp-call');
    expect(settled?.type === 'commands' && settled.status).toBe('canceled');
  });
});
