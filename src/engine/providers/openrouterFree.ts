import type { OpenRouterKeyQuota } from '../accessTypes';
import { saveKey } from '../providerKeys';
import type { LlmProviderId } from '../types';

export type { OpenRouterKeyQuota } from '../accessTypes';

export const OPENROUTER_FREE_ROUTER = 'openrouter/free';
export const OR_PKCE_VERIFIER_KEY = 'ogs:or-pkce-verifier';
const OR_AUTH_URL = 'https://openrouter.ai/auth';
const OR_PKCE_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
export const OR_KEY_URL = 'https://openrouter.ai/api/v1/key';

/** True when a model is free to invoke (local gateway, `:free`, `openrouter/free`, or 0/0 OpenRouter pricing). */
export function isFreeLlmModel(
  provider: LlmProviderId,
  model: { id: string; inputPrice?: number; outputPrice?: number },
): boolean {
  if (provider === 'local_gateway' || provider === 'host_account') return true;
  if (model.id === OPENROUTER_FREE_ROUTER || model.id.endsWith(':free')) return true;
  return provider === 'openrouter' && model.inputPrice === 0 && model.outputPrice === 0;
}

/** Raised when OpenRouter free-only protection blocks a paid model or a silent paid fallback. */
export class FreeOnlyFallbackError extends Error {
  readonly requestedModel: string;
  readonly actualModel?: string;
  constructor(message: string, requestedModel = '', actualModel?: string) {
    super(message);
    this.name = 'FreeOnlyFallbackError';
    this.requestedModel = requestedModel;
    this.actualModel = actualModel;
  }
}

/**
 * Guards OpenRouter requests against paid models or silent fallback to non-`:free` models.
 * Throws `FreeOnlyFallbackError` if `openrouterFreeOnly` is enabled or `requestedModel` is free,
 * and either `requestedModel` or `actualModel` resolves to a paid OpenRouter model.
 */
export function assertNoPaidFallback(opts: {
  provider: LlmProviderId;
  requestedModel: string;
  actualModel?: string;
  openrouterFreeOnly?: boolean;
  modelMeta?: { inputPrice?: number; outputPrice?: number };
}): void {
  if (opts.provider !== 'openrouter') return;
  const requestedIsFree = isFreeLlmModel('openrouter', { id: opts.requestedModel, ...opts.modelMeta });
  const guardActive = Boolean(opts.openrouterFreeOnly) || requestedIsFree;
  if (!guardActive) return;

  if (!requestedIsFree) {
    throw new FreeOnlyFallbackError(
      `OpenRouter free-only mode blocked paid model "${opts.requestedModel}".`,
      opts.requestedModel,
    );
  }

  const actual = opts.actualModel?.trim();
  if (!actual) return;
  const actualMeta = actual === opts.requestedModel ? opts.modelMeta : undefined;
  if (!isFreeLlmModel('openrouter', { id: actual, ...actualMeta })) {
    throw new FreeOnlyFallbackError(
      `OpenRouter fell back from free model "${opts.requestedModel}" to paid model "${actual}".`,
      opts.requestedModel,
      actual,
    );
  }
}

/** Normalizes the JSON body from `GET https://openrouter.ai/api/v1/key`. */
export function parseOpenRouterQuota(json: { data?: Record<string, unknown> } | null | undefined): OpenRouterKeyQuota | null {
  const d = json?.data;
  if (!d || typeof d !== 'object') return null;

  const isFreeTier = typeof d.is_free_tier === 'boolean' ? d.is_free_tier : undefined;
  const limitRemaining = typeof d.limit_remaining === 'number' ? d.limit_remaining : d.limit_remaining === null ? null : undefined;
  const fdr = d.free_model_daily_requests;
  let freeModelDailyRequests: number | undefined;
  let freeModelDailyLimit: number | undefined;
  let freeModelDailyRemaining: number | undefined;
  if (fdr && typeof fdr === 'object' && !Array.isArray(fdr)) {
    const o = fdr as Record<string, unknown>;
    if (typeof o.used === 'number') freeModelDailyRequests = o.used;
    if (typeof o.limit === 'number') freeModelDailyLimit = o.limit;
    if (typeof o.remaining === 'number') freeModelDailyRemaining = o.remaining;
  } else if (typeof fdr === 'number') {
    freeModelDailyRequests = fdr;
  }

  return {
    label: typeof d.label === 'string' && d.label.trim() ? d.label.trim() : undefined,
    usageDaily: typeof d.usage_daily === 'number' ? d.usage_daily : undefined,
    limit: typeof d.limit === 'number' ? d.limit : d.limit === null ? null : undefined,
    limitRemaining,
    isFreeTier,
    freeModelDailyRequests,
    freeModelDailyLimit,
    freeModelDailyRemaining,
    fetchedAt: Date.now(),
  };
}

function base64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Generates an RFC 7636 PKCE verifier and S256 challenge using Web Crypto. */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  const verifier = base64Url(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/** Builds the OpenRouter OAuth PKCE authorization URL. */
export function buildOpenRouterAuthUrl(callbackUrl: string, challenge: string): string {
  const url = new URL(OR_AUTH_URL);
  url.searchParams.set('callback_url', callbackUrl);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

function defaultCallbackUrl(): string {
  return typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'http://localhost:5173/';
}

/** Opens an external URL in the current browser window when available. */
export function openUrl(url: string): void {
  if (typeof window !== 'undefined' && window.location && typeof window.location.assign === 'function') {
    window.location.assign(url);
  } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_self');
  }
}

/** Creates a PKCE pair, saves the verifier in localStorage + sessionStorage (survives new-tab Open App), and returns the OpenRouter auth URL. */
export async function startOpenRouterPkce(callbackUrl?: string): Promise<string> {
  const { verifier, challenge } = await createPkcePair();
  try { sessionStorage.setItem(OR_PKCE_VERIFIER_KEY, verifier); } catch { /* ignore */ }
  try { localStorage.setItem(OR_PKCE_VERIFIER_KEY, JSON.stringify({ v: verifier, t: Date.now() })); } catch { /* ignore */ }
  return buildOpenRouterAuthUrl(callbackUrl ?? defaultCallbackUrl(), challenge);
}

function readStoredPkceVerifier(): string {
  try {
    const s = sessionStorage.getItem(OR_PKCE_VERIFIER_KEY)?.trim();
    if (s) return s;
  } catch { /* ignore */ }
  try {
    const raw = localStorage.getItem(OR_PKCE_VERIFIER_KEY);
    if (!raw) return '';
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as { v?: unknown; t?: unknown };
      const fresh = typeof parsed.t !== 'number' || Date.now() - parsed.t < 15 * 60_000;
      return fresh && typeof parsed.v === 'string' ? parsed.v.trim() : '';
    }
    return raw.trim();
  } catch {
    return '';
  }
}

function clearStoredPkceVerifier(): void {
  try { sessionStorage.removeItem(OR_PKCE_VERIFIER_KEY); } catch { /* ignore */ }
  try { localStorage.removeItem(OR_PKCE_VERIFIER_KEY); } catch { /* ignore */ }
}

/** Exchanges an OpenRouter PKCE callback `code` for an API key and clears the stored verifier. */
export async function exchangeOpenRouterPkceCode(code: string, verifier?: string): Promise<string> {
  const cleanCode = code.trim();
  const resolvedVerifier = (verifier ?? readStoredPkceVerifier()).trim();
  if (!cleanCode) throw new Error('Missing OpenRouter OAuth authorization code.');
  if (!resolvedVerifier) throw new Error('Missing OpenRouter PKCE verifier.');

  try {
    const res = await fetch(OR_PKCE_EXCHANGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: cleanCode,
        code_verifier: resolvedVerifier,
        code_challenge_method: 'S256',
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenRouter OAuth key exchange failed (${res.status}).`);
    }
    const data = (await res.json()) as { key?: unknown } | null;
    const key = typeof data?.key === 'string' ? data.key.trim() : '';
    if (!key) throw new Error('OpenRouter OAuth response did not include an API key.');
    return key;
  } finally {
    clearStoredPkceVerifier();
  }
}

/** Reads `?code=` from a callback URL, exchanges it for a key, and persists it via `saveKey('openrouter', key)`. */
export async function completeOpenRouterPkceFromUrl(url: string): Promise<boolean> {
  let code = '';
  try {
    const parsed = new URL(url, 'http://localhost');
    code = parsed.searchParams.get('code')?.trim() ?? '';
  } catch {
    return false;
  }
  if (!code) return false;
  const key = await exchangeOpenRouterPkceCode(code);
  await saveKey('openrouter', key, { source: 'oauth' });
  return true;
}
