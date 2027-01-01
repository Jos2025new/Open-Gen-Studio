// Shared runtime diagnostics (TP1 /x/capabilities and TP2 /x/diag) for the Node host.
// Zero secrets, bounded in-memory ring buffer (20 events), near-zero idle cost.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let HERE;
try {
  HERE = dirname(fileURLToPath(import.meta.url));
} catch {
  HERE = resolve(process.cwd(), 'server');
}
const POLICY_PATH = join(HERE, '..', 'shared', 'host-policy.json');
const POLICY_RAW = readFileSync(POLICY_PATH, 'utf8');

export const HOST_POLICY = JSON.parse(POLICY_RAW);
export const POLICY_HASH = createHash('sha256').update(POLICY_RAW).digest('hex').slice(0, 12);

const MAX_RECENT_EVENTS = 20;
const startedAt = Date.now();
let hostReadyMs = 0;

const counters = {
  proxyOk: 0,
  proxyErr: 0,
  mediaOk: 0,
  mediaErr: 0,
};

/** @type {Array<{ ts: string; op: string; kind: string; code: string; status?: number; ms?: number }>} */
const recentEvents = [];

export function markHostReady(ms) {
  if (Number.isFinite(ms) && ms >= 0) hostReadyMs = Math.round(ms);
}

/** Records a bounded, secret-free diagnostic event into the in-memory ring buffer. */
export function recordDiagEvent({ op, kind, code, status, ms }) {
  if (op === 'proxy') {
    if (kind === 'ok') counters.proxyOk++;
    else counters.proxyErr++;
  } else if (op === 'media') {
    if (kind === 'ok') counters.mediaOk++;
    else counters.mediaErr++;
  }
  if (kind === 'ok') return;
  recentEvents.push({
    ts: new Date().toISOString(),
    op: String(op ?? 'host').slice(0, 24),
    kind: String(kind ?? 'error').slice(0, 24),
    code: String(code ?? 'unknown').slice(0, 64),
    ...(typeof status === 'number' ? { status } : {}),
    ...(typeof ms === 'number' ? { ms: Math.round(ms) } : {}),
  });
  if (recentEvents.length > MAX_RECENT_EVENTS) recentEvents.shift();
}

export function capabilitiesPayload(overrides = {}) {
  return {
    host: 'node',
    platform: process.platform,
    policyHash: POLICY_HASH,
    hostReadyMs,
    flags: {
      proxy: true,
      keys: true,
      mediaRelay: true,
      sqlite: true,
      webResearch: true,
      mcpStdio: true,
      hostAccounts: true,
      colorIo: true,
      heavyWasm: true,
      ...overrides,
    },
  };
}

export function diagPayload() {
  return {
    host: 'node',
    uptimeMs: Date.now() - startedAt,
    rssBytes: process.memoryUsage().rss,
    policyHash: POLICY_HASH,
    counters: { ...counters },
    recentEvents: [...recentEvents],
  };
}
