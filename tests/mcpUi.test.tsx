// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));

import { McpServersSection } from '../src/components/shell/settings/McpServersSection';
import { McpMark, McpServerIcon } from '../src/components/ui/AccessBrandIcon';
import { resolveTurnTools } from '../src/engine/agent/llmTurn';
import { runTurnToolLoop } from '../src/engine/agent/turnToolLoop';
import { decideMcpToolApproval } from '../src/engine/mcp/toolGate';
import {
  connectMcpServer,
  executeMcpToolCall,
  getActiveMcpTools,
  resetMcpRuntime,
  syncMcpStatus,
} from '../src/engine/mcp/mcpClient';
import { setSettings, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

let host: HTMLDivElement;
let root: Root;

function renderEl(el: ReturnType<typeof createElement>) {
  act(() => { root.render(el); });
}

beforeEach(() => {
  resetMcpRuntime();
  setSettings({ mcpServers: [] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  resetMcpRuntime();
  vi.unstubAllGlobals();
});

describe('McpServersSection & mcpClient consent flow', () => {
  it('discovers local stdio servers with configHash, requires inline confirmation, supports per-tool consent, and stops cleanly', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url, body });
      if (url === '/x/store/mcp/status') {
        return new Response(JSON.stringify({ servers: [] }), { status: 200 });
      }
      if (url === '/x/store/mcp/discover') {
        return new Response(JSON.stringify({
          servers: [{
            id: 'mcp_codex_context7',
            name: 'context7',
            transport: 'stdio',
            source: 'codex',
            sourceLabel: '~/.codex/config.toml',
            command: 'npx',
            args: ['-y', '@upstash/context7-mcp'],
            configHash: 'a'.repeat(64),
          }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/connect') {
        return new Response(JSON.stringify({
          id: 'mcp_codex_context7',
          status: 'connected',
          tools: [
            { name: 'resolve_library', description: 'Resolve library', inputSchema: { type: 'object', properties: {} } },
            { name: 'query_docs', description: 'Query docs', inputSchema: { type: 'object', properties: {} } },
          ],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/disconnect') {
        return new Response(JSON.stringify({ ok: true, id: 'mcp_codex_context7', disconnected: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    await act(async () => { renderEl(createElement(McpServersSection)); });

    const detectBtn = [...host.querySelectorAll('button')].find((b) => /^detect$/i.test(b.textContent?.trim() ?? ''));
    expect(detectBtn).toBeTruthy();

    await act(async () => { detectBtn!.click(); });

    expect(host.textContent).toContain('context7');
    expect(calls.some((c) => c.url === '/x/store/mcp/connect')).toBe(false);

    // Click the clean list row to open drill-down detail view
    const rowBtn = host.querySelector('button[data-mcp-server="mcp_codex_context7"]') as HTMLButtonElement;
    expect(rowBtn).toBeTruthy();
    await act(async () => { rowBtn.click(); });

    expect(host.textContent).toContain('npx -y @upstash/context7-mcp');
    expect(calls.some((c) => c.url === '/x/store/mcp/connect')).toBe(false);

    const confirmBtn = [...host.querySelectorAll('button')].find((b) => /allow & run/i.test(b.textContent ?? ''));
    expect(confirmBtn).toBeTruthy();
    await act(async () => { confirmBtn!.click(); });

    const connectCall = calls.find((c) => c.url === '/x/store/mcp/connect');
    expect(connectCall?.body.consent).toBe(true);
    expect(connectCall?.body.expectedConfigHash).toBe('a'.repeat(64));
    expect(host.querySelector('[data-status="connected"]')).toBeTruthy();
    expect(host.textContent).toContain('2/2 tools');

    // Tools are directly visible as switches in detail view
    const switches = [...host.querySelectorAll('[role="switch"]')] as HTMLButtonElement[];
    expect(switches).toHaveLength(2);
    await act(async () => { switches[1].click(); });

    const { specs } = getActiveMcpTools(useStore.getState().settings.mcpServers);
    expect(specs).toHaveLength(1);
    expect(specs[0].function.name).toContain('resolve_library');

    // Back returns to clean list showing 1/2 tools summary
    const backBtn = host.querySelector('button[aria-label="Back to MCP servers"]') as HTMLButtonElement;
    expect(backBtn).toBeTruthy();
    await act(async () => { backBtn.click(); });
    expect(host.querySelector('button[data-mcp-server="mcp_codex_context7"]')?.textContent).toContain('1/2 tools');

    // Re-enter detail view to Stop and perform safe two-step removal
    await act(async () => { (host.querySelector('button[data-mcp-server="mcp_codex_context7"]') as HTMLButtonElement).click(); });

    const stopBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Stop');
    expect(stopBtn).toBeTruthy();
    await act(async () => { stopBtn!.click(); });

    expect(calls.some((c) => c.url === '/x/store/mcp/disconnect')).toBe(true);
    expect(useStore.getState().settings.mcpServers?.[0]?.consented).toBe(false);
    expect(getActiveMcpTools(useStore.getState().settings.mcpServers).specs).toHaveLength(0);

    // Safe two-step removal isolated at bottom of detail view: Remove… -> Cancel (keeps) -> Remove (deletes)
    const removeTrigger = [...host.querySelectorAll('button')].find((b) => /remove…/i.test(b.textContent ?? ''))!;
    expect(removeTrigger).toBeTruthy();
    await act(async () => { removeTrigger.click(); });
    expect(useStore.getState().settings.mcpServers).toHaveLength(1);
    const cancelRemove = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
    await act(async () => { cancelRemove.click(); });
    expect(useStore.getState().settings.mcpServers).toHaveLength(1);

    const removeTrigger2 = [...host.querySelectorAll('button')].find((b) => /remove…/i.test(b.textContent ?? ''))!;
    await act(async () => { removeTrigger2.click(); });
    const confirmRemove = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Remove')!;
    await act(async () => { confirmRemove.click(); });
    expect(useStore.getState().settings.mcpServers).toHaveLength(0);
  });

  it('rejects manual MCP URLs containing query parameters inline without persisting them', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ servers: [] }), { status: 200 })));
    await act(async () => { renderEl(createElement(McpServersSection)); });

    const addBtn = [...host.querySelectorAll('button')].find((b) => /^add$/i.test(b.textContent?.trim() ?? ''));
    await act(async () => { addBtn!.click(); });

    const urlInput = host.querySelector('input[type="url"]') as HTMLInputElement;
    const form = host.querySelector('form') as HTMLFormElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(urlInput, 'https://docs.example.com/mcp?api_key=SECRET_QUERY');
      urlInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(host.textContent).toMatch(/query parameters/i);
    expect(useStore.getState().settings.mcpServers ?? []).toHaveLength(0);
  });

  it('dispatches MCP tool calls through runTurnToolLoop and blocks calls when permission is revoked', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/x/store/mcp/connect') {
        return new Response(JSON.stringify({
          id: 'url_docs',
          status: 'connected',
          tools: [{ name: 'read_doc', description: 'Read doc', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/call') {
        return new Response(JSON.stringify({ ok: true, isError: false, text: 'doc body from mcp' }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const server = {
      id: 'url_docs',
      name: 'Docs',
      transport: 'http' as const,
      source: 'manual' as const,
      url: 'https://docs.example.com/mcp',
      consented: true,
      allowedTools: ['read_doc'],
    };
    setSettings({ mcpServers: [server] });
    await connectMcpServer(server);
    const { specs, lookup } = getActiveMcpTools([server]);
    expect(specs).toHaveLength(1);
    const fullName = specs[0].function.name;

    // Full Director tool-loop dispatch -> per-call approval gate -> /x/store/mcp/call -> flushed tool result
    const flushed: Array<{ role: string; tool_call_id?: string; content: string }> = [];
    const logged: Array<{ label: string; detail?: string }> = [];
    const sid = useStore.getState().activeSessionId;
    const loopPromise = runTurnToolLoop({
      sessionId: sid,
      owner: 'agent-1',
      workspace: 'chat',
      onWorkspace: () => undefined,
      result: {
        text: '',
        finishReason: 'tool_calls',
        toolCalls: [{ id: 'tc_1', name: fullName, arguments: '{"id":"1"}' }],
        timing: { ttfbMs: 1, totalMs: 1 },
      },
      textItemId: null,
      hasTextBubble: () => false,
      mcpLookup: lookup,
      until: (p) => p,
      signal: new AbortController().signal,
      log: { action: (a: { label: string; detail?: string }) => logged.push(a) } as never,
      clockElapsed: () => 0,
      turnMeta: () => ({}),
      guard: { setOutcome: () => undefined } as never,
      usage: { takePendingMeta: () => ({}), pendingMeta: () => ({}) } as never,
      planState: { planFailures: 0, brokenPlan: undefined, settled: false },
      deps: {
        get: () => useStore.getState(),
        flushToolResults: (_sid: string, msgs: Array<{ role: string; tool_call_id?: string; content: string }>) => flushed.push(...msgs),
        pushHistory: () => undefined,
        runCanvasCall: async () => ({ handled: false, workspace: 'chat' }),
        getLastBlock: () => undefined,
        setLastBlock: () => undefined,
      } as never,
    });
    await vi.waitFor(() => {
      const card = useStore.getState().sessions[sid].feed.find((f) => f.type === 'commands' && f.status === 'awaiting');
      expect(card).toBeTruthy();
      decideMcpToolApproval(sid, card!.id, 'once');
    });
    const loopRes = await loopPromise;
    expect(loopRes.stop).toBe(false);
    expect(flushed).toEqual([{ role: 'tool', tool_call_id: 'tc_1', content: '[External MCP output from Docs/read_doc]\ndoc body from mcp' }]);
    expect(logged).toEqual([{ icon: 'search', label: 'MCP: Docs', detail: 'read_doc' }]);

    // Revoked tool is blocked locally before fetch
    const callsBefore = fetchMock.mock.calls.length;
    const revoked = await executeMcpToolCall(fullName, { id: '1' }, [{ ...server, allowedTools: [] }], lookup);
    expect(revoked.text).toMatch(/permission revoked/i);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);

    // Model declaring tools: false receives NO tools (neither native nor MCP)
    const noTools = resolveTurnTools('guided', { nodes: true, designer: true }, false, [server]);
    expect(noTools.tools).toEqual([]);
    const withTools = resolveTurnTools('guided', { nodes: true, designer: true }, true, [server]);
    expect(withTools.tools.some((t) => t.function.name === fullName)).toBe(true);
  });

  it('keeps per-turn MCP lookups isolated across concurrent turns and clears dead servers on /mcp/status 500', async () => {
    const calledServers: string[] = [];
    let statusFail = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/x/store/mcp/connect') {
        return new Response(JSON.stringify({
          id: body.id,
          status: 'connected',
          tools: [{ name: 'search', description: 'Search', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/call') {
        calledServers.push(String(body.serverId));
        return new Response(JSON.stringify({ ok: true, isError: false, text: `ran-on:${body.serverId}` }), { status: 200 });
      }
      if (url === '/x/store/mcp/status') {
        if (statusFail) return new Response(JSON.stringify({ error: 'boom' }), { status: 500 });
        return new Response(JSON.stringify({ servers: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    const srvA = { id: 'mcp_workspace_alpha_server_one_long', name: 'Alpha One', transport: 'http' as const, source: 'workspace' as const, url: 'https://a.example.com/mcp', consented: true, allowedTools: '*' as const };
    const srvB = { id: 'mcp_workspace_alpha_server_two_long', name: 'Alpha Two', transport: 'http' as const, source: 'workspace' as const, url: 'https://b.example.com/mcp', consented: true, allowedTools: '*' as const };
    await connectMcpServer(srvA);
    await connectMcpServer(srvB);

    // Turn 1 snapshots lookup with [srvA, srvB]
    const turn1 = getActiveMcpTools([srvA, srvB]);
    const toolAName = turn1.specs[0].function.name;
    // Turn 2 runs concurrently with reversed order and empty list
    const turn2 = getActiveMcpTools([srvB, srvA]);
    getActiveMcpTools([]);
    expect(turn1.specs[0].function.name).not.toBe(turn2.specs[0].function.name);

    // Turn 1 executes on srvA, NEVER confused with srvB
    const res = await executeMcpToolCall(toolAName, {}, [srvB, srvA], turn1.lookup);
    expect(res.serverName).toBe('Alpha One');
    expect(calledServers).toEqual(['mcp_workspace_alpha_server_one_long']);

    // /mcp/status 500 clears stale connected state instead of leaving zombie tools active
    statusFail = true;
    await syncMcpStatus();
    expect(getActiveMcpTools([srvA, srvB]).specs).toHaveLength(0);
  });

  it('renders McpMark and McpServerIcon locally without spoofing or external fetches, even on adversarial names', () => {
    const cases: Array<[string, string | undefined, string | null]> = [
      ['Context7', 'http://127.0.0.1:18787/mcp', 'C7'],
      ['Evil Server', 'https://attacker.example/github', 'ES'],
      ['  -  ', '', 'M'],
      ['', '', 'M'],
      ['   ', '', 'M'],
      ['🚀🔥', '', 'M'],
      [`\u202E${'A'.repeat(5000)}`, '', 'AA'],
    ];
    for (const [name, target, expectedMono] of cases) {
      act(() => { renderEl(createElement('div', null, createElement(McpMark), createElement(McpServerIcon, { name, target }))); });
      expect(host.querySelectorAll('img')).toHaveLength(0);
      expect(host.innerHTML).not.toContain('http://');
      expect(host.innerHTML).not.toContain('https://');
      if (expectedMono) expect(host.querySelector('.acc-mcp-mono')?.textContent).toBe(expectedMono);
    }
  });

  it('sanitizes bidi control chars in workspace stdio consent, copies URL in detail view, and rolls back failed Bearer URL add', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    let failConnect = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/x/store/mcp/connect') {
        if (failConnect) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
        return new Response(JSON.stringify({
          id: 'url_ok',
          status: 'connected',
          tools: [{ name: 'ping', description: 'Ping', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ servers: [] }), { status: 200 });
    }));

    setSettings({
      mcpServers: [
        {
          id: 'ws_1',
          name: 'Bad\u202EName',
          transport: 'stdio',
          source: 'workspace',
          sourceLabel: 'Workspace\u202E.mcp.json',
          command: 'node',
          args: ['tool.js'],
          envKeys: ['SECRET\u202EKEY'],
          consented: false,
          allowedTools: '*',
        },
        {
          id: 'http_1',
          name: 'Docs HTTP',
          transport: 'http',
          source: 'manual',
          url: 'https://docs.example.com/mcp',
          consented: false,
          allowedTools: '*',
        },
      ],
    });

    await act(async () => { renderEl(createElement(McpServersSection)); });
    // Open workspace stdio server detail -> danger warning + sanitized name/envKeys (no U+202E)
    await act(async () => { (host.querySelector('button[data-mcp-server="ws_1"]') as HTMLButtonElement).click(); });
    expect(host.textContent).not.toContain('\u202E');
    expect(host.textContent).toContain('Workspace .mcp.json');
    const allowBtn = [...host.querySelectorAll('button')].find((b) => /allow & run/i.test(b.textContent ?? ''))!;
    expect(allowBtn.className).toContain('btn-danger');

    // Back -> open HTTP server -> Copy URL
    await act(async () => { (host.querySelector('button[aria-label="Back to MCP servers"]') as HTMLButtonElement).click(); });
    await act(async () => { (host.querySelector('button[data-mcp-server="http_1"]') as HTMLButtonElement).click(); });
    const copyBtn = host.querySelector('button[aria-label="Copy URL"]') as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();
    await act(async () => { copyBtn.click(); });
    expect(writeText).toHaveBeenCalledWith('https://docs.example.com/mcp');

    // Back -> Add URL with Bearer token that fails -> rolled back from store
    await act(async () => { (host.querySelector('button[aria-label="Back to MCP servers"]') as HTMLButtonElement).click(); });
    failConnect = true;
    const addBtn = [...host.querySelectorAll('button')].find((b) => /^add$/i.test(b.textContent?.trim() ?? ''))!;
    await act(async () => { addBtn.click(); });
    const urlInput = host.querySelector('input[type="url"]') as HTMLInputElement;
    const tokenInput = host.querySelector('input[type="password"]') as HTMLInputElement;
    const form = host.querySelector('form') as HTMLFormElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(urlInput, 'https://secure.example.com/mcp');
      urlInput.dispatchEvent(new Event('input', { bubbles: true }));
      setter?.call(tokenInput, 'tok_ephemeral_123');
      tokenInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(useStore.getState().settings.mcpServers?.some((s) => s.url === 'https://secure.example.com/mcp')).toBe(false);
    expect(JSON.stringify(useStore.getState().settings.mcpServers)).not.toContain('tok_ephemeral_123');
  });
});
