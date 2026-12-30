// Local closed endpoint POST /x/web-research for Tavily search (optional key via keys.js/env or keyless fallback).
// Enforces loopback + Origin + X-OGS: 1, strict parameter whitelist, bounded body/upstream,
// in-memory LRU+TTL cache, URL canonicalization, deduplication, domain cap, and OGS-owned error messages.
import { resolve } from 'node:path';
import { isMarker, sharedKeyStore } from './keys.js';

export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const WEB_RESEARCH_PATH = '/x/web-research';
export const MAX_BODY_BYTES = 8 * 1024;
export const MAX_UPSTREAM_BYTES = 256 * 1024;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_QUERIES = 2;
export const MAX_RESULTS_PER_QUERY = 8;
export const MAX_PER_DOMAIN = 2;
export const MAX_SOURCES = 8;
export const CACHE_MAX_ENTRIES = 80;
export const CACHE_TTL_MS = 10 * 60 * 1000;

const ALLOWED_INTENTS = new Set(['general', 'docs', 'news', 'science', 'product']);
const ALLOWED_DEPTHS = new Set(['quick', 'deep']);
const ALLOWED_BODY_KEYS = new Set(['question', 'queries', 'intent', 'depth']);
const TRACKING_PARAM_RE = /^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|yclid|igshid|ref_src|_hsenc|_hsmi)$/i;
const STRIP_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g;

const ERROR_MESSAGES = {
  invalid_request: 'La solicitud de búsqueda web no es válida.',
  body_too_large: 'La solicitud de búsqueda supera el límite permitido (8 KiB).',
  forbidden: 'Solo se permiten peticiones locales desde la aplicación.',
  method_not_allowed: 'Método no permitido.',
  rate_limit_keyless: 'Límite del acceso sin clave alcanzado. Añade una clave gratuita de Tavily en Settings → Models & Access o inténtalo más tarde.',
  rate_limit_keyed: 'Límite de consultas de Tavily alcanzado; inténtalo más tarde.',
  key_denied: 'Clave de Tavily rechazada; revísala en Settings → Models & Access.',
  keyless_denied: 'El acceso sin clave del buscador no está disponible en este momento.',
  upstream_error: 'El buscador web no pudo completar la consulta en este momento.',
  upstream_too_large: 'La respuesta del buscador superó el límite permitido.',
  timeout: 'La búsqueda web superó el tiempo límite de espera (10 s).',
  aborted: 'Búsqueda web cancelada.',
  partial_warning: 'Algunas consultas no se completaron; se muestran resultados parciales.',
  deep_fallback: 'Modo profundo todavía no disponible; se muestran resultados rápidos.',
};

const isLoopback = (addr) => typeof addr === 'string' && (addr === '::1' || /^(::ffff:)?127\.\d+\.\d+\.\d+$/.test(addr));

export function sanitizeWebText(raw, maxLen = 600) {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(STRIP_CHARS_RE, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function normalizeWebQuery(raw) {
  return sanitizeWebText(raw, 240);
}

/** Canonicalizes an http(s) URL, strips tracking params and fragments, and returns a dedup key + domain. */
export function canonicalizeWebUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  parsed.hash = '';
  const kept = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    if (!TRACKING_PARAM_RE.test(k)) kept.push([k, v]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  parsed.search = '';
  for (const [k, v] of kept) parsed.searchParams.append(k, v);
  const host = parsed.hostname.toLowerCase();
  const domain = host.replace(/^www\./, '');
  if (!domain) return null;
  const normPath = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
  const dedupKey = `${parsed.protocol}//${domain}${parsed.port ? `:${parsed.port}` : ''}${normPath}${parsed.search}`;
  return { url: parsed.toString(), domain, dedupKey };
}

/** Ephemeral in-memory LRU + TTL cache (never written to disk). */
export function createMemoryLruCache({ maxEntries = CACHE_MAX_ENTRIES, ttlMs = CACHE_TTL_MS, now = () => Date.now() } = {}) {
  const map = new Map();
  return {
    get(key) {
      const entry = map.get(key);
      if (!entry) return null;
      if (now() >= entry.expiresAt) {
        map.delete(key);
        return null;
      }
      map.delete(key);
      map.set(key, entry);
      return entry.value.map((item) => ({ ...item }));
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      while (map.size >= maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
      map.set(key, {
        value: value.map((item) => ({ ...item })),
        expiresAt: now() + ttlMs,
      });
    },
    size() {
      return map.size;
    },
    clear() {
      map.clear();
    },
  };
}

/** Deduplicates by canonical URL, enforces max 2 sources per domain, and caps total sources. */
export function postProcessSources(rawItems, { maxPerDomain = MAX_PER_DOMAIN, maxSources = MAX_SOURCES } = {}) {
  const seenUrls = new Set();
  const domainCounts = new Map();
  const sources = [];

  for (const item of rawItems) {
    if (sources.length >= maxSources) break;
    const canon = canonicalizeWebUrl(item?.url);
    if (!canon) continue;
    if (seenUrls.has(canon.dedupKey)) continue;
    const count = domainCounts.get(canon.domain) ?? 0;
    if (count >= maxPerDomain) continue;

    const title = sanitizeWebText(item?.title, 200) || canon.domain;
    const snippet = sanitizeWebText(item?.snippet ?? item?.content, 600);
    if (!snippet && !title) continue;
    const publishedAt = sanitizeWebText(item?.publishedAt ?? item?.published_date, 40) || undefined;

    seenUrls.add(canon.dedupKey);
    domainCounts.set(canon.domain, count + 1);
    sources.push({
      id: sources.length + 1,
      title,
      url: canon.url,
      domain: canon.domain,
      ...(publishedAt ? { publishedAt } : {}),
      snippet,
      state: 'snippet',
      queryIndex: Number.isInteger(item?.queryIndex) ? item.queryIndex : 0,
    });
  }
  return sources;
}

async function readReqBodyWithLimit(req, maxBytes) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) return { tooLarge: true };
    chunks.push(buf);
  }
  return { raw: Buffer.concat(chunks).toString('utf8') };
}

async function readUpstreamTextWithLimit(upstream, maxBytes) {
  const declared = Number(upstream.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await upstream.body?.cancel?.().catch(() => undefined);
    return { tooLarge: true };
  }
  if (!upstream.body || typeof upstream.body.getReader !== 'function') {
    const buf = new Uint8Array(await upstream.arrayBuffer());
    if (buf.byteLength > maxBytes) return { tooLarge: true };
    return { text: new TextDecoder().decode(buf) };
  }
  const reader = upstream.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder().decode(merged) };
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function resultPayload({
  provider = 'tavily-keyless',
  queriesSent = [],
  cachedCount = 0,
  sources = [],
  warning,
  error,
  elapsedMs = 0,
}) {
  return {
    provider,
    scope: 'snippets-only',
    queriesSent,
    cachedCount,
    sources,
    ...(warning ? { warning } : {}),
    ...(error ? { error } : {}),
    elapsedMs,
  };
}

function parseValidatedBody(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_BODY_KEYS.has(key)) {
      return { ok: false, message: ERROR_MESSAGES.invalid_request };
    }
  }
  if (parsed.question !== undefined && typeof parsed.question !== 'string') {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  if (parsed.intent !== undefined && (typeof parsed.intent !== 'string' || !ALLOWED_INTENTS.has(parsed.intent))) {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  if (parsed.depth !== undefined && (typeof parsed.depth !== 'string' || !ALLOWED_DEPTHS.has(parsed.depth))) {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  if (!Array.isArray(parsed.queries)) {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  const seenQ = new Set();
  const queries = [];
  for (const item of parsed.queries) {
    if (typeof item !== 'string') return { ok: false, message: ERROR_MESSAGES.invalid_request };
    const q = normalizeWebQuery(item);
    if (!q) continue;
    const low = q.toLowerCase();
    if (seenQ.has(low)) continue;
    seenQ.add(low);
    queries.push(q);
    if (queries.length >= MAX_QUERIES) break;
  }
  if (!queries.length) {
    return { ok: false, message: ERROR_MESSAGES.invalid_request };
  }
  return { ok: true, queries, depth: parsed.depth ?? 'quick' };
}

function classifyUpstreamStatus(status, hasKey) {
  if (status === 429) {
    return {
      status: 429,
      code: 'rate_limit',
      message: hasKey ? ERROR_MESSAGES.rate_limit_keyed : ERROR_MESSAGES.rate_limit_keyless,
    };
  }
  if (status === 401 || status === 403) {
    return {
      status: 502,
      code: 'upstream_error',
      message: hasKey ? ERROR_MESSAGES.key_denied : ERROR_MESSAGES.keyless_denied,
    };
  }
  return { status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
}

/** Creates the /x/web-research Connect/HTTP middleware with injectable fetch/getApiKey/cache/clock for tests. */
export function createWebResearchMiddleware({
  fetchImpl,
  getApiKey,
  root,
  dataDir,
  now = () => Date.now(),
  cache = createMemoryLruCache({ now }),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBodyBytes = MAX_BODY_BYTES,
  maxUpstreamBytes = MAX_UPSTREAM_BYTES,
} = {}) {
  const resolveApiKey = getApiKey ?? (async () => {
    const dir = resolve(root ?? process.cwd(), dataDir ?? process.env.DATA_DIR ?? 'data');
    const saved = await sharedKeyStore(dir).get('tavily').catch(() => null);
    const envRaw = typeof process.env.TAVILY_API_KEY === 'string' ? process.env.TAVILY_API_KEY.trim() : '';
    const candidate = typeof saved === 'string' && saved.trim() ? saved.trim() : envRaw;
    return candidate && !isMarker(candidate) ? candidate : null;
  });
  return async function webResearchMiddleware(req, res, next) {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://local').pathname;
    } catch {
      return next();
    }
    if (pathname !== WEB_RESEARCH_PATH) return next();

    const startedAt = now();
    if (!isLoopback(req.socket?.remoteAddress)) {
      return sendJson(res, 403, resultPayload({
        error: { code: 'invalid_request', message: ERROR_MESSAGES.forbidden },
        elapsedMs: Math.max(0, now() - startedAt),
      }));
    }
    if (req.method !== 'POST') {
      return sendJson(res, 405, resultPayload({
        error: { code: 'invalid_request', message: ERROR_MESSAGES.method_not_allowed },
        elapsedMs: Math.max(0, now() - startedAt),
      }));
    }
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (
      req.headers['x-ogs'] !== '1' ||
      (origin && (!host || (origin !== `http://${host}` && origin !== `https://${host}`)))
    ) {
      return sendJson(res, 403, resultPayload({
        error: { code: 'invalid_request', message: ERROR_MESSAGES.forbidden },
        elapsedMs: Math.max(0, now() - startedAt),
      }));
    }

    const bodyRead = await readReqBodyWithLimit(req, maxBodyBytes);
    if (bodyRead.tooLarge) {
      return sendJson(res, 413, resultPayload({
        error: { code: 'invalid_request', message: ERROR_MESSAGES.body_too_large },
        elapsedMs: Math.max(0, now() - startedAt),
      }));
    }
    const validated = parseValidatedBody(bodyRead.raw);
    if (!validated.ok) {
      return sendJson(res, 400, resultPayload({
        error: { code: 'invalid_request', message: validated.message },
        elapsedMs: Math.max(0, now() - startedAt),
      }));
    }

    const queriesSent = validated.queries;
    const clientAbort = new AbortController();
    const onClientAbort = () => {
      if (!res.writableEnded) clientAbort.abort();
    };
    res.on?.('close', onClientAbort);
    req.on?.('aborted', onClientAbort);

    let cachedCount = 0;
    const collected = [];
    const errors = [];
    let provider = 'tavily-keyless';

    try {
      const rawKey = await Promise.resolve(resolveApiKey()).catch(() => null);
      const apiKey = typeof rawKey === 'string' && rawKey.trim() && !isMarker(rawKey.trim()) ? rawKey.trim() : null;
      provider = apiKey ? 'tavily' : 'tavily-keyless';
      for (let queryIndex = 0; queryIndex < queriesSent.length; queryIndex++) {
        if (clientAbort.signal.aborted) {
          return sendJson(res, 499, resultPayload({
            provider,
            queriesSent,
            cachedCount,
            sources: [],
            error: { code: 'aborted', message: ERROR_MESSAGES.aborted },
            elapsedMs: Math.max(0, now() - startedAt),
          }));
        }

        const query = queriesSent[queryIndex];
        const cacheKey = JSON.stringify({
          provider,
          q: query.toLowerCase(),
          max_results: MAX_RESULTS_PER_QUERY,
          search_depth: 'basic',
          include_answer: false,
          include_raw_content: false,
        });
        const cached = cache.get(cacheKey);
        if (cached) {
          cachedCount++;
          for (const entry of cached) collected.push({ ...entry, queryIndex });
          continue;
        }

        const queryAbort = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          queryAbort.abort();
        }, timeoutMs);
        const forwardAbort = () => queryAbort.abort();
        clientAbort.signal.addEventListener('abort', forwardAbort, { once: true });

        try {
          const upstreamPayload = {
            query,
            max_results: MAX_RESULTS_PER_QUERY,
            search_depth: 'basic',
            include_answer: false,
            include_raw_content: false,
          };
          const doFetch = fetchImpl ?? globalThis.fetch;
          const upstreamHeaders = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : { 'X-Tavily-Access-Mode': 'keyless' }),
          };
          const upstream = await doFetch(TAVILY_SEARCH_URL, {
            method: 'POST',
            headers: upstreamHeaders,
            body: JSON.stringify(upstreamPayload),
            credentials: 'omit',
            redirect: 'manual',
            signal: queryAbort.signal,
          });

          if (!upstream || upstream.status >= 300 && upstream.status < 400) {
            await upstream?.body?.cancel?.().catch(() => undefined);
            errors.push({ status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error });
            continue;
          }
          if (!upstream.ok) {
            await upstream.body?.cancel?.().catch(() => undefined);
            errors.push(classifyUpstreamStatus(upstream.status, Boolean(apiKey)));
            continue;
          }

          const read = await readUpstreamTextWithLimit(upstream, maxUpstreamBytes);
          if (read.tooLarge) {
            errors.push({ status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_too_large });
            continue;
          }
          let json;
          try {
            json = JSON.parse(read.text);
          } catch {
            errors.push({ status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error });
            continue;
          }
          const rawResults = Array.isArray(json?.results) ? json.results : [];
          const normalized = rawResults.map((r) => ({
            title: r?.title,
            url: r?.url,
            snippet: r?.content ?? r?.snippet,
            publishedAt: r?.published_date ?? r?.publishedAt,
          }));
          cache.set(cacheKey, normalized);
          for (const entry of normalized) collected.push({ ...entry, queryIndex });
        } catch (err) {
          if (clientAbort.signal.aborted) {
            return sendJson(res, 499, resultPayload({
              provider,
              queriesSent,
              cachedCount,
              sources: [],
              error: { code: 'aborted', message: ERROR_MESSAGES.aborted },
              elapsedMs: Math.max(0, now() - startedAt),
            }));
          }
          if (timedOut || err?.name === 'TimeoutError') {
            errors.push({ status: 504, code: 'timeout', message: ERROR_MESSAGES.timeout });
          } else {
            errors.push({ status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error });
          }
        } finally {
          clearTimeout(timer);
          clientAbort.signal.removeEventListener('abort', forwardAbort);
        }
      }

      if (clientAbort.signal.aborted) {
        return sendJson(res, 499, resultPayload({
          provider,
          queriesSent,
          cachedCount,
          sources: [],
          error: { code: 'aborted', message: ERROR_MESSAGES.aborted },
          elapsedMs: Math.max(0, now() - startedAt),
        }));
      }

      const sources = postProcessSources(collected);
      const elapsedMs = Math.max(0, now() - startedAt);
      const deepWarning = validated.depth === 'deep' ? ERROR_MESSAGES.deep_fallback : undefined;

      if (!sources.length && errors.length === queriesSent.length) {
        const primary = errors[0];
        return sendJson(res, primary.status, resultPayload({
          provider,
          queriesSent,
          cachedCount,
          sources: [],
          ...(deepWarning ? { warning: deepWarning } : {}),
          error: { code: primary.code, message: primary.message },
          elapsedMs,
        }));
      }

      const warnings = [];
      if (deepWarning) warnings.push(deepWarning);
      if (errors.length) warnings.push(ERROR_MESSAGES.partial_warning);
      const warning = warnings.length ? warnings.join(' ') : undefined;

      return sendJson(res, 200, resultPayload({
        provider,
        queriesSent,
        cachedCount,
        sources,
        ...(warning ? { warning } : {}),
        elapsedMs,
      }));
    } finally {
      res.off?.('close', onClientAbort);
      req.off?.('aborted', onClientAbort);
    }
  };
}

export const webResearchMiddleware = createWebResearchMiddleware();

export function webResearchPlugin(options) {
  const middleware = options ? createWebResearchMiddleware(options) : webResearchMiddleware;
  return {
    name: 'web-research',
    configureServer: (server) => { server.middlewares.use(middleware); },
    configurePreviewServer: (server) => { server.middlewares.use(middleware); },
  };
}
