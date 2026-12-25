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
  return {
    ...base,
    label: typeof incoming.label === 'string' && incoming.label.trim() ? incoming.label.trim() : base.label,
    runtime: typeof incoming.runtime === 'string' && incoming.runtime.trim() ? incoming.runtime.trim() : base.runtime,
    status,
    detail: typeof incoming.detail === 'string' && incoming.detail.trim() ? incoming.detail.trim() : base.detail,
  };
}

/** Fetches probe statuses for local subscription runtimes (Antigravity, Codex, Claude Code). */
export async function fetchHostAccounts(): Promise<{ ok: boolean; accounts: HostAccountSlot[] }> {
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
    return { ok: true, accounts: WAVE2_ACCOUNT_SLOTS.map((base) => mergeSlot(base, byId.get(base.id))) };
  } catch {
    return { ok: false, accounts: cloneDefaultSlots() };
  }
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
    return { ok: Boolean(body.ok), account };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, account: { ...base, detail } };
  }
}

/** Returns the chat-only model entry for a local host account (tools: false, vision: false, unpriced). */
export function listHostAccountModels(id: HostAccountId): LlmModel[] {
  const slot = findSlot(id);
  if (!slot) return [];
  const modeNote =
    slot.id === 'codex'
      ? 'read-only file sandbox (no writes, no app tools or image analysis)'
      : 'chat-only mode (no app tools, MCP, or image analysis)';
  return [
    {
      id: `host:${slot.id}`,
      name: `${slot.label} (Local account)`,
      tools: false,
      vision: false,
      description: `Chat & creative direction via ${slot.label} — ${modeNote}; uses your CLI's active sign-in.`,
    },
  ];
}

/** Streams a chat turn through the local host account bridge, returning an OpenAI-compatible SSE Response. */
export async function chatHostAccount(
  id: HostAccountId,
  payload: { system?: string; messages: LlmMessage[] },
  signal?: AbortSignal,
): Promise<Response> {
  if (!findSlot(id)) {
    throw new Error(`Unknown host account: ${String(id)}`);
  }
  return fetch('/x/store/accounts/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
    body: JSON.stringify({
      id,
      ...(payload.system !== undefined ? { system: payload.system } : {}),
      messages: payload.messages,
    }),
    signal,
  });
}
