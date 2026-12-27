// Passive discovery of local MCP server configurations (Claude, Cursor, Antigravity, Codex, Workspace).
// Strictly read-only: NEVER spawns processes, NEVER opens network connections, and NEVER returns env/header/query secret values to the browser.
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_CONFIG_BYTES = 512 * 1024;
const SENSITIVE_FLAG_RE = /(?:key|token|secret|pass|pwd|auth|cred|bearer|cookie|session)/i;
const SENSITIVE_NEXT_FLAG = new Set([
  '-k', '-H', '-e', '--header', '--env', '--api-key', '--apikey', '--token',
  '--access-token', '--auth-token', '--secret', '--password', '--pass', '--auth', '--bearer',
]);
const SECRET_VALUE_RE = /^(?:sk-|sk_live_|sk_test_|ghp_|gho_|github_pat_|glpat-|hf_|nvapi-|fal_|AKIA[0-9A-Z]{16}|xox[baprs]-|AIza|ya29\.|eyJ[A-Za-z0-9_-]{16,}|(?:Bearer|Basic)\s+)/i;
const INLINE_AUTH_RE = /\b(Bearer|Basic)\s+\S+/gi;

function slugify(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'server';
}

function shortHash(raw) {
  return createHash('sha256').update(String(raw)).digest('hex').slice(0, 6);
}

function parseCleanUrls(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.username = '';
    u.password = '';
    const fullUrl = u.href;
    const pub = new URL(fullUrl);
    pub.search = '';
    pub.hash = '';
    return { publicUrl: pub.href, fullUrl };
  } catch {
    return null;
  }
}

function redactInlineUrls(text) {
  // Redact scheme://user[:pass]@host..., scheme://host/path?query..., scheme://host/path#fragment..., and inline Bearer/Basic tokens.
  let out = text.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/gi, '$1[REDACTED]@');
  out = out.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#]+)\?[^\s#]*/gi, '$1?[REDACTED]');
  out = out.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s#]+)#[^\s]*/gi, '$1#[REDACTED]');
  out = out.replace(INLINE_AUTH_RE, '$1 [REDACTED]');
  return out;
}

/** Heuristically redacts likely secret values from CLI arguments before exposing them to the browser/UI. */
export function redactArgs(args) {
  if (!Array.isArray(args)) return [];
  const out = [];
  let redactNext = false;
  for (const raw of args) {
    const arg = String(raw);
    if (redactNext) {
      redactNext = false;
      const eq = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(arg);
      out.push(eq ? `${eq[1]}=[REDACTED]` : '[REDACTED]');
      continue;
    }
    if (SENSITIVE_NEXT_FLAG.has(arg) || (/^--?[A-Za-z0-9_-]+$/.test(arg) && SENSITIVE_FLAG_RE.test(arg))) {
      out.push(arg);
      redactNext = true;
      continue;
    }
    const kv = /^(--?[A-Za-z0-9_-]+)=(.+)$/.exec(arg);
    if (kv) {
      const [, flag, val] = kv;
      if (SENSITIVE_NEXT_FLAG.has(flag) || SENSITIVE_FLAG_RE.test(flag)) {
        const innerEnv = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(val);
        out.push(innerEnv ? `${flag}=${innerEnv[1]}=[REDACTED]` : `${flag}=[REDACTED]`);
        continue;
      }
      if (SECRET_VALUE_RE.test(val)) {
        out.push(`${flag}=[REDACTED]`);
        continue;
      }
      const redactedVal = redactInlineUrls(val);
      out.push(redactedVal !== val ? `${flag}=${redactedVal}` : arg);
      continue;
    }
    const envKv = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(arg);
    if (envKv && (SENSITIVE_FLAG_RE.test(envKv[1]) || SECRET_VALUE_RE.test(envKv[2]))) {
      out.push(`${envKv[1]}=[REDACTED]`);
      continue;
    }
    if (SECRET_VALUE_RE.test(arg)) {
      out.push('[REDACTED]');
      continue;
    }
    out.push(redactInlineUrls(arg));
  }
  return out;
}

function hashStdioConfig(command, args, env) {
  const sortedEnv = Object.entries(env ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256')
    .update(JSON.stringify({ transport: 'stdio', command, args, env: sortedEnv }))
    .digest('hex');
}

function hashHttpConfig(fullUrl, headers) {
  const sortedHeaders = Object.entries(headers ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256')
    .update(JSON.stringify({ transport: 'http', url: fullUrl, headers: sortedHeaders }))
    .digest('hex');
}

/** Strips TOML `#` comments outside quoted strings. */
function stripTomlComment(line) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) { escaped = false; continue; }
    if (inDouble && ch === '\\') { escaped = true; continue; }
    if (!inSingle && ch === '"') { inDouble = !inDouble; continue; }
    if (!inDouble && ch === "'") { inSingle = !inSingle; continue; }
    if (!inSingle && !inDouble && ch === '#') return line.slice(0, i).trim();
  }
  return line.trim();
}

function parseTomlStringToken(raw) {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1);
  }
  return null;
}

function parseTomlStringArray(raw) {
  const inner = raw.trim();
  if (!inner.startsWith('[') || !inner.endsWith(']')) return null;
  const body = inner.slice(1, -1);
  const items = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i])) i++;
    if (i >= body.length) break;
    const quote = body[i];
    if (quote !== '"' && quote !== "'") return null;
    let j = i + 1;
    let escaped = false;
    while (j < body.length) {
      const ch = body[j];
      if (escaped) { escaped = false; j++; continue; }
      if (quote === '"' && ch === '\\') { escaped = true; j++; continue; }
      if (ch === quote) break;
      j++;
    }
    if (j >= body.length) return null;
    const parsed = parseTomlStringToken(body.slice(i, j + 1));
    if (parsed === null) return null;
    items.push(parsed);
    i = j + 1;
  }
  return items;
}

/** Parses `[mcp_servers.<name>]`, `.env`, and `.http_headers` sections in `~/.codex/config.toml` (supports quoted names, `#` in strings, multiline arrays). */
export function parseCodexTomlMcp(text) {
  const out = {};
  if (typeof text !== 'string' || !text.includes('mcp_servers')) return out;
  const lines = text.split(/\r?\n/);
  let current = null;
  let subtable = null;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = stripTomlComment(lines[idx]);
    if (!line) continue;
    const sec = /^\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\.(env|http_headers))?\]$/.exec(line);
    if (sec) {
      current = sec[1] ?? sec[2] ?? sec[3];
      subtable = sec[4] ?? null;
      out[current] = out[current] ?? {};
      if (subtable === 'env') out[current].env = out[current].env ?? {};
      if (subtable === 'http_headers') out[current].headers = out[current].headers ?? {};
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      subtable = null;
      continue;
    }
    if (!current) continue;
    const kv = /^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const key = kv[1] ?? kv[2] ?? kv[3];
    let valRaw = kv[4].trim();
    if (!subtable && key === 'args' && valRaw.startsWith('[') && !valRaw.endsWith(']')) {
      while (idx + 1 < lines.length && !valRaw.endsWith(']')) {
        idx++;
        const nextPart = stripTomlComment(lines[idx]);
        if (nextPart) valRaw += ` ${nextPart}`;
      }
    }
    if (subtable === 'env') {
      const val = parseTomlStringToken(valRaw);
      if (val !== null) out[current].env[key] = val;
      continue;
    }
    if (subtable === 'http_headers') {
      const val = parseTomlStringToken(valRaw);
      if (val !== null) out[current].headers[key] = val;
      continue;
    }
    if (key === 'command' || key === 'url') {
      const val = parseTomlStringToken(valRaw);
      if (val !== null) out[current][key] = val;
    } else if (key === 'args') {
      const arr = parseTomlStringArray(valRaw);
      if (arr) out[current].args = arr;
    }
  }
  return out;
}

function normalizeEntry(name, raw, source, sourceLabel) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.disabled === true || raw.enabled === false) return null;

  const id = `mcp_${source}_${slugify(name)}_${shortHash(`${sourceLabel}:${name}`)}`;
  const rawUrl = raw.url ?? raw.serverUrl ?? raw.httpUrl;
  const rawHeaders = raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers) ? raw.headers : null;
  const headers = rawHeaders ? Object.fromEntries(Object.entries(rawHeaders).filter(([, v]) => typeof v === 'string')) : {};
  const headerNames = Object.keys(headers);

  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    const urls = parseCleanUrls(rawUrl);
    if (!urls) return null;
    return {
      publicInfo: {
        id,
        name: String(name),
        transport: 'http',
        source,
        sourceLabel,
        url: urls.publicUrl,
        configHash: hashHttpConfig(urls.fullUrl, headers),
        ...(headerNames.length ? { headerNames } : {}),
      },
      secrets: {
        url: urls.fullUrl,
        args: [],
        headers,
        env: {},
      },
    };
  }

  if (typeof raw.command === 'string' && raw.command.trim()) {
    const command = raw.command.trim();
    const args = Array.isArray(raw.args) ? raw.args.filter((a) => typeof a === 'string').slice(0, 64) : [];
    const rawEnv = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env) ? raw.env : null;
    const env = rawEnv ? Object.fromEntries(Object.entries(rawEnv).filter(([, v]) => typeof v === 'string')) : {};
    const envKeys = Object.keys(env);
    return {
      publicInfo: {
        id,
        name: String(name),
        transport: 'stdio',
        source,
        sourceLabel,
        command,
        args: redactArgs(args),
        configHash: hashStdioConfig(command, args, env),
        ...(envKeys.length ? { envKeys } : {}),
      },
      secrets: {
        url: '',
        args,
        headers: {},
        env,
      },
    };
  }

  return null;
}

function candidateFiles(homeDir, workspaceRoot) {
  const list = [];
  if (homeDir) {
    list.push(
      { file: join(homeDir, '.claude.json'), source: 'claude', label: '~/.claude.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.claude', 'settings.json'), source: 'claude', label: '~/.claude/settings.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.cursor', 'mcp.json'), source: 'cursor', label: '~/.cursor/mcp.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'), source: 'antigravity', label: '~/.gemini/antigravity/mcp_config.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.gemini', 'settings.json'), source: 'antigravity', label: '~/.gemini/settings.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.codex', 'mcp.json'), source: 'codex', label: '~/.codex/mcp.json', format: 'json', noSymlink: false },
      { file: join(homeDir, '.codex', 'config.toml'), source: 'codex', label: '~/.codex/config.toml', format: 'toml', noSymlink: false },
    );
  }
  if (workspaceRoot) {
    list.push({ file: join(workspaceRoot, '.mcp.json'), source: 'workspace', label: '.mcp.json', format: 'json', noSymlink: true });
  }
  return list;
}

async function scanAll({ homeDir = homedir(), workspaceRoot = '' } = {}) {
  const seen = new Map();
  for (const item of candidateFiles(homeDir, workspaceRoot)) {
    if (item.noSymlink) {
      const st = await lstat(item.file).catch(() => null);
      if (!st || st.isSymbolicLink() || !st.isFile()) continue;
    }
    const raw = await readFile(item.file, 'utf8').catch(() => null);
    if (!raw || raw.length > MAX_CONFIG_BYTES) continue;
    let serversObj = null;
    if (item.format === 'toml') {
      serversObj = parseCodexTomlMcp(raw);
    } else {
      try {
        const parsed = JSON.parse(raw);
        const candidate = parsed?.mcpServers ?? parsed?.mcp?.servers;
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          serversObj = candidate;
        }
      } catch {
        continue;
      }
    }
    if (!serversObj) continue;
    for (const [name, cfg] of Object.entries(serversObj)) {
      const normalized = normalizeEntry(name, cfg, item.source, item.label);
      if (!normalized) continue;
      if (!seen.has(normalized.publicInfo.id)) {
        seen.set(normalized.publicInfo.id, normalized);
      }
    }
  }
  return seen;
}

/**
 * Passively discovers local MCP servers from known config files.
 * Never executes any command and never returns env/header/query secret values.
 */
export async function discoverLocalMcpServers(opts = {}) {
  const map = await scanAll(opts);
  return { servers: [...map.values()].map((entry) => entry.publicInfo) };
}

/**
 * Server-side only: resolves the original config + secret env/headers/args/url for a discovered server id
 * after the user explicitly consents to connect it.
 */
export async function resolveDiscoveredMcpConfig(serverId, opts = {}) {
  if (typeof serverId !== 'string' || !serverId.startsWith('mcp_')) return null;
  const map = await scanAll(opts);
  return map.get(serverId) ?? null;
}
