// Passive discovery of local MCP server configurations (Claude, Cursor, Antigravity, Codex, Workspace).
// Strictly read-only: NEVER spawns processes, NEVER opens network connections, and NEVER returns env/header/query/arg secret values to the browser.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_CONFIG_BYTES = 512 * 1024;
const SENSITIVE_FLAG_RE = /(?:key|token|secret|pass|pwd|auth|cred|bearer|cookie|session)/i;
const SENSITIVE_NEXT_FLAG = new Set([
  '-k', '-H', '-e', '--header', '--env', '--api-key', '--apikey', '--token',
  '--access-token', '--auth-token', '--secret', '--password', '--pass', '--auth', '--bearer',
]);
const SECRET_VALUE_RE = /^(?:sk-|ghp_|gho_|github_pat_|nvapi-|xox[baprs]-|AIza|ya29\.|eyJ[A-Za-z0-9_-]{16,}|Bearer\s+)/;

function slugify(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'server';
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

/** Redacts likely secret values from CLI arguments before exposing them to the browser/UI. */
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
    if (kv && SENSITIVE_FLAG_RE.test(kv[1])) {
      out.push(`${kv[1]}=[REDACTED]`);
      continue;
    }
    const envKv = /^([A-Za-z_][A-Za-z0-9_]*)=(.+)$/.exec(arg);
    if (envKv && SENSITIVE_FLAG_RE.test(envKv[1])) {
      out.push(`${envKv[1]}=[REDACTED]`);
      continue;
    }
    if (SECRET_VALUE_RE.test(arg) || /^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i.test(arg)) {
      out.push('[REDACTED]');
      continue;
    }
    if (/^https?:\/\/\S+\?\S+/i.test(arg)) {
      try {
        const u = new URL(arg);
        u.username = '';
        u.password = '';
        u.search = '';
        u.hash = '';
        out.push(`${u.href}?[REDACTED]`);
        continue;
      } catch { /* fall through */ }
    }
    out.push(arg);
  }
  return out;
}

function hashStdioConfig(command, args, env) {
  const sortedEnv = Object.entries(env ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256')
    .update(JSON.stringify({ command, args, env: sortedEnv }))
    .digest('hex');
}

/** Minimal safe parser for `[mcp_servers.<name>]`, `.env`, and `.http_headers` sections in `~/.codex/config.toml`. */
export function parseCodexTomlMcp(text) {
  const out = {};
  if (typeof text !== 'string' || !text.includes('mcp_servers')) return out;
  let current = null;
  let subtable = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sec = /^\[mcp_servers\.([A-Za-z0-9_-]+)(?:\.(env|http_headers))?\]$/.exec(line);
    if (sec) {
      current = sec[1];
      subtable = sec[2] ?? null;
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
    const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const valRaw = kv[2].replace(/\s+#.*$/, '').trim();
    const strMatch = /^["'](.*)["']$/.exec(valRaw);
    if (subtable === 'env' && strMatch) {
      out[current].env[key] = strMatch[1];
      continue;
    }
    if (subtable === 'http_headers' && strMatch) {
      out[current].headers[key] = strMatch[1];
      continue;
    }
    if (!subtable) {
      if ((key === 'command' || key === 'url') && strMatch) {
        out[current][key] = strMatch[1];
      } else if (key === 'args' && valRaw.startsWith('[') && valRaw.endsWith(']')) {
        try {
          const arr = JSON.parse(valRaw.replace(/'/g, '"'));
          if (Array.isArray(arr)) out[current].args = arr.filter((x) => typeof x === 'string');
        } catch { /* ignore malformed inline array */ }
      }
    }
  }
  return out;
}

function normalizeEntry(name, raw, source, sourceLabel) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.disabled === true || raw.enabled === false) return null;

  const id = `mcp_${source}_${slugify(name)}`;
  const rawUrl = raw.url ?? raw.serverUrl ?? raw.httpUrl;
  const rawHeaders = raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers) ? raw.headers : null;
  const headerNames = rawHeaders ? Object.keys(rawHeaders).filter((k) => typeof k === 'string') : [];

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
        ...(headerNames.length ? { headerNames } : {}),
      },
      secrets: {
        url: urls.fullUrl,
        args: [],
        headers: rawHeaders ? Object.fromEntries(Object.entries(rawHeaders).filter(([, v]) => typeof v === 'string')) : {},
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
      { file: join(homeDir, '.claude.json'), source: 'claude', label: '~/.claude.json', format: 'json' },
      { file: join(homeDir, '.claude', 'settings.json'), source: 'claude', label: '~/.claude/settings.json', format: 'json' },
      { file: join(homeDir, '.cursor', 'mcp.json'), source: 'cursor', label: '~/.cursor/mcp.json', format: 'json' },
      { file: join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'), source: 'antigravity', label: '~/.gemini/antigravity/mcp_config.json', format: 'json' },
      { file: join(homeDir, '.gemini', 'settings.json'), source: 'antigravity', label: '~/.gemini/settings.json', format: 'json' },
      { file: join(homeDir, '.codex', 'mcp.json'), source: 'codex', label: '~/.codex/mcp.json', format: 'json' },
      { file: join(homeDir, '.codex', 'config.toml'), source: 'codex', label: '~/.codex/config.toml', format: 'toml' },
    );
  }
  if (workspaceRoot) {
    list.push({ file: join(workspaceRoot, '.mcp.json'), source: 'workspace', label: '.mcp.json', format: 'json' });
  }
  return list;
}

async function scanAll({ homeDir = homedir(), workspaceRoot = '' } = {}) {
  const seen = new Map();
  for (const item of candidateFiles(homeDir, workspaceRoot)) {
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
 * Never executes any command and never returns env/header/query/arg secret values.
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
