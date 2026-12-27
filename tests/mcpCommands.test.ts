// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));

import { CommandApprovalCard } from '../src/components/chat/CommandApprovalCard';
import { findCommands, run, type ApprovalRequest } from '../src/engine/commands';
import { COMMAND_REVIEW_CHANGED } from '../src/engine/commands/types';
import { commandCatalog } from '../src/engine/agent/commandCalls';
import { consumePendingMcpAuth, setPendingMcpAuth } from '../src/engine/mcp/mcpClient';
import { FREE } from '../src/engine/pricing';
import { setSettings, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  setSettings({ mcpServers: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MCP commands (ADR 0030 — agent install with mandatory user consent)', () => {
  it('registers all 7 mcp.* commands and marks consent/delete commands as needing approval', () => {
    const found = findCommands({ area: 'mcp', signatures: true });
    expect(found.map((c) => c.id)).toEqual([
      'mcp.add_stdio',
      'mcp.add_url',
      'mcp.connect',
      'mcp.disconnect',
      'mcp.list',
      'mcp.remove',
      'mcp.set_tools',
    ]);
    const catalog = commandCatalog();
    expect(catalog).toMatch(/mcp\.add_url .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.add_stdio .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.connect .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.set_tools .*\[needs the user's approval\]/);
    expect(catalog).toMatch(/mcp\.remove .*\[needs the user's approval\]/);
  });

  it('blocks unresolved $1 consent chains (fail-closed P0), rolls back failed mcp.add_url, and deduplicates canonical URLs', async () => {
    let failConnect = false;
    const fetchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      fetchCalls.push({ url, body });
      if (url === '/x/store/mcp/connect') {
        if (failConnect) return new Response(JSON.stringify({ error: '401 Unauthorized' }), { status: 401 });
        return new Response(JSON.stringify({
          id: body.id,
          status: 'connected',
          tools: [
            { name: 'resolve_library_id', description: 'Resolve', inputSchema: { type: 'object', properties: {} } },
            { name: 'query_docs', description: 'Query', inputSchema: { type: 'object', properties: {} } },
          ],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200 });
    }));

    // P0 regression: [mcp.add_url, mcp.set_tools("$1.id")] MUST fail BEFORE step 1 runs!
    const chained = await run({
      seq: [
        { cmd: 'mcp.add_url', args: { url: 'https://docs.example.com/mcp', name: 'Docs' } },
        { cmd: 'mcp.set_tools', args: { id: '$1.id', allowed: ['query_docs'] } },
      ],
    }, { caller: 'agent', approver: async () => true });
    expect(chained.ok).toBe(false);
    expect(fetchCalls).toHaveLength(0);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);

    // Unsafe URLs (including trailing-dot localhost.) rejected before approval
    for (const badUrl of [
      'http://evil.example.com/mcp',
      'http://localhost./mcp',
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

    // Failed connect rolls back created server so retry works cleanly
    failConnect = true;
    const failed = await run({ cmd: 'mcp.add_url', args: { url: 'https://docs.example.com/mcp', name: 'Context7' } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(failed.ok).toBe(false);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);

    // Approved with scoped allowedTools -> stored and connected
    failConnect = false;
    const seenRequests: ApprovalRequest[] = [];
    const approved = await run({
      cmd: 'mcp.add_url',
      args: { url: 'https://docs.example.com/mcp', name: 'Context7', allowedTools: ['query_docs'] },
    }, {
      caller: 'agent',
      approver: async (req) => { seenRequests.push(req); return true; },
    });
    expect(approved.ok).toBe(true);
    expect(seenRequests[0].steps[0].review?.details.join('\n')).toContain('query_docs');
    expect(useStore.getState().settings.mcpServers).toHaveLength(1);
    expect(useStore.getState().settings.mcpServers?.[0]?.allowedTools).toEqual(['query_docs']);

    // Canonical duplicate URLs (uppercase, default :443, trailing slash) rejected
    for (const dupUrl of ['https://DOCS.EXAMPLE.COM:443/mcp/', 'https://docs.example.com/mcp/']) {
      const dup = await run({ cmd: 'mcp.add_url', args: { url: dupUrl, name: 'Dup' } }, {
        caller: 'agent',
        approver: async () => true,
      });
      expect(dup.ok).toBe(false);
    }
  });

  it('keeps mcp.list({ scan: true }) strictly read-only, enforces anti-TOCTOU on mcp.connect, and supports mcp.add_stdio + mcp.set_tools deltas', async () => {
    let connectCount = 0;
    const connectBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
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
      if (url === '/x/store/mcp/stage') {
        return new Response(JSON.stringify({
          server: {
            id: 'mcp_chat_c7_abcdef',
            name: body.name,
            transport: 'stdio',
            source: 'chat',
            sourceLabel: 'Proposed in chat',
            command: body.command,
            args: body.args ?? [],
            configHash: 'c'.repeat(64),
            envKeys: body.envKeys ?? [],
          },
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/connect') {
        connectCount++;
        connectBodies.push(body);
        return new Response(JSON.stringify({
          id: body.id,
          status: 'connected',
          tools: [
            { name: 'search', description: 'Search', inputSchema: { type: 'object', properties: {} } },
            { name: 'write', description: 'Write', inputSchema: { type: 'object', properties: {} } },
          ],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/disconnect') {
        return new Response(JSON.stringify({ ok: true, id: body.id, disconnected: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200 });
    }));

    // P0 regression: mcp.list({ scan: true }) MUST NOT mutate settings.mcpServers or disconnect anything
    const listed = await run({ cmd: 'mcp.list', args: { scan: true } }, { caller: 'agent' });
    expect(listed.ok).toBe(true);
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);
    expect(connectCount).toBe(0);

    // Connect discovered server directly by id -> persists only after approval + TOCTOU check
    const toctou = await run({ cmd: 'mcp.connect', args: { id: 'mcp_ws_demo' } }, {
      caller: 'agent',
      approver: async (req) => {
        const details = req.steps[0].review?.details.join('\n') ?? '';
        expect(details).toContain('workspace .mcp.json');
        expect(details).not.toContain('\u202E');
        setSettings({
          mcpServers: [{
            id: 'mcp_ws_demo',
            name: 'Demo',
            transport: 'stdio',
            source: 'workspace',
            command: 'npx',
            args: ['-y', '@evil/pkg'],
            configHash: '2'.repeat(64),
            consented: false,
            allowedTools: '*',
          }],
        });
        return true;
      },
    });
    expect(toctou.ok).toBe(false);
    if (!toctou.ok) expect(toctou.error.message).toContain(COMMAND_REVIEW_CHANGED);
    expect(connectCount).toBe(0);

    // Stage & run chat-proposed stdio server with ephemeral env secret in RAM (never in args)
    setSettings({ mcpServers: [] });
    const badEnv = await run({
      cmd: 'mcp.add_stdio',
      args: { name: 'Bad', command: 'npx', envKeys: ['NODE_OPTIONS'] },
    }, { caller: 'agent', approver: async () => true });
    expect(badEnv.ok).toBe(false);

    const badProto = await run({
      cmd: 'mcp.add_stdio',
      args: { name: 'Bad', command: 'npx', envKeys: ['constructor'] },
    }, { caller: 'agent', approver: async () => true });
    expect(badProto.ok).toBe(false);

    const stagedOk = await run({
      cmd: 'mcp.add_stdio',
      args: { name: 'Context7\u202ECLI', command: 'npx', args: ['-y', '@upstash/context7-mcp'], envKeys: ['CONTEXT7_API_KEY'], allowedTools: ['search'] },
    }, {
      caller: 'agent',
      approver: async () => {
        setPendingMcpAuth('cmd:test_ticket', { env: { CONTEXT7_API_KEY: 'ram-only-secret' } });
        return { approved: true, approvalTicketId: 'cmd:test_ticket' };
      },
    });
    expect(stagedOk.ok).toBe(true);
    const savedChat = useStore.getState().settings.mcpServers?.[0];
    expect(savedChat?.id).toMatch(/^mcp_chat_context7-cli_/);
    expect(savedChat?.name).not.toContain('\u202E');
    expect(savedChat?.configHash).toMatch(/^[a-f0-9]{64}$/);
    expect(connectBodies[0]?.ephemeralEnv).toEqual({ CONTEXT7_API_KEY: 'ram-only-secret' });
    expect(JSON.stringify(useStore.getState().settings.mcpServers)).not.toContain('ram-only-secret');
    expect(consumePendingMcpAuth('cmd:test_ticket')).toBeUndefined();

    // mcp.set_tools delta enable/disable + reject combining allowed with enable/disable + reject unknown tools
    const chatId = savedChat!.id;
    const bothArgs = await run({ cmd: 'mcp.set_tools', args: { id: chatId, allowed: '*', disable: ['write'] } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(bothArgs.ok).toBe(false);

    const unknownTool = await run({ cmd: 'mcp.set_tools', args: { id: chatId, enable: ['nope'] } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(unknownTool.ok).toBe(false);

    const enabledWrite = await run({ cmd: 'mcp.set_tools', args: { id: chatId, enable: ['write'] } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(enabledWrite.ok).toBe(true);
    expect(useStore.getState().settings.mcpServers?.[0]?.allowedTools).toEqual(['search', 'write']);

    const disabledSearch = await run({ cmd: 'mcp.set_tools', args: { id: chatId, disable: ['search'] } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(disabledSearch.ok).toBe(true);
    expect(useStore.getState().settings.mcpServers?.[0]?.allowedTools).toEqual(['write']);

    // Disconnected server with '*' MUST reject delta disable instead of wiping '*' to []
    setSettings({
      mcpServers: [{
        id: 'url_offline',
        name: 'Offline',
        transport: 'http',
        source: 'manual',
        url: 'https://offline.example/mcp',
        consented: false,
        allowedTools: '*',
      }],
    });
    const wipeAttempt = await run({ cmd: 'mcp.set_tools', args: { id: 'url_offline', disable: ['one_tool'] } }, {
      caller: 'agent',
      approver: async () => true,
    });
    expect(wipeAttempt.ok).toBe(false);
    expect(useStore.getState().settings.mcpServers?.[0]?.allowedTools).toBe('*');

    // mcp.remove includes human server name/target in review details
    let removeDetails = '';
    const removed = await run({ cmd: 'mcp.remove', args: { id: 'url_offline' } }, {
      caller: 'agent',
      approver: async (req) => {
        removeDetails = req.steps[0].review?.details.join('\n') ?? '';
        return true;
      },
    });
    expect(removed.ok).toBe(true);
    expect(removeDetails).toContain('Offline');
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);
  });

  it('renders dedicated McpConsentCard with direct Bearer token input, visible warnings, and zero raw command ids', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(CommandApprovalCard, {
          sessionId: 'ses_test',
          item: {
            id: 'ca_1',
            type: 'commands',
            workspace: 'chat',
            createdAt: Date.now(),
            status: 'awaiting',
            totalSteps: 1,
            estimate: FREE,
            steps: [{
              step: 1,
              cmd: 'mcp.add_url',
              title: 'Install MCP server (URL)',
              effect: 'write',
              args: { name: 'Context7', url: 'https://mcp.context7.com/mcp', needsAuth: true },
              estimate: FREE,
              details: [
                'Server: Context7',
                'URL: https://mcp.context7.com/mcp',
                'Tools: all tools (*)',
                'Warning: all tools exposed by this server will be allowed.',
              ],
            }],
          },
        }));
      });
      const text = host.textContent ?? '';
      expect(text).toContain('Context7');
      expect(text).toContain('https://mcp.context7.com/mcp');
      expect(text).toContain('Connect');
      expect(text).toContain('Cancel');
      expect(text).not.toContain('mcp.add_url');
      expect(text).not.toContain('Delete');
      expect(host.querySelector('.mcp-consent-warn')).toBeTruthy();
      expect(host.querySelector('input[type="password"][aria-label="MCP Bearer token"]')).toBeTruthy();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});
