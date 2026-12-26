import { LOCAL_WRITE } from '../../lib/disk';
import { extractErrorMessage } from '../../lib/http';
import type { LocalGatewayConfig } from '../accessTypes';
import type { LlmModel } from './llm';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Trims whitespace and trailing slashes from a local gateway base URL. */
export function normalizeGatewayBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/** Client-side pre-validation matching the server's loopback-only rules (http/https, no credentials, exact loopback host). */
export function isLoopbackUrl(raw: string): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  return LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
}

/** Sends a GET or POST request to a loopback OpenAI-compatible gateway via the `/x/store/local-gateway` proxy. */
export async function localGatewayFetch(
  targetUrl: string,
  init?: { method?: 'GET' | 'POST'; body?: string; apiKey?: string; signal?: AbortSignal },
): Promise<Response> {
  if (!isLoopbackUrl(targetUrl)) {
    throw new Error('Local gateway URL must use http(s) on loopback (127.0.0.1, localhost, or ::1).');
  }
  const method = init?.method ?? 'GET';
  const headers = new Headers();
  for (const [k, v] of Object.entries(LOCAL_WRITE)) headers.set(k, v);
  headers.set('X-OGS-Target', targetUrl);
  headers.set('X-OGS-Method', method);
  const key = init?.apiKey?.trim();
  if (key) {
    headers.set('X-OGS-Local-Auth', key.startsWith('Bearer ') ? key : `Bearer ${key}`);
  }
  if (method === 'POST' && init?.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch('/x/store/local-gateway', {
    method: 'POST',
    headers,
    body: method === 'POST' ? init?.body : undefined,
    signal: init?.signal,
  });
}

function readPositiveNumber(...candidates: unknown[]): number | undefined {
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
  }
  return undefined;
}

/** Converts an OpenAI `/v1/models` `data` array into normalized local `LlmModel[]` entries. */
export function parseOpenAiModels(data: unknown[], opts?: { localOnly?: boolean }): LlmModel[] {
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: LlmModel[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const name = typeof m.name === 'string' && m.name.trim() ? m.name.trim() : id;
    const contextLength = readPositiveNumber(m.context_length, m.context_window, m.max_model_len, m.max_context_length);
    const caps = m.capabilities && typeof m.capabilities === 'object' ? (m.capabilities as Record<string, unknown>) : undefined;
    const arch = m.architecture && typeof m.architecture === 'object' ? (m.architecture as Record<string, unknown>) : undefined;
    const inputMods = Array.isArray(arch?.input_modalities) ? arch.input_modalities : undefined;
    const supportedParams = Array.isArray(m.supported_parameters) ? m.supported_parameters : undefined;
    const tools =
      m.tools === false
      || caps?.tools === false
      || caps?.function_calling === false
      || (supportedParams !== undefined && !supportedParams.includes('tools') && !supportedParams.includes('tool_choice'))
        ? false
        : true;
    const vision = m.vision === true || caps?.vision === true || inputMods?.includes('image') ? true : undefined;
    const reasoning = m.reasoning === true || caps?.reasoning === true ? true : undefined;
    const description = typeof m.description === 'string' && m.description.trim() ? m.description.trim().slice(0, 240) : undefined;

    out.push({
      id,
      name,
      tools,
      ...(vision !== undefined ? { vision } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(contextLength !== undefined ? { contextLength } : {}),
      ...(opts?.localOnly ? { inputPrice: 0, outputPrice: 0 } : {}),
    });
  }
  return out;
}

async function readSafeBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Tests connectivity to a local OpenAI-compatible gateway by fetching `${baseUrl}/models`. */
export async function testLocalGateway(
  gw: Pick<LocalGatewayConfig, 'baseUrl' | 'apiKey'> & { preset?: LocalGatewayConfig['preset'] },
  signal?: AbortSignal,
): Promise<{ ok: boolean; models: LlmModel[]; latencyMs: number; error?: string }> {
  const base = normalizeGatewayBaseUrl(gw.baseUrl);
  if (!isLoopbackUrl(base)) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: 'Local gateway URL must use http(s) on loopback (127.0.0.1, localhost, or ::1).',
    };
  }
  const startedAt = performance.now();
  try {
    const res = await localGatewayFetch(`${base}/models`, {
      method: 'GET',
      apiKey: gw.apiKey,
      signal,
    });
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    const body = await readSafeBody(res);
    if (!res.ok) {
      const error = extractErrorMessage(body, `${res.status} ${res.statusText || 'Gateway request failed'}`.trim());
      return { ok: false, models: [], latencyMs, error };
    }
    const rawList = Array.isArray(body)
      ? body
      : body && typeof body === 'object' && Array.isArray((body as Record<string, unknown>).data)
        ? ((body as Record<string, unknown>).data as unknown[])
        : body && typeof body === 'object' && Array.isArray((body as Record<string, unknown>).models)
          ? ((body as Record<string, unknown>).models as unknown[])
          : null;
    if (!rawList) {
      return { ok: false, models: [], latencyMs, error: 'Invalid /models response format from local gateway.' };
    }
    const localOnly = gw.preset === 'ollama' || gw.preset === 'lmstudio';
    return { ok: true, models: parseOpenAiModels(rawList, { localOnly }), latencyMs };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, models: [], latencyMs, error };
  }
}

/** Lists models available from an enabled local OpenAI-compatible gateway. */
export async function listLocalGatewayModels(gw: LocalGatewayConfig): Promise<LlmModel[]> {
  const result = await testLocalGateway(gw);
  if (!result.ok) {
    throw new Error(result.error || `Failed to list models from ${gw.name || gw.baseUrl}`);
  }
  return result.models;
}

/** Sends a streaming or non-streaming `/chat/completions` request to a local gateway. */
export async function chatLocalGateway(
  gw: LocalGatewayConfig,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  const base = normalizeGatewayBaseUrl(gw.baseUrl);
  if (!isLoopbackUrl(base)) {
    throw new Error('Local gateway URL must use http(s) on loopback (127.0.0.1, localhost, or ::1).');
  }
  return localGatewayFetch(`${base}/chat/completions`, {
    method: 'POST',
    body: JSON.stringify(payload),
    apiKey: gw.apiKey,
    signal,
  });
}
