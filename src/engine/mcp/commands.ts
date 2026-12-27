import { z } from 'zod';
import { setSettings, useStore } from '../../store/store';
import type { McpServerConfig } from '../accessTypes';
import { defineCommand } from '../commands/types';
import { stable } from '../flow/freshness';
import {
  connectMcpServer,
  disconnectMcpServer,
  discoverLocalMcp,
  getMcpRuntimeSnapshot,
  isMcpToolAllowed,
  isValidClientMcpUrl,
  sanitizeMcpDisplayText,
  syncMcpStatus,
  toMcpServerConfig,
} from './mcpClient';

/*
 * MCP server commands (ADR 0030): lets the Director list, passively detect, add by URL, connect, disconnect, and remove
 * MCP servers through the same boundary as the rest of the app. Adding or connecting ALWAYS requires explicit user
 * consent (`consent: true`) with a frozen review signature so the agent can never silently install or run a server.
 */

const currentServers = (): McpServerConfig[] => useStore.getState().settings.mcpServers ?? [];

function findServer(id: string): McpServerConfig | undefined {
  return currentServers().find((s) => s.id === id);
}

function updateServer(id: string, patch: Partial<McpServerConfig>): void {
  setSettings((s) => ({
    mcpServers: (s.mcpServers ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
  }));
}

function commandSummary(server: McpServerConfig): string {
  return sanitizeMcpDisplayText(
    server.transport === 'stdio'
      ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
      : (server.url ?? ''),
  );
}

const addUrlArgs = z.object({
  url: z.string().min(8).max(512),
  name: z.string().min(1).max(80).optional(),
}).strict();

const serverIdArgs = z.object({ id: z.string().min(1).max(120) }).strict();

export const commands = [
  defineCommand({
    id: 'mcp.list',
    title: 'List MCP servers',
    description: 'Lists configured MCP servers, their connection status, transport, and allowed tools (never returns secrets).',
    args: z.object({}).strict(),
    effect: 'read',
    run: async () => {
      await syncMcpStatus();
      const rt = getMcpRuntimeSnapshot();
      return {
        servers: currentServers().map((s) => {
          const entry = rt[s.id];
          const tools = entry?.tools ?? [];
          return {
            id: s.id,
            name: sanitizeMcpDisplayText(s.name),
            transport: s.transport,
            source: s.source,
            status: entry?.status ?? 'stopped',
            consented: s.consented,
            target: commandSummary(s),
            tools: tools.map((t) => ({ name: t.name, allowed: isMcpToolAllowed(s, t.name) })),
            ...(entry?.error ? { error: sanitizeMcpDisplayText(entry.error) } : {}),
          };
        }),
      };
    },
  }),
  defineCommand({
    id: 'mcp.discover',
    title: 'Detect local MCP configs',
    description: 'Passively scans Claude, Cursor, Antigravity, Codex, and workspace .mcp.json configs without executing or connecting anything. New servers are saved as unconsented until approved via mcp.connect.',
    args: z.object({}).strict(),
    effect: 'read',
    run: async () => {
      const res = await discoverLocalMcp();
      if (!res.ok) throw new Error(res.error || 'Could not scan local MCP configs.');
      const byId = new Map(res.servers.map((item) => [item.id, item]));
      const addedIds: string[] = [];
      const updatedIds: string[] = [];
      const toDisconnect: string[] = [];
      setSettings((s) => {
        const cur = s.mcpServers ?? [];
        const existingIds = new Set(cur.map((item) => item.id));
        const refreshed = cur.map((existing) => {
          const fresh = byId.get(existing.id);
          if (!fresh) return existing;
          const hashChanged = existing.configHash !== fresh.configHash || existing.transport !== fresh.transport;
          if (hashChanged || existing.url !== fresh.url || existing.command !== fresh.command || existing.name !== fresh.name) {
            updatedIds.push(existing.id);
            if (hashChanged) toDisconnect.push(existing.id);
            return toMcpServerConfig(fresh, hashChanged ? false : existing.consented, existing.allowedTools);
          }
          return existing;
        });
        const added = res.servers
          .filter((item) => !existingIds.has(item.id))
          .map((item) => {
            addedIds.push(item.id);
            return toMcpServerConfig(item, false, '*');
          });
        return added.length > 0 || updatedIds.length > 0 ? { mcpServers: [...refreshed, ...added] } : {};
      });
      for (const id of toDisconnect) void disconnectMcpServer(id);
      return {
        found: res.servers.length,
        added: addedIds,
        updated: updatedIds,
        servers: res.servers.map((item) => ({
          id: item.id,
          name: sanitizeMcpDisplayText(item.name),
          transport: item.transport,
          source: item.source,
          target: sanitizeMcpDisplayText(item.url ?? [item.command, ...(item.args ?? [])].filter(Boolean).join(' ')),
        })),
      };
    },
  }),
  defineCommand({
    id: 'mcp.add_url',
    title: 'Install MCP server (URL)',
    description: 'Adds and connects a remote https:// or loopback http:// MCP server after explicit user consent. Never accepts tokens in chat (if auth is needed, tell the user to add it in Settings -> Models & Access -> MCP servers).',
    args: addUrlArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.url) return true;
      const clean = args.url.trim();
      if (!isValidClientMcpUrl(clean)) {
        return 'Use an https:// URL (or http://localhost / 127.0.0.1) without credentials, query parameters, or fragments.';
      }
      const existing = currentServers().find((s) => s.transport === 'http' && s.url === clean);
      if (existing) return `MCP server "${sanitizeMcpDisplayText(existing.name)}" is already configured for this URL (use mcp.connect with id "${existing.id}").`;
      return true;
    },
    review: (_ctx, args) => {
      const cleanUrl = args.url.trim();
      let host = 'MCP Server';
      try { host = new URL(cleanUrl).hostname; } catch { /* ignore */ }
      const label = sanitizeMcpDisplayText((args.name?.trim() || host).slice(0, 80));
      return {
        signature: stable({ op: 'mcp.add_url', url: cleanUrl, name: label }),
        details: [
          `Server: ${label}`,
          `URL: ${sanitizeMcpDisplayText(cleanUrl)}`,
          'Tools from this server will be available to the agent after you approve.',
        ],
      };
    },
    run: async (_ctx, args) => {
      const cleanUrl = args.url.trim();
      if (!isValidClientMcpUrl(cleanUrl)) {
        throw new Error('Use an https:// URL (or http://localhost / 127.0.0.1) without credentials, query parameters, or fragments.');
      }
      let fallbackName = 'MCP Server';
      try { fallbackName = new URL(cleanUrl).hostname; } catch { /* ignore */ }
      const created: McpServerConfig = {
        id: `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: sanitizeMcpDisplayText((args.name?.trim() || fallbackName).slice(0, 80)),
        transport: 'http',
        source: 'manual',
        url: cleanUrl,
        consented: true,
        allowedTools: '*',
      };
      setSettings((s) => ({ mcpServers: [...(s.mcpServers ?? []), created] }));
      const res = await connectMcpServer(created);
      if (!res.ok) {
        updateServer(created.id, { consented: false });
        throw new Error(res.error || `Could not connect ${created.name}.`);
      }
      return {
        id: created.id,
        name: created.name,
        url: cleanUrl,
        status: 'connected',
        tools: res.tools.map((t) => t.name),
      };
    },
  }),
  defineCommand({
    id: 'mcp.connect',
    title: 'Connect MCP server',
    description: 'Connects a saved or detected MCP server by id after explicit user consent (shows exact URL or stdio command before running).',
    args: serverIdArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.id) return currentServers().length > 0 ? true : 'No MCP servers configured yet.';
      return findServer(args.id) ? true : `Unknown MCP server id "${args.id}". Call mcp.list or mcp.discover first.`;
    },
    review: (_ctx, args) => {
      const server = findServer(args.id);
      if (!server) return { signature: stable({ op: 'mcp.connect', missing: args.id }), details: [`Unknown server: ${args.id}`] };
      const safeName = sanitizeMcpDisplayText(server.name);
      const target = commandSummary(server);
      const details = [
        `Server: ${safeName} (${server.transport})`,
        `${server.transport === 'stdio' ? 'Command' : 'URL'}: ${target}`,
      ];
      if (server.source === 'workspace') {
        details.push('Warning: workspace .mcp.json — only approve if you trust this project folder.');
      }
      if (server.envKeys?.length) {
        details.push(`Env keys: ${server.envKeys.map(sanitizeMcpDisplayText).join(', ')}`);
      }
      return {
        signature: stable({
          op: 'mcp.connect',
          id: server.id,
          transport: server.transport,
          url: server.url ?? '',
          configHash: server.configHash ?? '',
        }),
        details,
      };
    },
    run: async (_ctx, args) => {
      const server = findServer(args.id);
      if (!server) throw new Error(`Unknown MCP server id "${args.id}".`);
      updateServer(server.id, { consented: true });
      const res = await connectMcpServer({ ...server, consented: true });
      if (!res.ok) {
        updateServer(server.id, { consented: false });
        throw new Error(res.error || `Could not connect ${server.name}.`);
      }
      return {
        id: server.id,
        name: sanitizeMcpDisplayText(server.name),
        status: 'connected',
        tools: res.tools.map((t) => t.name),
      };
    },
  }),
  defineCommand({
    id: 'mcp.disconnect',
    title: 'Stop MCP server',
    description: 'Disconnects a running MCP server by id and revokes its active consent.',
    args: serverIdArgs,
    effect: 'write',
    available: (_ctx, args) => {
      if (!args?.id) return currentServers().length > 0 ? true : 'No MCP servers configured.';
      return findServer(args.id) ? true : `Unknown MCP server id "${args.id}".`;
    },
    run: async (_ctx, args) => {
      const server = findServer(args.id);
      if (!server) throw new Error(`Unknown MCP server id "${args.id}".`);
      await disconnectMcpServer(server.id);
      updateServer(server.id, { consented: false });
      return { id: server.id, name: sanitizeMcpDisplayText(server.name), status: 'stopped' };
    },
  }),
  defineCommand({
    id: 'mcp.remove',
    title: 'Remove MCP server',
    description: 'Disconnects and removes a configured MCP server by id (asks user approval).',
    args: serverIdArgs,
    effect: 'delete',
    available: (_ctx, args) => {
      if (!args?.id) return currentServers().length > 0 ? true : 'No MCP servers configured.';
      return findServer(args.id) ? true : `Unknown MCP server id "${args.id}".`;
    },
    run: async (_ctx, args) => {
      const server = findServer(args.id);
      if (!server) throw new Error(`Unknown MCP server id "${args.id}".`);
      await disconnectMcpServer(server.id);
      setSettings((s) => ({
        mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== server.id),
      }));
      return { id: server.id, name: sanitizeMcpDisplayText(server.name), removed: true };
    },
  }),
];
