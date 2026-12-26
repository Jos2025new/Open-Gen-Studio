// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
}));

import { McpServersSection } from '../src/components/shell/settings/McpServersSection';
import {
  connectMcpServer,
  executeMcpToolCall,
  getActiveMcpToolSpecs,
  resetMcpRuntime,
} from '../src/engine/mcp/mcpClient';
import { setSettings, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  it('discovers local stdio servers without executing, requires inline confirmation, supports per-tool consent, and stops cleanly', async () => {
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

    const detectBtn = [...host.querySelectorAll('button')].find((b) => /detect local/i.test(b.textContent ?? ''));
    expect(detectBtn).toBeTruthy();

    await act(async () => { detectBtn!.click(); });

    expect(host.textContent).toContain('context7');
    expect(calls.some((c) => c.url === '/x/store/mcp/connect')).toBe(false);

    // Click Allow & Connect -> opens contextual inline confirmation without connecting yet
    const allowBtn = [...host.querySelectorAll('button')].find((b) => /allow & connect/i.test(b.textContent ?? ''));
    expect(allowBtn).toBeTruthy();
    await act(async () => { allowBtn!.click(); });

    expect(host.textContent).toContain('npx -y @upstash/context7-mcp');
    expect(calls.some((c) => c.url === '/x/store/mcp/connect')).toBe(false);

    // Confirm & Run -> connects with consent: true
    const confirmBtn = [...host.querySelectorAll('button')].find((b) => /confirm & run/i.test(b.textContent ?? ''));
    expect(confirmBtn).toBeTruthy();
    await act(async () => { confirmBtn!.click(); });

    const connectCall = calls.find((c) => c.url === '/x/store/mcp/connect');
    expect(connectCall?.body.consent).toBe(true);
    expect(host.textContent).toContain('Connected');
    expect(host.textContent).toContain('Tools (2/2)');

    // Open Tools capability panel and uncheck the second tool
    const toolsBtn = [...host.querySelectorAll('button')].find((b) => /tools \(2\/2\)/i.test(b.textContent ?? ''));
    await act(async () => { toolsBtn!.click(); });
    const checkboxes = [...host.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[];
    expect(checkboxes).toHaveLength(2);
    await act(async () => { checkboxes[1].click(); });

    const specs = getActiveMcpToolSpecs(useStore.getState().settings.mcpServers);
    expect(specs).toHaveLength(1);
    expect(specs[0].function.name).toContain('resolve_library');

    // Stop / Disconnect revokes consent and clears active tools
    const stopBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Stop');
    expect(stopBtn).toBeTruthy();
    await act(async () => { stopBtn!.click(); });

    expect(calls.some((c) => c.url === '/x/store/mcp/disconnect')).toBe(true);
    expect(useStore.getState().settings.mcpServers?.[0]?.consented).toBe(false);
    expect(getActiveMcpToolSpecs(useStore.getState().settings.mcpServers)).toHaveLength(0);
  });

  it('executeMcpToolCall blocks calls when tool permission is revoked without hitting /x/store/mcp/call', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/x/store/mcp/connect') {
        return new Response(JSON.stringify({
          id: 'url_docs',
          status: 'connected',
          tools: [{ name: 'read_doc', description: 'Read doc', inputSchema: { type: 'object', properties: {} } }],
        }), { status: 200 });
      }
      if (url === '/x/store/mcp/call') {
        return new Response(JSON.stringify({ ok: true, isError: false, text: 'doc body' }), { status: 200 });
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
    await connectMcpServer(server);
    const specs = getActiveMcpToolSpecs([server]);
    expect(specs).toHaveLength(1);
    const fullName = specs[0].function.name;

    // Allowed call succeeds
    const ok = await executeMcpToolCall(fullName, { id: '1' }, [server]);
    expect(ok.text).toBe('doc body');

    // Revoked tool is blocked locally before fetch
    const callsBefore = fetchMock.mock.calls.length;
    const revoked = await executeMcpToolCall(fullName, { id: '1' }, [{ ...server, allowedTools: [] }]);
    expect(revoked.text).toMatch(/permission revoked/i);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });
});
