import { useSyncExternalStore } from 'react';
import { LOCAL_WRITE } from '../../lib/disk';
import type { McpServerConfig, McpServerSource, McpToolInfo, McpTransport } from '../accessTypes';
import type { ToolSpec } from '../providers/llm';

export interface DiscoveredMcpServer {
  id: string;
  name: string;
  transport: McpTransport;
  source: McpServerSource;
  sourceLabel: string;
  url?: string;
  command?: string;
  args?: string[];
  configHash?: string;
  envKeys?: string[];
  headerNames?: string[];
}

export interface McpRuntimeEntry {
  id: string;
  status: 'connecting' | 'connected' | 'error';
  tools: McpToolInfo[];
  protocolVersion?: string;
  error?: string;
}

export type McpToolRef = { serverId: string; serverName: string; toolName: string; tool: McpToolInfo };
export type McpToolLookup = ReadonlyMap<string, McpToolRef>;

type RuntimeMap = Record<string, McpRuntimeEntry>;

let runtimeState: RuntimeMap = Object.create(null);
let runtimeGen = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function getEntry(id: string): McpRuntimeEntry | undefined {
  return Object.hasOwn(runtimeState, id) ? runtimeState[id] : undefined;
}

function setRuntime(id: string, entry: McpRuntimeEntry | null) {
  runtimeGen++;
  const next: RuntimeMap = Object.assign(Object.create(null), runtimeState);
  if (entry === null) {
    if (!Object.hasOwn(next, id)) return;
    delete next[id];
  } else {
    next[id] = entry;
  }
  runtimeState = next;
  emit();
}

/** Read-only snapshot of live MCP runtime entries (for commands & non-React callers). */
export function getMcpRuntimeSnapshot(): RuntimeMap {
  return runtimeState;
}

/** Neutralizes control characters, zero-width marks, and Unicode bidi overrides for safe display. */
export function sanitizeMcpDisplayText(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ');
}

/** Canonical URL for duplicate detection (lowercased scheme/host, default port stripped, trailing slash trimmed). */
export function canonicalMcpUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    u.search = '';
    const host = u.hostname.toLowerCase();
    const port = (u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80') ? '' : (u.port ? `:${u.port}` : '');
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
    return `${u.protocol}//${host}${port}${path}`;
  } catch {
    return raw.trim();
  }
}

/** Validates a manual MCP URL (https:// or loopback http://, no credentials, query, fragment, or trailing-dot localhost). */
export function isValidClientMcpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || u.search || u.hash) return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h.endsWith('.')) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') {
      return h === 'localhost' || h === '127.0.0.1' || h === '::1';
    }
    return false;
  } catch {
    return false;
  }
}

/** Safe single-line preview of an MCP server target (URL or stdio command). */
export function mcpTargetSummary(server: Pick<McpServerConfig, 'transport' | 'url' | 'command' | 'args'>): string {
  return sanitizeMcpDisplayText(
    server.transport === 'stdio'
      ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
      : (server.url ?? ''),
  );
}

/** Pure merge of passively discovered MCP servers into the persisted list (revokes consent if configHash changed). */
export function mergeDiscoveredMcpServers(
  current: McpServerConfig[],
  discovered: DiscoveredMcpServer[],
): { next: McpServerConfig[]; addedIds: string[]; updatedIds: string[]; toDisconnect: string[] } {
  const byId = new Map(discovered.map((item) => [item.id, item]));
  const existingIds = new Set(current.map((item) => item.id));
  const updatedIds: string[] = [];
  const toDisconnect: string[] = [];
  const refreshed = current.map((existing) => {
    const fresh = byId.get(existing.id);
    if (!fresh) return existing;
    const hashChanged = existing.configHash !== fresh.configHash || existing.transport !== fresh.transport;
    if (hashChanged || existing.url !== fresh.url || existing.command !== fresh.command || existing.name !== fresh.name) {
      updatedIds.push(existing.id);
      if (hashChanged) toDisconnect.push(existing.id);
      return {
        ...toMcpServerConfig(fresh, hashChanged ? false : existing.consented, existing.allowedTools),
        ...(!hashChanged && existing.hasAuth ? { hasAuth: true } : {}),
        ...(!hashChanged && existing.toolApproval ? { toolApproval: existing.toolApproval } : {}),
      };
    }
    return existing;
  });
  const addedIds: string[] = [];
  const added = discovered
    .filter((item) => !existingIds.has(item.id))
    .map((item) => {
      addedIds.push(item.id);
      return toMcpServerConfig(item, false, '*');
    });
  return { next: [...refreshed, ...added], addedIds, updatedIds, toDisconnect };
}

export interface EphemeralMcpSecret {
  authHeader?: string;
  env?: Record<string, string>;
}

const pendingSecrets = new Map<string, EphemeralMcpSecret>();
const sessionToolApprovals = new Map<string, Map<string, string>>();
let lastDiscovered = new Map<string, DiscoveredMcpServer>();

async function sha256Hex(canonical: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toolApprovalPairKey(serverId: string, toolName: string): string {
  return JSON.stringify([serverId, toolName]);
}

/** Deterministic SHA-256 fingerprint of a tool's contract (detects rug-pull schema/description changes on reconnect). */
export async function computeMcpToolSchemaHash(
  tool: Pick<McpToolInfo, 'name' | 'description' | 'inputSchema' | 'annotations'>,
): Promise<string> {
  return sha256Hex(JSON.stringify({
    name: tool.name,
    description: tool.description ?? '',
    inputSchema: tool.inputSchema ?? {},
    annotations: tool.annotations ?? null,
  }));
}

/** True if this tool (with matching schemaHash) was already approved for the current session in RAM. */
export function isMcpToolSessionAllowed(
  sessionId: string,
  serverId: string,
  toolName: string,
  schemaHash: string,
): boolean {
  return sessionToolApprovals.get(sessionId)?.get(toolApprovalPairKey(serverId, toolName)) === schemaHash;
}

/** Grants RAM-only session approval bound to the current tool schemaHash. */
export function grantMcpToolSessionAllow(
  sessionId: string,
  serverId: string,
  toolName: string,
  schemaHash: string,
): void {
  let map = sessionToolApprovals.get(sessionId);
  if (!map) {
    map = new Map();
    sessionToolApprovals.set(sessionId, map);
  }
  map.set(toolApprovalPairKey(serverId, toolName), schemaHash);
}

/** Clears RAM session tool approvals (for one session or all). */
export function clearMcpToolSessionApprovals(sessionId?: string): void {
  if (!sessionId) {
    sessionToolApprovals.clear();
    return;
  }
  sessionToolApprovals.delete(sessionId);
}

/** Stores user-entered Bearer token or env values in RAM only for an in-flight consent approval (never persisted or sent to LLM). */
export function setPendingMcpAuth(approvalKey: string, secret: EphemeralMcpSecret): void {
  if (!approvalKey) return;
  const clean: EphemeralMcpSecret = {};
  if (secret.authHeader?.trim()) clean.authHeader = secret.authHeader.trim();
  if (secret.env) {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(secret.env)) {
      if (v.trim()) env[k] = v;
    }
    if (Object.keys(env).length) clean.env = env;
  }
  if (clean.authHeader || clean.env) pendingSecrets.set(approvalKey, clean);
  else pendingSecrets.delete(approvalKey);
}

/** Reads and immediately wipes any pending ephemeral secret for an approval key. */
export function consumePendingMcpAuth(approvalKey: string | undefined): EphemeralMcpSecret | undefined {
  if (!approvalKey) return undefined;
  const val = pendingSecrets.get(approvalKey);
  pendingSecrets.delete(approvalKey);
  return val;
}

/** Clears any pending ephemeral secret if the user cancels or the card closes. */
export function clearPendingMcpAuth(approvalKey: string | undefined): void {
  if (approvalKey) pendingSecrets.delete(approvalKey);
}

/** Looks up a server descriptor seen in the most recent passive discoverLocalMcp() scan. */
export function getLastDiscoveredMcp(id: string): DiscoveredMcpServer | undefined {
  return lastDiscovered.get(id);
}

/** Converts a passively discovered server descriptor into a persisted McpServerConfig (without secrets). */
export function toMcpServerConfig(
  item: DiscoveredMcpServer,
  consented: boolean,
  allowedTools: '*' | string[],
): McpServerConfig {
  return {
    id: item.id,
    name: item.name,
    transport: item.transport,
    source: item.source,
    sourceLabel: item.sourceLabel,
    ...(item.url ? { url: item.url } : {}),
    ...(item.command ? { command: item.command } : {}),
    ...(item.args ? { args: item.args } : {}),
    ...(item.configHash ? { configHash: item.configHash } : {}),
    ...(item.envKeys ? { envKeys: item.envKeys } : {}),
    ...(item.headerNames ? { headerNames: item.headerNames } : {}),
    consented,
    allowedTools,
  };
}

/** Reactive hook returning live server connection status and discovered tools per MCP server id. */
export function useMcpRuntime(): RuntimeMap {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => runtimeState,
  );
}

/** Resets in-memory MCP runtime state (intended for tests). */
export function resetMcpRuntime(): void {
  runtimeGen++;
  runtimeState = Object.create(null);
  sessionToolApprovals.clear();
  emit();
}

function sanitizeSegment(raw: string, maxLen: number): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen) || 'x';
}

/** Deterministic 32-bit FNV-1a short hex tag to prevent collisions across truncated server/tool names. */
function shortTag(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').slice(0, 6);
}

function mcpToolFullName(serverId: string, toolName: string): string {
  const tag = shortTag(`${serverId}::${toolName}`);
  const s = sanitizeSegment(serverId.replace(/^mcp_/, ''), 16);
  const t = sanitizeSegment(toolName, 30);
  return `mcp__${s}_${tag}__${t}`.slice(0, 64);
}

export function isMcpToolName(name: string): boolean {
  return name.startsWith('mcp__');
}

export function isMcpToolAllowed(server: McpServerConfig, toolName: string): boolean {
  if (!server.consented) return false;
  if (server.allowedTools === '*') return true;
  return Array.isArray(server.allowedTools) && server.allowedTools.includes(toolName);
}

/**
 * Builds OpenAI-compatible ToolSpec[] AND an immutable per-turn lookup map for all currently connected & consented MCP tools.
 * Returning the lookup per turn prevents cross-server/confused-deputy races across concurrent turns.
 */
export function getActiveMcpTools(servers: McpServerConfig[] | undefined): { specs: ToolSpec[]; lookup: McpToolLookup } {
  const lookup = new Map<string, McpToolRef>();
  if (!Array.isArray(servers) || !servers.length) return { specs: [], lookup };
  const specs: ToolSpec[] = [];
  const usedNames = new Set<string>();
  for (const server of servers) {
    if (!server.consented) continue;
    const rt = getEntry(server.id);
    if (!rt || rt.status !== 'connected') continue;
    for (const tool of rt.tools) {
      if (!isMcpToolAllowed(server, tool.name)) continue;
      let fullName = mcpToolFullName(server.id, tool.name);
      if (usedNames.has(fullName)) {
        let n = 2;
        while (usedNames.has(`${fullName.slice(0, 60)}_${n}`)) n++;
        fullName = `${fullName.slice(0, 60)}_${n}`;
      }
      usedNames.add(fullName);
      lookup.set(fullName, { serverId: server.id, serverName: server.name, toolName: tool.name, tool });
      specs.push({
        type: 'function',
        function: {
          name: fullName,
          description: `[MCP: ${server.name}] ${tool.description || tool.name}`.slice(0, 500),
          parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
        },
      });
    }
  }
  return { specs, lookup };
}

async function postMcp<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<{ ok: boolean; data?: T; error?: string }> {
  try {
    const res = await fetch(`/x/store/mcp/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
      body: JSON.stringify(body ?? {}),
      cache: 'no-store',
      signal,
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) return { ok: false, error: json.error || `MCP request failed (${res.status})` };
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Computes the exact SHA-256 configHash verified by server/mcp-bridge.js for source:'chat' stdio servers. */
export async function computeChatStdioHash(command: string, args: string[], envKeys: string[]): Promise<string> {
  return sha256Hex(JSON.stringify({ transport: 'stdio', source: 'chat', command, args, envKeys }));
}

/** Passively discovers local MCP configs on disk without executing any server. */
export async function discoverLocalMcp(): Promise<{ ok: boolean; servers: DiscoveredMcpServer[]; error?: string }> {
  const res = await postMcp<{ servers?: DiscoveredMcpServer[] }>('discover');
  if (!res.ok) return { ok: false, servers: [], error: res.error };
  const servers = Array.isArray(res.data?.servers) ? res.data.servers : [];
  lastDiscovered = new Map(servers.map((s) => [s.id, s]));
  return { ok: true, servers };
}

/**
 * Syncs currently active server sessions from the backend bridge without launching anything.
 * Uses a monotonic generation guard so stale responses never clobber newer connect/disconnect actions,
 * preserves in-flight `connecting` entries, and clears stale `connected` entries if the server errors.
 */
export async function syncMcpStatus(): Promise<void> {
  const startGen = runtimeGen;
  const res = await postMcp<{ servers?: Array<{ id: string; tools?: McpToolInfo[]; protocolVersion?: string }> }>('status');
  if (startGen !== runtimeGen) return;
  const next: RuntimeMap = Object.create(null);
  // Always preserve in-flight connecting entries so the user never loses the Stop button.
  for (const [id, entry] of Object.entries(runtimeState)) {
    if (entry.status === 'connecting') next[id] = entry;
  }
  if (res.ok && Array.isArray(res.data?.servers)) {
    for (const s of res.data.servers) {
      if (typeof s.id === 'string' && s.id && next[s.id]?.status !== 'connecting') {
        next[s.id] = {
          id: s.id,
          status: 'connected',
          tools: Array.isArray(s.tools) ? s.tools : [],
          ...(typeof s.protocolVersion === 'string' ? { protocolVersion: s.protocolVersion } : {}),
        };
      }
    }
  }
  runtimeState = next;
  emit();
}

/** Connects an MCP server after explicit user consent. Optional authHeader/ephemeralEnv are kept server-side in memory only. */
export async function connectMcpServer(
  server: McpServerConfig,
  authHeader?: string,
  ephemeralEnv?: Record<string, string>,
): Promise<{ ok: boolean; tools: McpToolInfo[]; error?: string }> {
  setRuntime(server.id, { id: server.id, status: 'connecting', tools: getEntry(server.id)?.tools ?? [] });
  const startGen = runtimeGen;
  const res = await postMcp<{ tools?: McpToolInfo[]; protocolVersion?: string }>('connect', {
    id: server.id,
    name: server.name,
    transport: server.transport,
    source: server.source,
    url: server.url,
    ...(server.source === 'chat' && server.transport === 'stdio' ? {
      command: server.command,
      args: server.args ?? [],
      envKeys: server.envKeys ?? [],
    } : {}),
    ...(server.configHash ? { expectedConfigHash: server.configHash } : {}),
    ...(authHeader?.trim() ? { authHeader: authHeader.trim() } : {}),
    ...(ephemeralEnv && Object.keys(ephemeralEnv).length ? { ephemeralEnv } : {}),
    consent: true,
  });
  // If disconnect/reset happened while connecting, don't flash a spurious "Error" state.
  if (startGen !== runtimeGen && !getEntry(server.id)) {
    return { ok: false, tools: [], error: res.error };
  }
  if (!res.ok) {
    setRuntime(server.id, { id: server.id, status: 'error', tools: [], error: res.error || 'Could not connect.' });
    return { ok: false, tools: [], error: res.error };
  }
  const tools = Array.isArray(res.data?.tools) ? res.data.tools : [];
  const protocolVersion = typeof res.data?.protocolVersion === 'string' ? res.data.protocolVersion : undefined;
  setRuntime(server.id, { id: server.id, status: 'connected', tools, ...(protocolVersion ? { protocolVersion } : {}) });
  return { ok: true, tools };
}

/** Stops and disconnects an active MCP server (kills stdio child or clears HTTP session). */
export async function disconnectMcpServer(serverId: string): Promise<boolean> {
  const startGen = runtimeGen;
  const res = await postMcp('disconnect', { id: serverId });
  if (startGen === runtimeGen) setRuntime(serverId, null);
  return res.ok;
}

/** Executes a single MCP tool call using the turn's immutable lookup after re-verifying live connection, consent, and schemaHash (anti-TOCTOU). */
export async function executeMcpToolCall(
  fullName: string,
  args: unknown,
  servers: McpServerConfig[] | undefined,
  lookup: McpToolLookup | undefined,
  signal?: AbortSignal,
  expectedSchemaHash?: string,
): Promise<{ serverName: string; toolName: string; text: string }> {
  const ref = lookup?.get(fullName);
  if (!ref) {
    return { serverName: 'MCP', toolName: fullName, text: `MCP tool "${fullName}" is not connected or no longer allowed.` };
  }
  const server = (servers ?? []).find((s) => s.id === ref.serverId);
  if (!server || !isMcpToolAllowed(server, ref.toolName)) {
    return { serverName: ref.serverName, toolName: ref.toolName, text: `Permission revoked for MCP tool "${ref.toolName}" on "${ref.serverName}".` };
  }
  const rt = getEntry(ref.serverId);
  if (!rt || rt.status !== 'connected') {
    return { serverName: ref.serverName, toolName: ref.toolName, text: `MCP server "${ref.serverName}" is disconnected.` };
  }
  if (expectedSchemaHash) {
    const liveTool = rt.tools.find((t) => t.name === ref.toolName);
    if (!liveTool || (await computeMcpToolSchemaHash(liveTool)) !== expectedSchemaHash) {
      return {
        serverName: ref.serverName,
        toolName: ref.toolName,
        text: `MCP tool "${ref.toolName}" on "${ref.serverName}" changed since approval — call aborted.`,
      };
    }
  }
  const res = await postMcp<{ ok: boolean; isError: boolean; text: string }>('call', {
    serverId: ref.serverId,
    toolName: ref.toolName,
    args: args && typeof args === 'object' ? args : {},
  }, signal);
  if (!res.ok) {
    return { serverName: ref.serverName, toolName: ref.toolName, text: `MCP error (${ref.serverName}/${ref.toolName}): ${res.error || 'call failed'}` };
  }
  const text = res.data?.text || '(empty MCP tool response)';
  return {
    serverName: ref.serverName,
    toolName: ref.toolName,
    text: res.data?.isError
      ? `MCP tool error (${ref.serverName}/${ref.toolName}): ${text}`
      : `[External MCP output from ${ref.serverName}/${ref.toolName}]\n${text}`,
  };
}
