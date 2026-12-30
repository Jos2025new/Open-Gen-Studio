// Local closed endpoint POST /x/web-research using a 100% keyless cascade:
// Scaff -> FreeSerp -> Tavily keyless.
// Enforces loopback + Origin + X-OGS: 1, strict parameter whitelist, bounded body/upstream,
// global per-request deadline, in-memory LRU+TTL cache, URL canonicalization, ranking before
// domain cap, per-source provenance, and OGS-owned error messages.

import {
  MAX_PER_DOMAIN,
  MAX_SOURCES,
  canonicalizeWebUrl,
  evaluateLexicalRelevance,
  hasLexicalRelevance,
  normalizeWebQuery,
  postProcessSources,
  sanitizeWebText,
} from './web-research-rank.mjs';

export {
  MAX_PER_DOMAIN,
  MAX_SOURCES,
  canonicalizeWebUrl,
  hasLexicalRelevance,
  normalizeWebQuery,
  postProcessSources,
  sanitizeWebText,
};

export const SCAFF_SEARCH_URL = 'https://search.scaff.dev/api/search';
export const FREESERP_SEARCH_URL = 'https://freeserp.ai/api.php';
export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
export const WEB_RESEARCH_PATH = '/x/web-research';
export const MAX_BODY_BYTES = 8 * 1024;
export const MAX_UPSTREAM_BYTES = 256 * 1024;
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_DEADLINE_MS = 20_000;
export const MAX_QUERIES = 2;
export const MAX_RESULTS_PER_QUERY = 8;
export const CACHE_MAX_ENTRIES = 80;
export const CACHE_TTL_MS = 10 * 60 * 1000;

const ALLOWED_INTENTS = new Set(['general', 'docs', 'news', 'science', 'product']);
const ALLOWED_DEPTHS = new Set(['quick', 'deep']);
const ALLOWED_BODY_KEYS = new Set(['question', 'queries', 'intent', 'depth']);

const ERROR_MESSAGES = {
  invalid_request: 'La solicitud de búsqueda web no es válida.',
  body_too_large: 'La solicitud de búsqueda supera el límite permitido (8 KiB).',
  forbidden: 'Solo se permiten peticiones locales desde la aplicación.',
  method_not_allowed: 'Método no permitido.',
  rate_limit: 'Límite temporal alcanzado en los buscadores; inténtalo más tarde.',
  upstream_error: 'No se pudo completar la búsqueda web en este momento; inténtalo más tarde.',
  timeout: 'La búsqueda web superó el tiempo límite de espera (10 s).',
  aborted: 'Búsqueda web cancelada.',
  partial_warning: 'Algunas consultas no se completaron; se muestran resultados parciales.',
  deadline_warning: 'Se alcanzó el tiempo límite global de búsqueda; se muestran resultados parciales.',
  low_relevance: 'Los resultados tienen baja relevancia (low_relevance) respecto a la consulta; verifica las fuentes.',
  deep_fallback: 'Modo profundo todavía no disponible; se muestran resultados rápidos.',
};

const isLoopback = (addr) => typeof addr === 'string' && (addr === '::1' || /^(::ffff:)?127\.\d+\.\d+\.\d+$/.test(addr));

function cloneCacheValue(val) {
  if (Array.isArray(val)) return val.map((item) => ({ ...item }));
  if (val && typeof val === 'object' && Array.isArray(val.results)) {
    return {
      provider: val.provider,
      ...(val.lowRelevance ? { lowRelevance: true } : {}),
      results: val.results.map((item) => ({ ...item })),
    };
  }
  return val;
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
      return cloneCacheValue(entry.value);
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      while (map.size >= maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
      map.set(key, {
        value: cloneCacheValue(value),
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
  provider = 'scaff',
  providers,
  queriesSent = [],
  cachedCount = 0,
  sources = [],
  warning,
  error,
  elapsedMs = 0,
}) {
  return {
    provider,
    ...(providers?.length ? { providers } : {}),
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

function classifyUpstreamStatus(status) {
  if (status === 429) {
    return { status: 429, code: 'rate_limit', message: ERROR_MESSAGES.rate_limit };
  }
  return { status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
}

const CASCADE_PROVIDERS = [
  {
    id: 'scaff',
    buildRequest: (query, signal) => ({
      url: `${SCAFF_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=${MAX_RESULTS_PER_QUERY}`,
      init: {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    normalize: (rawResults) => rawResults.map((r) => ({
      title: r?.title,
      url: r?.url,
      snippet: r?.snippet ?? r?.content,
      publishedAt: r?.publishedAt ?? r?.published_date,
      provider: 'scaff',
    })),
  },
  {
    id: 'freeserp',
    buildRequest: (query, signal) => ({
      url: `${FREESERP_SEARCH_URL}?index=web&q=${encodeURIComponent(query)}&size=${MAX_RESULTS_PER_QUERY}`,
      init: {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    normalize: (rawResults) => rawResults.map((r) => ({
      title: r?.title,
      url: r?.url,
      snippet: r?.snippet ?? r?.content,
      publishedAt: r?.crawled_at ?? r?.publishedAt ?? r?.published_date,
      provider: 'freeserp',
    })),
  },
  {
    id: 'tavily-keyless',
    buildRequest: (query, signal) => ({
      url: TAVILY_SEARCH_URL,
      init: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Tavily-Access-Mode': 'keyless',
        },
        body: JSON.stringify({
          query,
          max_results: MAX_RESULTS_PER_QUERY,
          search_depth: 'basic',
          include_answer: false,
          include_raw_content: false,
        }),
        credentials: 'omit',
        redirect: 'manual',
        signal,
      },
    }),
    normalize: (rawResults) => rawResults.map((r) => ({
      title: r?.title,
      url: r?.url,
      snippet: r?.content ?? r?.snippet,
      publishedAt: r?.published_date ?? r?.publishedAt,
      provider: 'tavily-keyless',
    })),
  },
];

async function runSingleProvider({ spec, query, clientSignal, doFetch, timeoutMs, maxUpstreamBytes }) {
  const attemptAbort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    attemptAbort.abort();
  }, timeoutMs);
  const forwardAbort = () => attemptAbort.abort();
  clientSignal.addEventListener('abort', forwardAbort, { once: true });

  try {
    const { url, init } = spec.buildRequest(query, attemptAbort.signal);
    const upstream = await doFetch(url, init);

    if (!upstream || (upstream.status >= 300 && upstream.status < 400)) {
      await upstream?.body?.cancel?.().catch(() => undefined);
      return { ok: false, status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
    }
    if (!upstream.ok) {
      await upstream.body?.cancel?.().catch(() => undefined);
      return { ok: false, ...classifyUpstreamStatus(upstream.status) };
    }

    const read = await readUpstreamTextWithLimit(upstream, maxUpstreamBytes);
    if (read.tooLarge) {
      return { ok: false, status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
    }
    let json;
    try {
      json = JSON.parse(read.text);
    } catch {
      return { ok: false, status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
    }

    const rawResults = Array.isArray(json?.results) ? json.results : [];
    const normalized = spec.normalize(rawResults);
    if (!postProcessSources(normalized).length) {
      return { ok: false, empty: true };
    }
    return { ok: true, provider: spec.id, results: normalized };
  } catch (err) {
    if (clientSignal.aborted) return { ok: false, aborted: true };
    if (timedOut || err?.name === 'TimeoutError') {
      return { ok: false, status: 504, code: 'timeout', message: ERROR_MESSAGES.timeout };
    }
    return { ok: false, status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
  } finally {
    clearTimeout(timer);
    clientSignal.removeEventListener('abort', forwardAbort);
  }
}

function summarizeAttemptErrors(attemptErrors) {
  if (!attemptErrors.length) return null;
  if (attemptErrors.every((e) => e.code === 'rate_limit')) {
    return { status: 429, code: 'rate_limit', message: ERROR_MESSAGES.rate_limit };
  }
  if (attemptErrors.every((e) => e.code === 'timeout')) {
    return { status: 504, code: 'timeout', message: ERROR_MESSAGES.timeout };
  }
  return { status: 502, code: 'upstream_error', message: ERROR_MESSAGES.upstream_error };
}

/** Creates the /x/web-research Connect/HTTP middleware with injectable fetch/cache/clock for tests. */
export function createWebResearchMiddleware({
  fetchImpl,
  now = () => Date.now(),
  cache = createMemoryLruCache({ now }),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  deadlineMs = DEFAULT_DEADLINE_MS,
  maxBodyBytes = MAX_BODY_BYTES,
  maxUpstreamBytes = MAX_UPSTREAM_BYTES,
} = {}) {
  return async function webResearchMiddleware(req, res, next) {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://local').pathname;
    } catch {
      return next();
    }
    if (pathname !== WEB_RESEARCH_PATH) return next();

    const startedAt = now();
    const deadlineAt = startedAt + deadlineMs;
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
    let deadlineExceeded = false;
    let hadLowRelevance = false;
    const collected = [];
    const errors = [];
    const respondingProviders = [];
    const doFetch = fetchImpl ?? globalThis.fetch;

    const sendAborted = (fallbackProvider = 'scaff') => sendJson(res, 499, resultPayload({
      provider: respondingProviders[0] ?? fallbackProvider,
      queriesSent,
      cachedCount,
      sources: [],
      error: { code: 'aborted', message: ERROR_MESSAGES.aborted },
      elapsedMs: Math.max(0, now() - startedAt),
    }));

    try {
      for (let queryIndex = 0; queryIndex < queriesSent.length; queryIndex++) {
        if (clientAbort.signal.aborted) return sendAborted();

        const query = queriesSent[queryIndex];
        const cacheKey = JSON.stringify({
          q: query.toLowerCase(),
          max_results: MAX_RESULTS_PER_QUERY,
        });
        // Cache hits are served even if the network deadline is already exhausted.
        const cached = cache.get(cacheKey);
        if (cached) {
          const cachedProvider = Array.isArray(cached) ? 'scaff' : (cached.provider ?? 'scaff');
          const cachedResults = Array.isArray(cached) ? cached : (cached.results ?? []);
          if (!Array.isArray(cached) && cached.lowRelevance) hadLowRelevance = true;
          cachedCount++;
          respondingProviders.push(cachedProvider);
          for (const entry of cachedResults) {
            collected.push({ ...entry, provider: entry.provider ?? cachedProvider, queryIndex });
          }
          continue;
        }

        const attemptErrors = [];
        let matched = null;
        let bestLowRel = null;
        for (const spec of CASCADE_PROVIDERS) {
          if (clientAbort.signal.aborted) return sendAborted(spec.id);
          const remaining = deadlineAt - now();
          if (remaining <= 0) {
            deadlineExceeded = true;
            attemptErrors.push({ status: 504, code: 'timeout', message: ERROR_MESSAGES.timeout });
            break;
          }
          const outcome = await runSingleProvider({
            spec,
            query,
            clientSignal: clientAbort.signal,
            doFetch,
            timeoutMs: Math.min(timeoutMs, remaining),
            maxUpstreamBytes,
          });
          if (outcome.aborted || clientAbort.signal.aborted) return sendAborted(spec.id);
          if (outcome.ok) {
            const rel = evaluateLexicalRelevance(query, outcome.results);
            if (rel.relevant) {
              matched = outcome;
              break;
            }
            if (!bestLowRel || rel.aggregateScore > bestLowRel.aggregateScore) {
              bestLowRel = { outcome, aggregateScore: rel.aggregateScore };
            }
            continue;
          }
          if (!outcome.empty) {
            attemptErrors.push({ status: outcome.status, code: outcome.code, message: outcome.message });
          }
        }

        let isLowRel = false;
        if (!matched && bestLowRel) {
          matched = bestLowRel.outcome;
          isLowRel = true;
          hadLowRelevance = true;
        }

        if (matched) {
          const stamped = matched.results.map((entry) => ({
            ...entry,
            provider: entry.provider ?? matched.provider,
          }));
          cache.set(cacheKey, {
            provider: matched.provider,
            ...(isLowRel ? { lowRelevance: true } : {}),
            results: stamped,
          });
          respondingProviders.push(matched.provider);
          for (const entry of stamped) collected.push({ ...entry, queryIndex });
        } else {
          const summary = summarizeAttemptErrors(attemptErrors);
          if (summary) errors.push(summary);
        }
      }

      if (clientAbort.signal.aborted) return sendAborted();

      const sources = postProcessSources(collected, { queries: queriesSent });
      const sourceProviders = [...new Set(sources.map((s) => s.provider).filter(Boolean))];
      const uniqueResponding = [...new Set(respondingProviders.filter(Boolean))];
      const providers = sourceProviders.length ? sourceProviders : uniqueResponding;
      const provider = providers[0] ?? 'scaff';
      const elapsedMs = Math.max(0, now() - startedAt);
      const deepWarning = validated.depth === 'deep' ? ERROR_MESSAGES.deep_fallback : undefined;

      if (!sources.length && errors.length) {
        const primary = summarizeAttemptErrors(errors) ?? errors[0];
        return sendJson(res, primary.status, resultPayload({
          provider,
          ...(providers.length ? { providers } : {}),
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
      if (hadLowRelevance) warnings.push(ERROR_MESSAGES.low_relevance);
      if (deadlineExceeded) warnings.push(ERROR_MESSAGES.deadline_warning);
      else if (errors.length) warnings.push(ERROR_MESSAGES.partial_warning);
      const warning = warnings.length ? warnings.join(' ') : undefined;

      return sendJson(res, 200, resultPayload({
        provider,
        providers: providers.length ? providers : [provider],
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
