import { LOCAL_WRITE } from '../../lib/disk';
import { extractErrorMessage } from '../../lib/http';
import {
  WAVE2_ACCOUNT_SLOTS,
  type AccountStatus,
  type HostAccountId,
  type HostAccountSlot,
} from '../accessTypes';
import type { LlmMessage } from '../types';
import type { LlmModel } from './llm';

const VALID_STATUSES = new Set<AccountStatus>([
  'available',
  'connected',
  'expired',
  'not_detected',
  'login_required',
]);

function cloneDefaultSlots(): HostAccountSlot[] {
  return WAVE2_ACCOUNT_SLOTS.map((slot) => ({ ...slot }));
}

function findSlot(id: HostAccountId): HostAccountSlot | undefined {
  return WAVE2_ACCOUNT_SLOTS.find((slot) => slot.id === id);
}

function mergeSlot(base: HostAccountSlot, incoming?: Partial<HostAccountSlot> | null): HostAccountSlot {
  if (!incoming || typeof incoming !== 'object') return { ...base };
  const status = typeof incoming.status === 'string' && VALID_STATUSES.has(incoming.status as AccountStatus)
    ? (incoming.status as AccountStatus)
    : base.status;
  const models = Array.isArray(incoming.models)
    ? incoming.models.filter((m): m is { slug: string; name: string } => Boolean(m && typeof m.slug === 'string' && typeof m.name === 'string'))
    : undefined;
  return {
    ...base,
    label: typeof incoming.label === 'string' && incoming.label.trim() ? incoming.label.trim() : base.label,
    runtime: typeof incoming.runtime === 'string' && incoming.runtime.trim() ? incoming.runtime.trim() : base.runtime,
    status,
    detail: typeof incoming.detail === 'string' && incoming.detail.trim() ? incoming.detail.trim() : base.detail,
    ...(models?.length ? { models } : {}),
  };
}

const PROBE_CACHE_TTL_MS = 60_000;
let cachedProbe: { at: number; ok: boolean; accounts: HostAccountSlot[] } | null = null;
let inflightProbe: Promise<{ ok: boolean; accounts: HostAccountSlot[] }> | null = null;

/** Returns the last successful host-account probe if fresh, or null before the first probe. */
export function getCachedHostAccounts(): HostAccountSlot[] | null {
  return cachedProbe && Date.now() - cachedProbe.at < PROBE_CACHE_TTL_MS ? cachedProbe.accounts : null;
}

/** Clears cached host-account probe state (used in test isolation). */
export function resetHostAccountsCache(): void {
  cachedProbe = null;
  inflightProbe = null;
}

const SLOT_ORDER_RANK: Record<AccountStatus, number> = {
  connected: 1,
  available: 1,
  login_required: 2,
  expired: 2,
  not_detected: 3,
};

/** Orders host subscription slots: active account first, then detected, then sign-in/expired, then not installed. */
export function sortHostAccountSlots(
  slots: readonly HostAccountSlot[],
  activeId?: string,
  isHostActive = false,
): HostAccountSlot[] {
  const rank = (slot: HostAccountSlot) =>
    isHostActive && activeId === slot.id ? 0 : (SLOT_ORDER_RANK[slot.status] ?? 3);
  return [...slots].sort((a, b) => rank(a) - rank(b));
}

/** Fetches probe statuses for local subscription runtimes (Antigravity, Codex, Claude Code). */
export async function fetchHostAccounts(opts?: { preferCache?: boolean }): Promise<{ ok: boolean; accounts: HostAccountSlot[] }> {
  if (opts?.preferCache && cachedProbe && Date.now() - cachedProbe.at < PROBE_CACHE_TTL_MS) {
    return { ok: cachedProbe.ok, accounts: cachedProbe.accounts };
  }
  if (opts?.preferCache && inflightProbe) return inflightProbe;
  const run = (async () => {
    try {
      const res = await fetch('/x/store/accounts/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
        body: '{}',
        cache: 'no-store',
      });
      if (!res.ok) return { ok: false, accounts: cloneDefaultSlots() };
      const data = (await res.json()) as { accounts?: Array<Partial<HostAccountSlot>> } | null;
      if (!data || !Array.isArray(data.accounts)) return { ok: false, accounts: cloneDefaultSlots() };
      const byId = new Map<string, Partial<HostAccountSlot>>();
      for (const item of data.accounts) {
        if (item && typeof item.id === 'string') byId.set(item.id, item);
      }
      const accounts = WAVE2_ACCOUNT_SLOTS.map((base) => mergeSlot(base, byId.get(base.id)));
      cachedProbe = { at: Date.now(), ok: true, accounts };
      return { ok: true, accounts };
    } catch {
      return { ok: false, accounts: cloneDefaultSlots() };
    } finally {
      inflightProbe = null;
    }
  })();
  inflightProbe = run;
  return run;
}

/** Runs an on-demand runtime check for a single local subscription account. */
export async function testHostAccount(
  id: HostAccountId,
): Promise<{ ok: boolean; account: HostAccountSlot }> {
  const base = findSlot(id);
  if (!base) {
    throw new Error(`Unknown host account: ${String(id)}`);
  }
  try {
    const res = await fetch('/x/store/accounts/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
      body: JSON.stringify({ id }),
    });
    const text = await res.text().catch(() => '');
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* plain text error */
    }
    if (!res.ok) {
      const errMsg = extractErrorMessage(parsed, `${res.status} ${res.statusText || 'Account check failed'}`.trim());
      return { ok: false, account: { ...base, detail: errMsg } };
    }
    const body = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      ok?: boolean;
      account?: Partial<HostAccountSlot>;
    };
    const account = mergeSlot(base, body.account);
    if (cachedProbe && body.account) {
      cachedProbe = {
        ...cachedProbe,
        at: Date.now(),
        accounts: cachedProbe.accounts.map((a) => (a.id === id ? account : a)),
      };
    }
    setHostAccountHealth(id, Boolean(body.ok) ? 'ok' : 'error', Boolean(body.ok) ? undefined : account.detail);
    return { ok: Boolean(body.ok), account };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, account: { ...base, detail } };
  }
}

const CLAUDE_CLI_ALIASES: Array<{ slug: string; name: string }> = [
  { slug: 'sonnet', name: 'Claude Code · Sonnet' },
  { slug: 'opus', name: 'Claude Code · Opus' },
  { slug: 'haiku', name: 'Claude Code · Haiku' },
];

/** Returns the full Director model entries for a local host account (default + live discovered CLI models). */
export function listHostAccountModels(id: HostAccountId): LlmModel[] {
  const slot = findSlot(id);
  if (!slot) return [];
  const discovered = cachedProbe?.accounts.find((a) => a.id === id)?.models ?? [];
  const extras = discovered.length
    ? discovered.map((m) => ({ slug: m.slug, name: `${slot.label.split(' ')[0]} · ${m.name}` }))
    : (id === 'claude' ? CLAUDE_CLI_ALIASES : []);
  const baseDesc = `Full Director agent via ${slot.label} (OGS app tools + image analysis; uses your CLI's active sign-in).`;
  const defaultEntry: LlmModel = {
    id: `host:${slot.id}`,
    name: `${slot.label} (Default)`,
    tools: true,
    vision: true,
    description: baseDesc,
  };
  const extraEntries: LlmModel[] = extras.map((m) => ({
    id: `host:${slot.id}/${m.slug}`,
    name: m.name,
    tools: true,
    vision: true,
    description: baseDesc,
  }));
  // When live plan models were discovered (e.g. Codex models_cache.json), list them first so Auto picks a supported model.
  return discovered.length ? [...extraEntries, defaultEntry] : [defaultEntry, ...extraEntries];
}

export type HostAccountHealth = 'unknown' | 'ok' | 'error';

let lastHostHealth: { id?: HostAccountId; state: HostAccountHealth; detail?: string } = { state: 'unknown' };
const healthListeners = new Set<() => void>();

export function getHostAccountHealth(id?: HostAccountId): { state: HostAccountHealth; detail?: string } {
  if (!id || lastHostHealth.id !== id) return { state: 'unknown' };
  return { state: lastHostHealth.state, detail: lastHostHealth.detail };
}

export function setHostAccountHealth(id: HostAccountId | undefined, state: HostAccountHealth, detail?: string): void {
  lastHostHealth = id ? { id, state, detail } : { state: 'unknown' };
  for (const fn of healthListeners) fn();
}

export function subscribeHostAccountHealth(fn: () => void): () => void {
  healthListeners.add(fn);
  return () => { healthListeners.delete(fn); };
}

/** Streams a chat turn through the local host account bridge, returning an OpenAI-compatible SSE Response. */
export async function chatHostAccount(
  id: HostAccountId,
  payload: { model?: string; system?: string; messages: LlmMessage[]; tools?: unknown[] },
  signal?: AbortSignal,
): Promise<Response> {
  if (!findSlot(id)) {
    throw new Error(`Unknown host account: ${String(id)}`);
  }
  const res = await fetch('/x/store/accounts/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
    body: JSON.stringify({
      id,
      ...(payload.model ? { model: payload.model } : {}),
      ...(payload.system !== undefined ? { system: payload.system } : {}),
      messages: payload.messages,
      ...(payload.tools?.length ? { tools: payload.tools } : {}),
    }),
    signal,
  });
  setHostAccountHealth(id, res.ok ? 'ok' : 'error', res.ok ? undefined : `${res.status}`);
  return res;
}
