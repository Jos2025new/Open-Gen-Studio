// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));

import { findCommands, run, type ApprovalRequest } from '../src/engine/commands';
import { COMMAND_REVIEW_CHANGED } from '../src/engine/commands/types';
import { commandCatalog } from '../src/engine/agent/commandCalls';
import { setSettings, useStore } from '../src/store/store';

beforeEach(() => {
  setSettings({ mcpServers: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MCP commands (ADR 0030 — agent install with mandatory user consent)', () => {
  it('registers all 6 mcp.* commands and marks add_url, connect, and remove as needing approval', () => {
    const found = findCommands({ area: 'mcp', signatures: true });
    expect(found.map((c) => c.id)).toEqual([
      'mcp.add_url',
      'mcp.connect',
      'mcp.disconnect',
      'mcp.discover',
      'mcp.list',
      'mcp.remove',
    ]);
    const catalog = commandCatalog();
    expect(catalog).toContain('mcp.add_url');
    expect(catalog).toMatch(/mcp\.add_url .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.connect .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.remove .*\[needs the user's approval\]/);
  });

  it('blocks mcp.add_url without approval, rejects unsafe URLs, and connects only after explicit approval', async () => {
    const fetchCalls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      fetchCalls.push(url);
      if (url === '/x/store/mcp/connect') {
        return new Response(JSON.stringify({
          id: 'url_1',
          status: 'connected',
          tools: [{ name: 'query_docs', description: 'Query docs', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200 });
    }));

    // 1. Unsafe URLs rejected before approval
    for (const badUrl of [
      'http://evil.example.com/mcp',
      'https://docs.example.com/mcp?api_key=SECRET',
      'https://user:pass@docs.example.com/mcp',
      'https://docs.example.com/mcp#frag',
    ]) {
      const res = await run({ cmd: 'mcp.add_url', args: { url: badUrl, name: 'Bad' } }, {
        caller: 'agent',
        approver: async () => true,
      });
      expect(res.ok).toBe(false);
    }
    expect(fetchCalls).toHaveLength(0);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);

    // 2. Denied by user -> nothing stored or connected
    const seenRequests: ApprovalRequest[] = [];
    const denied = await run({ cmd: 'mcp.add_url', args: { url: 'https://docs.example.com/mcp', name: 'Context7' } }, {
      caller: 'agent',
      approver: async (req) => {
        seenRequests.push(req);
        return false;
      },
    });
    expect(denied.ok).toBe(false);
    expect(seenRequests).toHaveLength(1);
    expect(seenRequests[0].steps[0].review?.details.join('\n')).toContain('https://docs.example.com/mcp');
    expect(fetchCalls).toHaveLength(0);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);

    // 3. Approved by user -> stored and connected, tools returned
    const approved = await run({ cmd: 'mcp.add_url', args: { url: 'https://docs.example.com/mcp', name: 'Context7' } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(approved.ok).toBe(true);
    expect(fetchCalls).toContain('/x/store/mcp/connect');
    expect(useStore.getState().settings.mcpServers).toHaveLength(1);
    expect((approved.results[0] as { tools?: string[] })?.tools).toEqual(['query_docs']);

    // 4. Duplicate URL rejected
    const dup = await run({ cmd: 'mcp.add_url', args: { url: 'https://docs.example.com/mcp', name: 'Context7 Dup' } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(dup.ok).toBe(false);
  });

  it('enforces anti-TOCTOU review signature on mcp.connect and supports discover -> connect -> list -> disconnect -> remove', async () => {
    let connectCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/x/store/mcp/discover') {
        return new Response(JSON.stringify({
          servers: [{
            id: 'mcp_ws_demo',
            name: 'Demo\u202EMCP',
            transport: 'stdio',
            source: 'workspace',
            sourceLabel: 'Workspace (.mcp.json)',
            command: 'npx',
            args: ['-y', '@example/mcp'],
            configHash: '1'.repeat(64),
            envKeys: ['TOKEN\u202EKEY'],
          }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/connect') {
        connectCount++;
        return new Response(JSON.stringify({
          id: 'mcp_ws_demo',
          status: 'connected',
          tools: [{ name: 'search', description: 'Search', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/disconnect') {
        return new Response(JSON.stringify({ ok: true, id: 'mcp_ws_demo', disconnected: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200 });
    }));

    // Passive discover (read-only, no approval needed, never connects)
    const disc = await run({ cmd: 'mcp.discover', args: {} }, { caller: 'agent' });
    expect(disc.ok).toBe(true);
    expect(connectCount).toBe(0);
    expect(useStore.getState().settings.mcpServers?.[0]?.consented).toBe(false);

    // TOCTOU attack: configHash mutates while user is approving -> MUST fail with COMMAND_REVIEW_CHANGED
    const toctou = await run({ cmd: 'mcp.connect', args: { id: 'mcp_ws_demo' } }, {
      caller: 'agent',
      approver: async (req) => {
        const details = req.steps[0].review?.details.join('\n') ?? '';
        expect(details).toContain('workspace .mcp.json');
        expect(details).not.toContain('\u202E');
        setSettings((s) => ({
          mcpServers: (s.mcpServers ?? []).map((srv) => ({ ...srv, configHash: '2'.repeat(64) })),
        }));
        return true;
      },
    });
    expect(toctou.ok).toBe(false);
    if (!toctou.ok) expect(toctou.error.message).toContain(COMMAND_REVIEW_CHANGED);
    expect(connectCount).toBe(0);

    // Legitimate connect after approval -> succeeds
    const conn = await run({ cmd: 'mcp.connect', args: { id: 'mcp_ws_demo' } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(conn.ok).toBe(true);
    expect(connectCount).toBe(1);

    // List -> Disconnect -> Remove (remove asks approval)
    const listed = await run({ cmd: 'mcp.list', args: {} }, { caller: 'agent' });
    expect(listed.ok).toBe(true);
    const stopped = await run({ cmd: 'mcp.disconnect', args: { id: 'mcp_ws_demo' } }, { caller: 'agent' });
    expect(stopped.ok).toBe(true);
    expect(useStore.getState().settings.mcpServers?.[0]?.consented).toBe(false);

    let removeAsked = false;
    const removed = await run({ cmd: 'mcp.remove', args: { id: 'mcp_ws_demo' } }, {
      caller: 'agent',
      approver: async () => {
        removeAsked = true;
        return true;
      },
    });
    expect(removed.ok).toBe(true);
    expect(removeAsked).toBe(true);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);
  });
});
