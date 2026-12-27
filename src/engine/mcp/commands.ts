import { z } from 'zod';
import { setSettings, useStore } from '../../store/store';
import type { McpServerConfig } from '../accessTypes';
import { defineCommand } from '../commands/types';
import { stable } from '../flow/freshness';
import {
  canonicalMcpUrl,
  computeChatStdioHash,
  connectMcpServer,
  consumePendingMcpAuth,
  disconnectMcpServer,
  discoverLocalMcp,
  getLastDiscoveredMcp,
  getMcpRuntimeSnapshot,
  isMcpToolAllowed,
  isValidClientMcpUrl,
  mcpTargetSummary,
  sanitizeMcpDisplayText,
  syncMcpStatus,
  toMcpServerConfig,
} from './mcpClient';

/*
 * MCP server commands (ADR 0030): lets the Director inspect, install (URL or staged stdio), connect, scope tools,
 * disconnect, and remove MCP servers through the same boundary as the rest of the app.
 * - `mcp.list` is strictly read-only (never mutates settings or disconnects active servers).
 * - Installing, connecting, or changing tool permissions ALWAYS requires explicit user consent (`consent: true`)
 *   with a frozen review signature. Ephemeral Bearer tokens / env secrets flow directly from McpConsentCard in RAM
 *   via `ctx.approvalTicketId` and never touch the LLM, chat log, or persisted store.
 */

const BLOCKED_ENV_EXACT = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'IFS', 'ENV', 'BASH_ENV', 'SHELLOPTS', 'PS4', 'CDPATH',
  'TMPDIR', 'TMP', 'TEMP', 'HOSTALIASES', 'LOCALDOMAIN',
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'UV_USE_IO_URING',
  'RUBYOPT', 'RUBYLIB', 'PERL5OPT', 'PERL5LIB',
  'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'MAVEN_OPTS', 'GCONV_PATH', 'GLIBC_TUNABLES',
  'GIT_SSH_COMMAND', 'GIT_EXEC_PATH', 'GIT_EXTERNAL_DIFF', 'GIT_PAGER', 'SSH_ASKPASS',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'CARGO_BUILD_RUSTC_WRAPPER',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT',
]);

const PROTOTYPE_ENV_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty']);

function isBlockedEnvKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (PROTOTYPE_ENV_KEYS.has(lower)) return true;
  const upper = key.toUpperCase();
  return BLOCKED_ENV_EXACT.has(upper)
    || upper.startsWith('LD_')
    || upper.startsWith('DYLD_')
    || upper.startsWith('BASH_FUNC_')
    || upper.startsWith('NPM_CONFIG_')
    || upper.startsWith('OPENSSL_')
    || upper.startsWith('GIT_CONFIG_')
    || upper.startsWith('PYTHON');
}

function dedupeEnvKeys(raw: string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of raw ?? []) {
    const upper = k.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      out.push(k);
    }
  }
  return out;
}

function isRelativeOrBadCmd(cmd: string): boolean {
  return /[\r\n\0]/.test(cmd) || /^\.(?:[/\\]|$)/.test(cmd) || /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(cmd);
}

const SECRET_FLAG_RE = /^--?(?:api[-_]?key|token|auth|secret|password|passwd|key|bearer)$/i;
const SECRET_PREFIX_RE = /^(?:sk-[a-z0-9_-]{8,}|ghp_[a-z0-9]{10,}|github_pat_[a-z0-9_]{10,}|xox[baprs]-[a-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|Bearer\s+\S+|Basic\s+\S+)/i;

function hasSecretLikeArg(rawArgs: string[] | undefined): boolean {
  const list = rawArgs ?? [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (SECRET_PREFIX_RE.test(a)) return true;
    const eq = a.indexOf('=');
    if (eq > 0 && SECRET_FLAG_RE.test(a.slice(0, eq)) && a.slice(eq + 1).trim()) return true;
    if (SECRET_FLAG_RE.test(a) && i + 1 < list.length && list[i + 1].trim() && !list[i + 1].startsWith('-')) return true;
    if (/^[a-z][a-z0-9+.-]*:\/\/[^/\s]*:[^/\s]+@/i.test(a) || /[?&](?:api[_-]?key|token|key|secret|auth|password)=/i.test(a)) return true;
  }
  return false;
}

const currentServers = (): McpServerConfig[] => useStore.getState().settings.mcpServers ?? [];

function findServerOrDiscovered(id: string): { server: McpServerConfig; fromDiscovered: boolean } | undefined {
  const saved = currentServers().find((s) => s.id === id);
  if (saved) return { server: saved, fromDiscovered: false };
  const disc = getLastDiscoveredMcp(id);
  if (disc) return { server: toMcpServerConfig(disc, false, '*'), fromDiscovered: true };
  return undefined;
}

function updateServer(id: string, patch: Partial<McpServerConfig>): void {
  setSettings((s) => ({
    mcpServers: (s.mcpServers ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
  }));
}

function resolveUrlName(cleanUrl: string, rawName?: string): string {
  let host = 'MCP Server';
  try { host = new URL(cleanUrl).hostname; } catch { /* ignore */ }
  return sanitizeMcpDisplayText((rawName?.trim() || host).slice(0, 80));
}

function normalizeAllowedList(allowed: '*' | string[]): '*' | string[] {
  if (allowed === '*') return '*';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of allowed) {
    const name = raw.trim();
    if (name && !seen.has(name)) { seen.add(name); out.push(name); }
  }
  return out;
}

function formatAllowed(allowed: '*' | string[]): string {
  if (allowed === '*') return 'all tools (*)';
  return allowed.length ? allowed.map(sanitizeMcpDisplayText).join(', ') : 'none (0 tools)';
}

function activeModelMcpNote(): string | undefined {
  const { settings, catalog } = useStore.getState();
  if (settings.agent.provider !== 'local_gateway') return undefined;
  const active = catalog.llm.local_gateway?.find((m) => m.id === settings.agent.model);
  if (active?.tools === true) return undefined;
  return 'Active local gateway model does not declare tool support; switch to a tool-capable model to call these MCP tools.';
}

function computeNextAllowed(
  server: McpServerConfig,
  args: { allowed?: '*' | string[]; enable?: string[]; disable?: string[] },
): '*' | string[] {
  if (args.allowed !== undefined) return normalizeAllowedList(args.allowed);
  const known = getMcpRuntimeSnapshot()[server.id]?.tools.map((t) => t.name) ?? [];
  const base = server.allowedTools === '*'
    ? new Set(known)
    : new Set(server.allowedTools);
  for (const name of args.enable ?? []) {
    const clean = name.trim();
    if (clean) base.add(clean);
  }
  for (const name of args.disable ?? []) {
    base.delete(name.trim());
  }
  return [...base];
}

const nonEmptyTrimmed = z.string().trim().min(1).max(120);
const allowedToolsSchema = z.union([z.literal('*'), z.array(nonEmptyTrimmed).max(200)]);

const listArgs = z.object({ scan: z.boolean().optional() }).strict();

const addUrlArgs = z.object({
  url: z.string().min(8).max(512),
  name: z.string().trim().min(1).max(80).optional(),
  allowedTools: allowedToolsSchema.optional(),
  needsAuth: z.boolean().optional(),
}).strict();

const addStdioArgs = z.object({
  name: z.string().trim().min(1).max(80),
  command: z.string().trim().min(1).max(200),
  args: z.array(z.string().max(512)).max(32).optional(),
  envKeys: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)).max(16).optional(),
  allowedTools: allowedToolsSchema.optional(),
}).strict();

const connectArgs = z.object({
  id: nonEmptyTrimmed,
  allowedTools: allowedToolsSchema.optional(),
}).strict();

const setToolsArgs = z.object({
  id: nonEmptyTrimmed,
  allowed: allowedToolsSchema.optional(),
  enable: z.array(nonEmptyTrimmed).max(200).optional(),
  disable: z.array(nonEmptyTrimmed).max(200).optional(),
}).strict();

const serverIdArgs = z.object({ id: nonEmptyTrimmed }).strict();

export const commands = [
  defineCommand({
    id: 'mcp.list',
    title: 'List MCP servers',
    description: 'Read-only. Lists configured MCP servers and their tools; pass { scan: true } to also passively detect Claude, Cursor, Antigravity, Codex, and workspace .mcp.json configs without mutating settings.',
    args: listArgs,
    effect: 'read',
    run: async (_ctx, args) => {
      await syncMcpStatus();
      const rt = getMcpRuntimeSnapshot();
      const configured = currentServers().map((s) => {
        const entry = rt[s.id];
        const tools = entry?.tools ?? [];
        return {
          id: s.id,
          name: sanitizeMcpDisplayText(s.name),
          transport: s.transport,
          source: s.source,
          status: entry?.status ?? 'stopped',
          consented: s.consented,
          hasAuth: Boolean(s.hasAuth),
          target: mcpTargetSummary(s),
          tools: tools.map((t) => ({ name: t.name, allowed: isMcpToolAllowed(s, t.name) })),
          ...(entry?.error ? { error: sanitizeMcpDisplayText(entry.error) } : {}),
        };
      });
      if (!args.scan) return { configured };
      const scanRes = await discoverLocalMcp();
      if (!scanRes.ok) throw new Error(scanRes.error || 'Could not scan local MCP configs.');
      const existingIds = new Set(currentServers().map((s) => s.id));
      const detected = scanRes.servers.map((item) => ({
        id: item.id,
        name: sanitizeMcpDisplayText(item.name),
        transport: item.transport,
        source: item.source,
        alreadyConfigured: existingIds.has(item.id),
        target: mcpTargetSummary(item),
      }));
      return { configured, detected };
    },
  }),
  defineCommand({
    id: 'mcp.add_url',
    title: 'Install MCP server (URL)',
    description: 'Adds and connects a remote https:// or loopback http:// MCP server after explicit user consent. Set needsAuth: true if the service requires a Bearer token (the consent card lets the user enter it privately without sending it to chat).',
    args: addUrlArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.url) return true;
      const clean = args.url.trim();
      if (!isValidClientMcpUrl(clean)) {
        return 'Use an https:// URL (or http://localhost / 127.0.0.1) without credentials, query parameters, or fragments.';
      }
      const canon = canonicalMcpUrl(clean);
      const existing = currentServers().find((s) => s.transport === 'http' && s.url && canonicalMcpUrl(s.url) === canon);
      if (existing) return `MCP server "${sanitizeMcpDisplayText(existing.name)}" is already configured for this URL (use mcp.connect with id "${existing.id}").`;
      return true;
    },
    review: (_ctx, args) => {
      const cleanUrl = args.url.trim();
      const label = resolveUrlName(cleanUrl, args.name);
      const allowed = normalizeAllowedList(args.allowedTools ?? '*');
      const details = [
        `Server: ${label}`,
        `URL: ${sanitizeMcpDisplayText(cleanUrl)}`,
        `Tools: ${formatAllowed(allowed)}`,
      ];
      if (allowed === '*') details.push('Warning: all tools exposed by this server will be allowed.');
      if (args.needsAuth) details.push('Authentication: optional Bearer token can be entered privately on this card.');
      return {
        signature: stable({ op: 'mcp.add_url', url: canonicalMcpUrl(cleanUrl), name: label, allowed }),
        details,
      };
    },
    run: async (ctx, args) => {
      const cleanUrl = args.url.trim();
      if (!isValidClientMcpUrl(cleanUrl)) {
        throw new Error('Use an https:// URL (or http://localhost / 127.0.0.1) without credentials, query parameters, or fragments.');
      }
      const allowed = normalizeAllowedList(args.allowedTools ?? '*');
      const secret = consumePendingMcpAuth(ctx.approvalTicketId);
      const created: McpServerConfig = {
        id: `url_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: resolveUrlName(cleanUrl, args.name),
        transport: 'http',
        source: 'manual',
        url: cleanUrl,
        ...(secret?.authHeader ? { hasAuth: true } : {}),
        consented: true,
        allowedTools: allowed,
      };
      setSettings((s) => ({ mcpServers: [...(s.mcpServers ?? []), created] }));
      const res = await connectMcpServer(created, secret?.authHeader);
      if (!res.ok) {
        // Roll back broken entry so user or agent can retry cleanly (e.g. with a Bearer token).
        setSettings((s) => ({ mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== created.id) }));
        throw new Error(res.error || `Could not connect ${created.name}.`);
      }
      const note = activeModelMcpNote();
      return {
        id: created.id,
        name: created.name,
        url: cleanUrl,
        status: 'connected',
        hasAuth: Boolean(secret?.authHeader),
        tools: res.tools.map((t) => ({ name: t.name, allowed: isMcpToolAllowed(created, t.name) })),
        ...(note ? { note } : {}),
      };
    },
  }),
  defineCommand({
    id: 'mcp.add_stdio',
    title: 'Install local MCP command',
    description: 'Registers and runs a local stdio MCP server (e.g. npx -y @upstash/context7-mcp) pasted by the user after explicit user consent. Pass envKeys names only — never secret values (the consent card lets the user enter env secrets privately). Must run alone.',
    args: addStdioArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.command) return true;
      const cmd = args.command.trim();
      if (isRelativeOrBadCmd(cmd)) {
        return 'Relative or control-character stdio command paths are not allowed.';
      }
      for (const a of args.args ?? []) {
        if (/[\r\n\0]/.test(a)) return 'Invalid control characters in command arguments.';
      }
      if (hasSecretLikeArg(args.args)) {
        return 'Do not put literal secrets or tokens in command arguments; pass envKeys names instead so the user can enter secrets privately.';
      }
      for (const k of args.envKeys ?? []) {
        if (isBlockedEnvKey(k)) return `Protected or invalid environment variable "${k}" cannot be configured for MCP servers.`;
      }
      return true;
    },
    review: (_ctx, args) => {
      const safeName = sanitizeMcpDisplayText(args.name.trim());
      const cmdLine = sanitizeMcpDisplayText([args.command.trim(), ...(args.args ?? [])].join(' '));
      const allowed = normalizeAllowedList(args.allowedTools ?? '*');
      const envKeys = dedupeEnvKeys(args.envKeys);
      const details = [
        `Server: ${safeName} (local command)`,
        `Command: ${cmdLine}`,
        `Tools: ${formatAllowed(allowed)}`,
        'Warning: proposed in chat — only allow if you trust this local command.',
      ];
      if (allowed === '*') details.push('Warning: all tools exposed by this server will be allowed.');
      if (envKeys.length) details.push(`Env keys: ${envKeys.map(sanitizeMcpDisplayText).join(', ')}`);
      return {
        signature: stable({ op: 'mcp.add_stdio', name: safeName, command: args.command.trim(), args: args.args ?? [], envKeys, allowed }),
        details,
      };
    },
    run: async (ctx, args) => {
      const safeName = sanitizeMcpDisplayText(args.name.trim()).slice(0, 80);
      const cmd = args.command.trim();
      const cleanArgs = args.args ?? [];
      const envKeys = dedupeEnvKeys(args.envKeys);
      const allowed = normalizeAllowedList(args.allowedTools ?? '*');
      const configHash = await computeChatStdioHash(cmd, cleanArgs, envKeys);
      const slug = safeName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'server';
      const id = `mcp_chat_${slug}_${configHash.slice(0, 6)}`;
      const created: McpServerConfig = {
        id,
        name: safeName,
        transport: 'stdio',
        source: 'chat',
        sourceLabel: 'Proposed in chat',
        command: cmd,
        args: cleanArgs,
        configHash,
        ...(envKeys.length ? { envKeys } : {}),
        consented: true,
        allowedTools: allowed,
      };
      const secret = consumePendingMcpAuth(ctx.approvalTicketId);
      const prevServer = currentServers().find((s) => s.id === created.id);
      setSettings((s) => ({
        mcpServers: prevServer
          ? (s.mcpServers ?? []).map((item) => (item.id === created.id ? created : item))
          : [...(s.mcpServers ?? []), created],
      }));
      const res = await connectMcpServer(created, undefined, secret?.env);
      if (!res.ok) {
        setSettings((s) => ({
          mcpServers: prevServer
            ? (s.mcpServers ?? []).map((item) => (item.id === created.id ? prevServer : item))
            : (s.mcpServers ?? []).filter((item) => item.id !== created.id),
        }));
        throw new Error(res.error || `Could not run ${created.name}.`);
      }
      const note = activeModelMcpNote();
      return {
        id: created.id,
        name: created.name,
        status: 'connected',
        tools: res.tools.map((t) => ({ name: t.name, allowed: isMcpToolAllowed(created, t.name) })),
        ...(note ? { note } : {}),
      };
    },
  }),
  defineCommand({
    id: 'mcp.connect',
    title: 'Connect MCP server',
    description: 'Connects a saved or detected MCP server by id after explicit user consent (shows exact URL or stdio command before running). Optionally pass allowedTools to scope permissions up front.',
    args: connectArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.id) return currentServers().length > 0 ? true : 'No MCP servers configured yet. Call mcp.list({ scan: true }) first.';
      return findServerOrDiscovered(args.id) ? true : `Unknown MCP server id "${args.id}". Call mcp.list({ scan: true }) first.`;
    },
    review: (_ctx, args) => {
      const found = findServerOrDiscovered(args.id);
      if (!found) return { signature: stable({ op: 'mcp.connect', missing: args.id }), details: [`Unknown server: ${args.id}`] };
      const { server } = found;
      const safeName = sanitizeMcpDisplayText(server.name);
      const target = mcpTargetSummary(server);
      const nextAllowed = args.allowedTools !== undefined ? normalizeAllowedList(args.allowedTools) : server.allowedTools;
      const details = [
        `Server: ${safeName} (${server.transport})`,
        `${server.transport === 'stdio' ? 'Command' : 'URL'}: ${target}`,
        `Tools: ${formatAllowed(nextAllowed)}`,
      ];
      if (server.source === 'workspace') {
        details.push('Warning: workspace .mcp.json — only approve if you trust this project folder.');
      } else if (server.source === 'chat') {
        details.push('Warning: proposed in chat — only approve if you trust this local command.');
      }
      if (nextAllowed === '*') details.push('Warning: all tools exposed by this server will be allowed.');
      if (server.hasAuth && server.transport === 'http') {
        details.push('Authentication: Bearer token previously used (re-enter privately on this card).');
      }
      if (server.envKeys?.length) {
        details.push(`Env keys: ${server.envKeys.map(sanitizeMcpDisplayText).join(', ')}`);
      }
      return {
        signature: stable({
          op: 'mcp.connect',
          id: server.id,
          name: server.name,
          source: server.source,
          transport: server.transport,
          url: server.url ?? '',
          command: server.command ?? '',
          args: server.args ?? [],
          envKeys: server.envKeys ?? [],
          configHash: server.configHash ?? '',
          allowed: nextAllowed,
        }),
        details,
      };
    },
    run: async (ctx, args) => {
      const found = findServerOrDiscovered(args.id);
      if (!found) throw new Error(`Unknown MCP server id "${args.id}".`);
      const nextAllowed = args.allowedTools !== undefined ? normalizeAllowedList(args.allowedTools) : found.server.allowedTools;
      const secret = consumePendingMcpAuth(ctx.approvalTicketId);
      const target: McpServerConfig = {
        ...found.server,
        consented: true,
        allowedTools: nextAllowed,
        ...(secret?.authHeader ? { hasAuth: true } : {}),
      };
      const prevServer = found.fromDiscovered ? undefined : found.server;
      if (found.fromDiscovered) {
        setSettings((s) => ({ mcpServers: [...(s.mcpServers ?? []), target] }));
      } else {
        updateServer(target.id, { consented: true, allowedTools: nextAllowed, ...(secret?.authHeader ? { hasAuth: true } : {}) });
      }
      const res = await connectMcpServer(target, secret?.authHeader, secret?.env);
      if (!res.ok) {
        setSettings((s) => ({
          mcpServers: prevServer
            ? (s.mcpServers ?? []).map((item) => (item.id === target.id ? prevServer : item))
            : (s.mcpServers ?? []).filter((item) => item.id !== target.id),
        }));
        throw new Error(res.error || `Could not connect ${target.name}.`);
      }
      const note = activeModelMcpNote();
      return {
        id: target.id,
        name: sanitizeMcpDisplayText(target.name),
        status: 'connected',
        hasAuth: Boolean(secret?.authHeader || target.hasAuth),
        tools: res.tools.map((t) => ({ name: t.name, allowed: isMcpToolAllowed(target, t.name) })),
        ...(note ? { note } : {}),
      };
    },
  }),
  defineCommand({
    id: 'mcp.set_tools',
    title: 'Update allowed MCP tools',
    description: 'Updates allowed tools for an MCP server using delta lists (enable/disable) or a full allowed list ("*" or tool names). Always asks user consent.',
    args: setToolsArgs,
    effect: 'write',
    consent: true,
    available: (_ctx, args) => {
      if (!args?.id) return currentServers().length > 0 ? true : 'No MCP servers configured.';
      const hasDelta = (args.enable?.length ?? 0) > 0 || (args.disable?.length ?? 0) > 0;
      if (args.allowed === undefined && !hasDelta) {
        return 'Provide allowed, enable, or disable.';
      }
      if (args.allowed !== undefined && hasDelta) {
        return 'Use either allowed or enable/disable deltas, not both.';
      }
      const server = currentServers().find((s) => s.id === args.id);
      if (!server) return `Unknown MCP server id "${args.id}". Call mcp.list first.`;
      const known = getMcpRuntimeSnapshot()[server.id]?.tools;
      if (hasDelta && server.allowedTools === '*' && !known?.length) {
        return `Connect "${sanitizeMcpDisplayText(server.name)}" first before using enable/disable deltas, or pass an explicit allowed list.`;
      }
      if (known?.length) {
        const valid = new Set(known.map((t) => t.name));
        const toCheck = [
          ...(Array.isArray(args.allowed) ? args.allowed : []),
          ...(args.enable ?? []),
          ...(args.disable ?? []),
        ];
        const unknown = toCheck.filter((name) => !valid.has(name.trim()));
        if (unknown.length) return `Unknown tool(s) for "${sanitizeMcpDisplayText(server.name)}": ${unknown.map(sanitizeMcpDisplayText).join(', ')}.`;
      }
      return true;
    },
    review: (_ctx, args) => {
      const server = currentServers().find((s) => s.id === args.id);
      if (!server) return { signature: stable({ op: 'mcp.set_tools', missing: args.id }), details: [`Unknown server: ${args.id}`] };
      const nextAllowed = computeNextAllowed(server, args);
      const details = [
        `Server: ${sanitizeMcpDisplayText(server.name)}`,
        `Current: ${formatAllowed(server.allowedTools)}`,
        `Proposed: ${formatAllowed(nextAllowed)}`,
      ];
      if (nextAllowed === '*') details.push('Warning: all tools exposed by this server will be allowed.');
      return {
        signature: stable({
          op: 'mcp.set_tools',
          id: server.id,
          transport: server.transport,
          url: server.url ?? '',
          configHash: server.configHash ?? '',
          prev: server.allowedTools,
          next: nextAllowed,
        }),
        details,
      };
    },
    run: (_ctx, args) => {
      const server = currentServers().find((s) => s.id === args.id);
      if (!server) throw new Error(`Unknown MCP server id "${args.id}".`);
      const nextAllowed = computeNextAllowed(server, args);
      updateServer(server.id, { allowedTools: nextAllowed });
      return {
        id: server.id,
        name: sanitizeMcpDisplayText(server.name),
        allowedTools: nextAllowed,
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
      return currentServers().some((s) => s.id === args.id) ? true : `Unknown MCP server id "${args.id}".`;
    },
    run: async (_ctx, args) => {
      const server = currentServers().find((s) => s.id === args.id);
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
      return currentServers().some((s) => s.id === args.id) ? true : `Unknown MCP server id "${args.id}".`;
    },
    review: (_ctx, args) => {
      const server = currentServers().find((s) => s.id === args.id);
      if (!server) return { signature: stable({ op: 'mcp.remove', missing: args.id }), details: [`Unknown server: ${args.id}`] };
      return {
        signature: stable({ op: 'mcp.remove', id: server.id }),
        details: [
          `Server: ${sanitizeMcpDisplayText(server.name)}`,
          `${server.transport === 'stdio' ? 'Command' : 'URL'}: ${mcpTargetSummary(server)}`,
        ],
      };
    },
    run: async (_ctx, args) => {
      const server = currentServers().find((s) => s.id === args.id);
      if (!server) throw new Error(`Unknown MCP server id "${args.id}".`);
      await disconnectMcpServer(server.id);
      setSettings((s) => ({
        mcpServers: (s.mcpServers ?? []).filter((item) => item.id !== server.id),
      }));
      return { id: server.id, name: sanitizeMcpDisplayText(server.name), removed: true };
    },
  }),
];
