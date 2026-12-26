// Server-side MCP bridge with explicit consent, passive discovery, Streamable HTTP + stdio transports, and strict bounds.
import { spawn, execFile } from 'node:child_process';
import { lookup as dnsLookup } from 'node:dns/promises';
import { discoverLocalMcpServers, resolveDiscoveredMcpConfig } from './mcp-discover.js';

const MAX_ACTIVE_SERVERS = 4;
const MAX_TOOLS_PER_SERVER = 64;
const MAX_OUTPUT_CHARS = 32_000;
const MAX_LINE_BYTES = 2 * 1024 * 1024;
const RPC_TIMEOUT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const BASE_ENV_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'TMP', 'TEMP', 'TERM', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'SYSTEMROOT', 'COMSPEC'];

function isPrivateOrReservedIp(ip) {
  const h = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === '0.0.0.0' || h === '::' || h === '::1') return true;
  if (h.startsWith('::ffff:')) return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m100 = /^100\.(\d+)\./.exec(h);
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true;
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(h)) return true;
  return false;
}

function isPrivateOrReservedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h.endsWith('.local')) return true;
  return isPrivateOrReservedIp(h);
}

/** Validates an MCP HTTP(S) URL: loopback allows http(s), remote requires https and rejects private/LAN/metadata hosts. */
export function validateMcpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'MCP server URL is required.' };
  let u;
  try { u = new URL(raw.trim()); } catch { return { ok: false, error: 'Invalid MCP server URL.' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'MCP URL must use http:// or https://.' };
  }
  if (u.username || u.password) {
    return { ok: false, error: 'MCP URL must not contain embedded credentials.' };
  }
  const host = u.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return { ok: true, url: u.href, loopback: true };
  if (u.protocol !== 'https:') {
    return { ok: false, error: 'Remote MCP servers must use https:// (http:// is allowed only on localhost/127.0.0.1).' };
  }
  if (isPrivateOrReservedHost(host)) {
    return { ok: false, error: 'Private, link-local, or reserved host addresses are not allowed.' };
  }
  return { ok: true, url: u.href, loopback: false };
}

async function assertRemoteDnsSafe(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return;
  const records = await dnsLookup(host, { all: true }).catch(() => null);
  if (!records || !records.length) throw new Error(`Could not resolve MCP host "${host}".`);
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('MCP host resolves to a private, loopback, or reserved address.');
    }
  }
}

async function readBoundedText(res, maxBytes = MAX_LINE_BYTES) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('MCP HTTP response exceeded size limit.');
    return text;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('MCP HTTP response exceeded size limit.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

function safeChildEnv(extraEnv = {}) {
  const env = {};
  for (const k of BASE_ENV_KEYS) {
    if (typeof process.env[k] === 'string') env[k] = process.env[k];
  }
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (typeof k === 'string' && typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        env[k] = v;
      }
    }
  }
  return env;
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  const pid = child.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    try { execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => undefined); } catch { /* ignore */ }
    return;
  }
  try { process.kill(-pid, 'SIGTERM'); } catch {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
  }
  const killer = setTimeout(() => {
    try { process.kill(-pid, 'SIGKILL'); } catch {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }
  }, 1500);
  killer.unref?.();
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
    const description = typeof t.description === 'string' ? t.description.trim().slice(0, 500) : '';
    const inputSchema = t.inputSchema && typeof t.inputSchema === 'object' && !Array.isArray(t.inputSchema)
      ? t.inputSchema
      : { type: 'object', properties: {} };
    out.push({ name, description, inputSchema });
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

function parseSseJsonRpc(bodyText, expectId) {
  let fallback = null;
  for (const block of bodyText.split(/\r?\n\r?\n/)) {
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) continue;
    try {
      const msg = JSON.parse(dataLines.join('\n'));
      if (msg && typeof msg === 'object') {
        if (expectId !== undefined && msg.id === expectId) return msg;
        if ('result' in msg || 'error' in msg) fallback = msg;
      }
    } catch { /* skip non-JSON event */ }
  }
  return fallback;
}

function createHttpSession(url, headers = {}) {
  let nextId = 1;
  let sessionId = null;
  const inflight = new Set();

  async function request(method, params, isNotification = false) {
    await assertRemoteDnsSafe(url);
    const id = isNotification ? undefined : nextId++;
    const payload = isNotification
      ? { jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) }
      : { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };
    const reqHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    };
    const ctrl = new AbortController();
    inflight.add(ctrl);
    const timer = setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        throw new Error('MCP server returned a redirect, which is blocked for security.');
      }
      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionId = sid;
      if (isNotification) return null;
      const text = await readBoundedText(res);
      if (!res.ok) {
        throw new Error(`MCP HTTP ${res.status}: ${text.slice(0, 240) || res.statusText}`);
      }
      const ct = (res.headers.get('content-type') ?? '').toLowerCase();
      const msg = ct.includes('text/event-stream') ? parseSseJsonRpc(text, id) : JSON.parse(text);
      if (!msg || typeof msg !== 'object') throw new Error('Invalid JSON-RPC response from MCP server.');
      if (msg.error) throw new Error(msg.error.message || `MCP error ${msg.error.code ?? ''}`.trim());
      return msg.result;
    } finally {
      clearTimeout(timer);
      inflight.delete(ctrl);
    }
  }

  return {
    request,
    close() {
      sessionId = null;
      for (const ctrl of inflight) ctrl.abort();
      inflight.clear();
    },
  };
}

function createStdioSession(command, args = [], extraEnv = {}, onExit = undefined) {
  const child = spawn(command, args, {
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    env: safeChildEnv(extraEnv),
  });

  let nextId = 1;
  let closed = false;
  let buf = '';
  const pending = new Map();

  const rejectAll = (err) => {
    closed = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    pending.clear();
  };

  child.stdin?.on('error', () => undefined);
  child.on('error', (err) => {
    rejectAll(new Error(`Failed to start MCP server: ${err.message}`));
    onExit?.();
  });
  child.on('exit', (code, signal) => {
    rejectAll(new Error(`MCP server exited (${signal ?? code ?? 'closed'})`));
    onExit?.();
  });

  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk) => {
    buf += chunk;
    if (buf.length > MAX_LINE_BYTES) {
      killProcessTree(child);
      rejectAll(new Error('MCP server output exceeded size limit.'));
      return;
    }
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg && typeof msg === 'object' && msg.id !== undefined && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message || `MCP error ${msg.error.code ?? ''}`.trim()));
        else entry.resolve(msg.result);
      }
    }
  });

  child.stderr?.on('data', () => undefined);

  function request(method, params, isNotification = false) {
    if (closed || !child.stdin?.writable) {
      return Promise.reject(new Error('MCP server process is not running.'));
    }
    if (isNotification) {
      const line = JSON.stringify({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) });
      child.stdin.write(`${line}\n`);
      return Promise.resolve(null);
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${RPC_TIMEOUT_MS / 1000}s.`));
      }, RPC_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      const line = JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) });
      child.stdin.write(`${line}\n`);
    });
  }

  return {
    request,
    close() {
      rejectAll(new Error('MCP server disconnected.'));
      killProcessTree(child);
    },
  };
}

/** Creates an in-memory MCP bridge bound to a workspace root. */
export function createMcpBridge({ workspaceRoot = '', homeDir = undefined } = {}) {
  /** @type {Map<string, { id: string, name: string, transport: 'http' | 'stdio', session: { request: Function, close: Function }, tools: Array<{ name: string, description: string, inputSchema: object }>, serverInfo: object | null }>} */
  const active = new Map();
  /** @type {Map<string, { session: { close: Function }, aborted: boolean }>} */
  const connecting = new Map();

  const cleanupAll = () => {
    for (const entry of connecting.values()) {
      entry.aborted = true;
      try { entry.session.close(); } catch { /* ignore */ }
    }
    connecting.clear();
    for (const entry of active.values()) {
      try { entry.session.close(); } catch { /* ignore */ }
    }
    active.clear();
  };
  process.once('exit', cleanupAll);

  const discoverOpts = { workspaceRoot, ...(homeDir ? { homeDir } : {}) };

  async function connect(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid MCP connect payload.');
    if (payload.consent !== true) throw new Error('Explicit user consent is required to connect an MCP server.');
    const id = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim().slice(0, 80) : '';
    if (!id) throw new Error('MCP server id is required.');

    if (!active.has(id) && active.size + connecting.size >= MAX_ACTIVE_SERVERS) {
      throw new Error(`Maximum of ${MAX_ACTIVE_SERVERS} active MCP servers reached. Disconnect one first.`);
    }

    // Stop any previous active or in-flight session for this id.
    disconnect(id);

    const discovered = id.startsWith('mcp_') ? await resolveDiscoveredMcpConfig(id, discoverOpts) : null;
    const transport = discovered ? discovered.publicInfo.transport : payload.transport;
    const name = typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim().slice(0, 80)
      : (discovered?.publicInfo.name ?? id);

    let session;
    if (transport === 'http') {
      const targetUrl = discovered ? (discovered.secrets.url || discovered.publicInfo.url) : payload.url;
      const check = validateMcpUrl(targetUrl);
      if (!check.ok) throw new Error(check.error);
      const headers = { ...(discovered?.secrets.headers ?? {}) };
      if (typeof payload.authHeader === 'string' && payload.authHeader.trim()) {
        const rawAuth = payload.authHeader.trim();
        headers.Authorization = rawAuth.startsWith('Bearer ') || rawAuth.startsWith('Basic ') ? rawAuth : `Bearer ${rawAuth}`;
      }
      session = createHttpSession(check.url, headers);
    } else if (transport === 'stdio') {
      // Security: stdio commands can ONLY come from a passively discovered local MCP config file, never arbitrary HTTP bodies.
      if (!discovered || discovered.publicInfo.transport !== 'stdio') {
        throw new Error('Local stdio MCP servers must be discovered from a local MCP config file before connecting.');
      }
      session = createStdioSession(
        discovered.publicInfo.command,
        discovered.publicInfo.args,
        discovered.secrets.env ?? {},
        () => {
          if (active.get(id)?.session === session) active.delete(id);
        },
      );
    } else {
      throw new Error('Unsupported MCP transport (expected "http" or "stdio").');
    }

    const token = { session, aborted: false };
    connecting.set(id, token);

    try {
      const initRes = await session.request('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'open-gen-studio', version: '0.6.0' },
      });
      if (token.aborted) throw new Error('MCP connection was stopped.');
      await session.request('notifications/initialized', undefined, true).catch(() => undefined);
      const toolsRes = await session.request('tools/list', {});
      if (token.aborted) throw new Error('MCP connection was stopped.');
      const tools = normalizeTools(toolsRes?.tools);
      const serverInfo = initRes?.serverInfo && typeof initRes.serverInfo === 'object' ? initRes.serverInfo : null;
      connecting.delete(id);
      active.set(id, { id, name, transport, session, tools, serverInfo });
      return { id, name, transport, status: 'connected', serverInfo, tools };
    } catch (err) {
      if (connecting.get(id) === token) connecting.delete(id);
      session.close();
      throw err;
    }
  }

  function disconnect(serverId) {
    let disconnected = false;
    const inflight = connecting.get(serverId);
    if (inflight) {
      inflight.aborted = true;
      inflight.session.close();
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
      servers: [...active.values()].map(({ id, name, transport, tools, serverInfo }) => ({
        id,
        name,
        transport,
        status: 'connected',
        serverInfo,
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
      return send(400, { error: message });
    }
  }

  return { connect, disconnect, status, callTool, handle, cleanupAll };
}
