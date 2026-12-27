// Server-side MCP bridge with explicit consent, passive discovery, DNS-pinned Streamable HTTP + isolated stdio transports, and strict bounds.
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverLocalMcpServers, redactArgs, resolveDiscoveredMcpConfig } from './mcp-discover.js';
import {
  MCP_MAX_LINE_BYTES,
  MCP_RPC_TIMEOUT_MS,
  McpHttpError,
  McpRpcError,
  isPrivateOrReservedIp,
  isValidMcpSessionId,
  parseWwwAuthenticateBearer,
  pinnedHttpPost,
  sanitizeOutgoingHeaders,
  validateJsonRpcResponse,
  validateMcpUrl,
} from './mcp-net.js';
import { negotiateMcpSession } from './mcp-protocol.js';

export { McpHttpError, McpRpcError, isPrivateOrReservedIp, parseWwwAuthenticateBearer, pinnedHttpPost, validateMcpUrl };

const MAX_ACTIVE_SERVERS = 4;
const MAX_TOOLS_PER_SERVER = 64;
const PROTOTYPE_ENV_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof', 'hasownproperty']);
const MAX_OUTPUT_CHARS = 32_000;
const MAX_SCHEMA_BYTES = 8 * 1024;
const BASE_ENV_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'TMP', 'TEMP', 'TERM', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SYSTEMROOT', 'COMSPEC'];
const BLOCKED_EXTRA_ENV = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'IFS', 'ENV', 'BASH_ENV', 'SHELLOPTS', 'PS4', 'CDPATH',
  'TMPDIR', 'TMP', 'TEMP', 'HOSTALIASES', 'LOCALDOMAIN',
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'UV_USE_IO_URING',
  'RUBYOPT', 'RUBYLIB', 'PERL5OPT', 'PERL5LIB',
  'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'MAVEN_OPTS', 'GCONV_PATH', 'GLIBC_TUNABLES',
  'GIT_SSH_COMMAND', 'GIT_EXEC_PATH', 'GIT_EXTERNAL_DIFF', 'GIT_PAGER', 'SSH_ASKPASS',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'CARGO_BUILD_RUSTC_WRAPPER',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT',
]);

function isBlockedEnvKey(key) {
  const lower = String(key || '').toLowerCase();
  if (PROTOTYPE_ENV_KEYS.has(lower)) return true;
  const upper = lower.toUpperCase();
  if (BLOCKED_EXTRA_ENV.has(upper)) return true;
  if (
    upper.startsWith('LD_')
    || upper.startsWith('DYLD_')
    || upper.startsWith('BASH_FUNC_')
    || upper.startsWith('NPM_CONFIG_')
    || upper.startsWith('OPENSSL_')
    || upper.startsWith('GIT_CONFIG_')
    || upper.startsWith('PYTHON')
  ) {
    return true;
  }
  return false;
}

/** Single process-level exit hook shared across all bridge instances (prevents MaxListenersExceededWarning). */
const liveBridges = new Set();
let exitHookRegistered = false;
function registerBridge(cleanup) {
  liveBridges.add(cleanup);
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('exit', () => {
      for (const fn of liveBridges) {
        try { fn(true); } catch { /* ignore */ }
      }
      liveBridges.clear();
    });
  }
}

function safeChildEnv(extraEnv = {}) {
  const env = {};
  for (const k of BASE_ENV_KEYS) {
    if (typeof process.env[k] === 'string') env[k] = process.env[k];
  }
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (typeof k !== 'string' || typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) continue;
      if (isBlockedEnvKey(k)) {
        throw new Error(`MCP server config attempts to override protected environment variable "${k}".`);
      }
      env[k] = v;
    }
  }
  return env;
}

function killProcessGroup(pid, child = null, immediate = false) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try { execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => undefined); } catch { /* ignore */ }
    return;
  }
  if (immediate) {
    try { process.kill(-pid, 'SIGKILL'); } catch {
      try { child?.kill('SIGKILL'); } catch { /* ignore */ }
    }
    return;
  }
  try { process.kill(-pid, 'SIGTERM'); } catch {
    try { child?.kill('SIGTERM'); } catch { /* ignore */ }
  }
  const killer = setTimeout(() => {
    try { process.kill(-pid, 'SIGKILL'); } catch {
      try { child?.kill('SIGKILL'); } catch { /* ignore */ }
    }
  }, 1500);
  killer.unref?.();
}

function sanitizeToolAnnotations(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out = {};
  if (typeof raw.title === 'string' && raw.title.trim()) {
    out.title = raw.title.replace(/[\r\n\0\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120);
  }
  for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeTools(rawTools) {
  if (!Array.isArray(rawTools)) return [];
  const out = [];
  const seen = new Set();
  for (const t of rawTools) {
    if (!t || typeof t !== 'object') continue;
    const name = typeof t.name === 'string' ? t.name.trim() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const title = typeof t.title === 'string' && t.title.trim()
      ? t.title.replace(/[\r\n\0\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120)
      : undefined;
    const description = typeof t.description === 'string' ? t.description.trim().slice(0, 500) : '';
    let inputSchema = t.inputSchema && typeof t.inputSchema === 'object' && !Array.isArray(t.inputSchema)
      ? t.inputSchema
      : { type: 'object', properties: {} };
    try {
      if (Buffer.byteLength(JSON.stringify(inputSchema), 'utf8') > MAX_SCHEMA_BYTES) {
        inputSchema = { type: 'object', properties: {} };
      }
    } catch {
      inputSchema = { type: 'object', properties: {} };
    }
    const annotations = sanitizeToolAnnotations(t.annotations);
    out.push({
      name,
      ...(title ? { title } : {}),
      description,
      inputSchema,
      ...(annotations ? { annotations } : {}),
    });
    if (out.length >= MAX_TOOLS_PER_SERVER) break;
  }
  return out;
}

function formatToolResult(result) {
  const isError = Boolean(result?.isError);
  let text = '';
  if (Array.isArray(result?.content)) {
    const parts = [];
    for (const item of result.content) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text);
      else if (item.type === 'resource' && typeof item.resource?.text === 'string') parts.push(item.resource.text);
      else if (item.type === 'image') parts.push('[image content omitted]');
      else parts.push(JSON.stringify(item));
    }
    text = parts.join('\n');
  } else if (typeof result === 'string') {
    text = result;
  } else {
    text = JSON.stringify(result ?? {});
  }
  let truncated = false;
  if (text.length > MAX_OUTPUT_CHARS) {
    text = `${text.slice(0, MAX_OUTPUT_CHARS)}\n…[truncated]`;
    truncated = true;
  }
  return { ok: !isError, isError, text, truncated };
}

function createHttpSession(url, headers = {}, opts = {}) {
  let nextId = 1;
  let sessionId = null;
  let profile = null;
  const authProvider = opts.authProvider ?? null;
  const inflight = new Set();

  async function request(method, params, isNotification = false, retriedAuth = false) {
    const id = isNotification ? undefined : nextId++;
    const wrappedParams = !isNotification && profile ? profile.wrapParams(params) : params;
    const payload = isNotification
      ? { jsonrpc: '2.0', method, ...(wrappedParams !== undefined ? { params: wrappedParams } : {}) }
      : { jsonrpc: '2.0', id, method, ...(wrappedParams !== undefined ? { params: wrappedParams } : {}) };
    const extraAuthHeaders = authProvider?.getHeaders ? await authProvider.getHeaders() : {};
    const reqHeaders = sanitizeOutgoingHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
      ...(extraAuthHeaders && typeof extraAuthHeaders === 'object' ? extraAuthHeaders : {}),
      ...(profile?.sendVersionHeader ? { 'MCP-Protocol-Version': profile.version } : {}),
      ...(profile?.acceptSessionId && sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    });
    const ctrl = new AbortController();
    inflight.add(ctrl);
    try {
      const res = await pinnedHttpPost(url, reqHeaders, JSON.stringify(payload), {
        signal: ctrl.signal,
        maxBytes: opts.maxResponseBytes ?? MCP_MAX_LINE_BYTES,
        timeoutMs: opts.timeoutMs ?? MCP_RPC_TIMEOUT_MS,
        dnsLookupFn: opts.dnsLookup,
        expectJsonRpcId: id,
      });
      if (profile?.acceptSessionId && res.status >= 200 && res.status < 300) {
        const sid = res.headers['mcp-session-id'];
        if (isValidMcpSessionId(sid)) sessionId = sid;
      }
      if (isNotification) return null;
      if (res.status < 200 || res.status >= 300) {
        // Spec 2026-07-28: HTTP 400 may carry a JSON-RPC -32022 / -32020 error body.
        if (res.status === 400 && res.text) {
          try {
            const parsed = JSON.parse(res.text);
            if (parsed?.error && typeof parsed.error.code === 'number') {
              throw new McpRpcError(parsed.error.code, parsed.error.message, parsed.error.data);
            }
          } catch (inner) {
            if (inner instanceof McpRpcError) throw inner;
          }
        }
        const httpErr = new McpHttpError(res.status, res.statusText, res.text, res.headers['www-authenticate']);
        if (res.status === 401 && !retriedAuth && authProvider?.onUnauthorized) {
          const recovered = await authProvider.onUnauthorized(httpErr);
          if (recovered) return request(method, params, isNotification, true);
        }
        throw httpErr;
      }
      const msg = res.jsonRpc !== undefined
        ? res.jsonRpc
        : validateJsonRpcResponse(JSON.parse(res.text), id);
      if (!msg) throw new Error('Invalid or mismatched JSON-RPC 2.0 response from MCP server.');
      if (msg.error) throw new McpRpcError(msg.error.code, msg.error.message, msg.error.data);
      return msg.result;
    } finally {
      inflight.delete(ctrl);
    }
  }

  return {
    request,
    setProfile(next) { profile = next; },
    getProfile() { return profile; },
    close() {
      sessionId = null;
      for (const ctrl of inflight) ctrl.abort();
      inflight.clear();
    },
  };
}

function createStdioSession(command, args = [], extraEnv = {}, onExit = undefined, timeoutMs = MCP_RPC_TIMEOUT_MS) {
  if (/^\.\.?[/\\]/.test(command)) {
    throw new Error('Relative stdio commands (./ or ../) are not allowed.');
  }
  const env = safeChildEnv(extraEnv);
  const scratchCwd = mkdtempSync(join(tmpdir(), 'ogs-mcp-cwd-'));
  let child;
  try {
    child = spawn(command, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      cwd: scratchCwd,
      env,
    });
  } catch (err) {
    rmSync(scratchCwd, { recursive: true, force: true });
    throw err;
  }

  const pid = child.pid;
  let nextId = 1;
  let closed = false;
  let profile = null;
  let buf = '';
  const pending = new Map();

  const cleanupDir = () => {
    try { rmSync(scratchCwd, { recursive: true, force: true }); } catch { /* ignore */ }
  };

  const rejectAll = (err) => {
    closed = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    pending.clear();
  };

  const terminate = (msg) => {
    rejectAll(new Error(msg));
    // Ensure any detached grandchildren in the process group are also terminated when parent dies alone.
    killProcessGroup(pid, child, false);
    cleanupDir();
    onExit?.();
  };

  child.stdin?.on('error', () => undefined);
  child.on('error', (err) => terminate(`Failed to start MCP server: ${err.message}`));
  child.on('exit', (code, signal) => terminate(`MCP server exited (${signal ?? code ?? 'closed'})`));

  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk) => {
    buf += chunk;
    if (buf.length > MCP_MAX_LINE_BYTES) {
      killProcessGroup(pid, child, false);
      rejectAll(new Error('MCP server output exceeded size limit.'));
      return;
    }
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let rawMsg;
      try { rawMsg = JSON.parse(line); } catch { continue; }
      const msg = validateJsonRpcResponse(rawMsg);
      if (msg && msg.id !== undefined && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new McpRpcError(msg.error.code, msg.error.message, msg.error.data));
        else entry.resolve(msg.result);
      }
    }
  });

  child.stderr?.on('data', () => undefined);

  function request(method, params, isNotification = false) {
    if (closed || !child.stdin?.writable) {
      return Promise.reject(new Error('MCP server process is not running.'));
    }
    const wrappedParams = !isNotification && profile ? profile.wrapParams(params) : params;
    if (isNotification) {
      const line = JSON.stringify({ jsonrpc: '2.0', method, ...(wrappedParams !== undefined ? { params: wrappedParams } : {}) });
      child.stdin.write(`${line}\n`);
      return Promise.resolve(null);
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs / 1000}s.`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      const line = JSON.stringify({ jsonrpc: '2.0', id, method, ...(wrappedParams !== undefined ? { params: wrappedParams } : {}) });
      child.stdin.write(`${line}\n`);
    });
  }

  return {
    pid,
    request,
    setProfile(next) { profile = next; },
    getProfile() { return profile; },
    close(immediate = false) {
      rejectAll(new Error('MCP server disconnected.'));
      killProcessGroup(pid, child, immediate);
      cleanupDir();
    },
  };
}

/** Creates an in-memory MCP bridge bound to a workspace root. */
export function createMcpBridge({ workspaceRoot = '', homeDir = undefined, dnsLookup = undefined, maxResponseBytes = MCP_MAX_LINE_BYTES, timeoutMs = MCP_RPC_TIMEOUT_MS } = {}) {
  /** @type {Map<string, { id: string, name: string, transport: 'http' | 'stdio', session: { request: Function, close: Function, pid?: number }, tools: Array<{ name: string, description: string, inputSchema: object }>, serverInfo: object | null }>} */
  const active = new Map();
  /** @type {Map<string, { session: { close: Function } | null, aborted: boolean }>} */
  const connecting = new Map();

  function resolveChatStdioPayload(payload) {
    if ('env' in payload && payload.env !== undefined) {
      throw new Error('Do not send env secret values; pass envKeys names and ephemeralEnv.');
    }
    const rawCmd = typeof payload.command === 'string' ? payload.command.trim() : '';
    if (!rawCmd || rawCmd.length > 200 || /[\r\n\0]/.test(rawCmd) || /^\.(?:[/\\]|$)/.test(rawCmd) || /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(rawCmd)) {
      throw new Error('Invalid or relative MCP stdio command path.');
    }
    if (payload.args !== undefined && !Array.isArray(payload.args)) {
      throw new Error('MCP command args must be an array of strings.');
    }
    const rawArgs = Array.isArray(payload.args) ? payload.args : [];
    if (rawArgs.length > 32) throw new Error('Too many MCP command arguments (max 32).');
    const args = [];
    for (const a of rawArgs) {
      if (typeof a !== 'string' || a.length > 512 || /[\r\n\0]/.test(a)) {
        throw new Error('Invalid MCP command argument.');
      }
      args.push(a);
    }
    const redacted = redactArgs(args);
    if (redacted.some((val, idx) => val !== args[idx])) {
      throw new Error('Do not embed secret values in command arguments; pass secret names via envKeys instead.');
    }
    if (payload.envKeys !== undefined && !Array.isArray(payload.envKeys)) {
      throw new Error('MCP envKeys must be an array of variable names.');
    }
    const rawEnvKeys = Array.isArray(payload.envKeys) ? payload.envKeys : [];
    if (rawEnvKeys.length > 16) throw new Error('Too many envKeys (max 16).');
    const envKeys = [];
    const seenUpper = new Set();
    for (const k of rawEnvKeys) {
      if (typeof k !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) || PROTOTYPE_ENV_KEYS.has(k.toLowerCase())) {
        throw new Error(`Invalid env key name "${String(k)}".`);
      }
      if (isBlockedEnvKey(k)) {
        throw new Error(`Protected environment variable "${k}" cannot be configured for MCP servers.`);
      }
      const upper = k.toUpperCase();
      if (!seenUpper.has(upper)) {
        seenUpper.add(upper);
        envKeys.push(k);
      }
    }
    const canonical = JSON.stringify({ transport: 'stdio', source: 'chat', command: rawCmd, args, envKeys });
    const configHash = createHash('sha256').update(canonical).digest('hex');
    const name = typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim().slice(0, 80)
      : rawCmd;
    return {
      publicInfo: {
        id: payload.id,
        name,
        transport: 'stdio',
        source: 'chat',
        sourceLabel: 'Proposed in chat',
        command: rawCmd,
        args,
        configHash,
        ...(envKeys.length ? { envKeys } : {}),
      },
      secrets: { args, env: Object.create(null) },
    };
  }

  const cleanupAll = (immediate = false) => {
    liveBridges.delete(cleanupAll);
    for (const entry of connecting.values()) {
      entry.aborted = true;
      try { entry.session?.close(immediate); } catch { /* ignore */ }
    }
    connecting.clear();
    for (const entry of active.values()) {
      try { entry.session.close(immediate); } catch { /* ignore */ }
    }
    active.clear();
  };
  registerBridge(cleanupAll);

  const discoverOpts = { workspaceRoot, ...(homeDir ? { homeDir } : {}) };

  async function connect(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid MCP connect payload.');
    if (payload.consent !== true) throw new Error('Explicit user consent is required to connect an MCP server.');
    const id = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim().slice(0, 80) : '';
    if (!id) throw new Error('MCP server id is required.');

    // Synchronously stop any prior session for this id and reserve the slot BEFORE any await (prevents TOCTOU race).
    disconnect(id);
    if (active.size + connecting.size >= MAX_ACTIVE_SERVERS) {
      throw new Error(`Maximum of ${MAX_ACTIVE_SERVERS} active MCP servers reached. Disconnect one first.`);
    }
    const token = { session: null, aborted: false };
    connecting.set(id, token);

    let session = null;
    try {
      const chatStdio = id.startsWith('mcp_chat_') && payload.source === 'chat' && payload.transport === 'stdio'
        ? resolveChatStdioPayload(payload)
        : null;
      const discovered = chatStdio ?? (id.startsWith('mcp_') && !id.startsWith('mcp_chat_') ? await resolveDiscoveredMcpConfig(id, discoverOpts) : null);
      if (token.aborted) throw new Error('MCP connection was stopped.');

      const transport = discovered ? discovered.publicInfo.transport : payload.transport;
      const name = typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim().slice(0, 80)
        : (discovered?.publicInfo.name ?? id);

      if (discovered) {
        if (typeof payload.expectedConfigHash !== 'string' || payload.expectedConfigHash !== discovered.publicInfo.configHash) {
          throw new Error('MCP server configuration changed since review. Re-detect and confirm again.');
        }
      }

      if (transport === 'http') {
        const targetUrl = discovered ? (discovered.secrets.url || discovered.publicInfo.url) : payload.url;
        const check = validateMcpUrl(targetUrl, { allowQuery: Boolean(discovered) });
        if (!check.ok) throw new Error(check.error);
        const headers = { ...(discovered?.secrets.headers ?? {}) };
        if (typeof payload.authHeader === 'string' && payload.authHeader.trim()) {
          if (/[\r\n\0]/.test(payload.authHeader)) throw new Error('Invalid characters in Authorization header.');
          const rawAuth = payload.authHeader.trim();
          headers.Authorization = rawAuth.startsWith('Bearer ') || rawAuth.startsWith('Basic ') ? rawAuth : `Bearer ${rawAuth}`;
        }
        session = createHttpSession(check.url, headers, {
          dnsLookup,
          maxResponseBytes,
          timeoutMs,
          authProvider: payload.authProvider ?? null,
        });
      } else if (transport === 'stdio') {
        if (!discovered || discovered.publicInfo.transport !== 'stdio') {
          throw new Error('Local stdio MCP servers must be discovered or explicitly approved before connecting.');
        }
        const mergedEnv = Object.assign(Object.create(null), discovered.secrets.env ?? {});
        if (payload.ephemeralEnv && typeof payload.ephemeralEnv === 'object' && !Array.isArray(payload.ephemeralEnv)) {
          const allowedKeys = new Set(discovered.publicInfo.envKeys ?? []);
          for (const [k, v] of Object.entries(payload.ephemeralEnv)) {
            if (!allowedKeys.has(k) || PROTOTYPE_ENV_KEYS.has(k.toLowerCase()) || isBlockedEnvKey(k)) continue;
            if (typeof v === 'string' && !/[\r\n\0]/.test(v) && v.length <= 4096) mergedEnv[k] = v;
          }
        }
        session = createStdioSession(
          discovered.publicInfo.command,
          discovered.secrets.args,
          mergedEnv,
          () => {
            if (active.get(id)?.session === session) active.delete(id);
          },
          timeoutMs,
        );
      } else {
        throw new Error('Unsupported MCP transport (expected "http" or "stdio").');
      }

      if (token.aborted) {
        session.close();
        throw new Error('MCP connection was stopped.');
      }
      token.session = session;

      const { profile, serverInfo } = await negotiateMcpSession(session, {
        transport,
        isAborted: () => token.aborted,
      });
      const toolsRes = await session.request('tools/list', {});
      if (token.aborted) throw new Error('MCP connection was stopped.');
      const tools = normalizeTools(toolsRes?.tools);
      const protocolVersion = profile.version;
      connecting.delete(id);
      active.set(id, { id, name, transport, session, tools, serverInfo, protocolVersion });
      return { id, name, transport, status: 'connected', serverInfo, protocolVersion, tools };
    } catch (err) {
      if (connecting.get(id) === token) connecting.delete(id);
      session?.close();
      throw err;
    }
  }

  function disconnect(serverId) {
    let disconnected = false;
    const inflight = connecting.get(serverId);
    if (inflight) {
      inflight.aborted = true;
      inflight.session?.close();
      connecting.delete(serverId);
      disconnected = true;
    }
    const entry = active.get(serverId);
    if (entry) {
      entry.session.close();
      active.delete(serverId);
      disconnected = true;
    }
    return { ok: true, id: serverId, disconnected };
  }

  function status() {
    return {
      servers: [...active.values()].map(({ id, name, transport, tools, serverInfo, protocolVersion }) => ({
        id,
        name,
        transport,
        status: 'connected',
        serverInfo,
        protocolVersion,
        tools,
      })),
    };
  }

  async function callTool({ serverId, toolName, args }) {
    const entry = active.get(serverId);
    if (!entry) throw new Error(`MCP server "${serverId}" is not connected.`);
    const exists = entry.tools.some((t) => t.name === toolName);
    if (!exists) throw new Error(`Tool "${toolName}" is not available on MCP server "${entry.name}".`);
    const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const result = await entry.session.request('tools/call', { name: toolName, arguments: safeArgs });
    return formatToolResult(result);
  }

  async function readJsonBody(req) {
    const chunks = [];
    let total = 0;
    for await (const c of req) {
      total += c.length;
      if (total > 512 * 1024) throw new Error('Request body too large.');
      chunks.push(c);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  }

  async function handle(req, res, path) {
    const send = (code, data) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'POST') return send(405, { error: 'method not allowed' });

    try {
      if (path === '/mcp/discover') {
        return send(200, await discoverLocalMcpServers(discoverOpts));
      }
      if (path === '/mcp/status') {
        return send(200, status());
      }
      if (path === '/mcp/connect') {
        const body = await readJsonBody(req);
        return send(200, await connect(body));
      }
      if (path === '/mcp/disconnect') {
        const body = await readJsonBody(req);
        return send(200, disconnect(String(body?.id ?? '')));
      }
      if (path === '/mcp/call') {
        const body = await readJsonBody(req);
        return send(200, await callTool({
          serverId: String(body?.serverId ?? ''),
          toolName: String(body?.toolName ?? ''),
          args: body?.args,
        }));
      }
      return send(404, { error: 'unknown mcp route' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof McpHttpError) {
        return send(400, {
          error: message,
          code: err.code,
          status: err.status,
          ...(err.resourceMetadataUrl ? { resourceMetadataUrl: err.resourceMetadataUrl } : {}),
        });
      }
      return send(400, { error: message });
    }
  }

  return { connect, disconnect, status, callTool, handle, cleanupAll };
}
