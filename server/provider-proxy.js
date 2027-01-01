// Provider calls go through here so the page never holds an API key (docs/seguridad.md). The page POSTs to
// /x/store/proxy with the real target in X-OGS-Target (and X-OGS-Method); the server adds the provider's key by host and
// relays the answer as it came (status, error text, streamed body). Closed list of hosts: not an open proxy.
import { Readable } from 'node:stream';
import { HOST_POLICY, recordDiagEvent } from './host-diag.mjs';

/** host → provider whose key it takes. Single source of truth: shared/host-policy.json. */
export const KEYED_HOSTS = HOST_POLICY.keyedHosts;

const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH']);
/** Request headers the server sets itself or must never carry on: the page's own auth, cookies, origin and local markers. */
const DROP_REQUEST = /^(host|connection|content-length|transfer-encoding|authorization|x-api-key|proxy-authorization|cookie|origin|referer|x-ogs.*|sec-.*|accept-encoding|keep-alive|upgrade)$/i;
const DROP_RESPONSE = /^(set-cookie|set-cookie2|access-control-.*|content-encoding|content-length|transfer-encoding|connection|keep-alive|www-authenticate|strict-transport-security)$/i;

/** The headers a provider wants for its key. */
export function authHeaders(provider, key) {
  if (provider === 'fal') return { Authorization: `Key ${key}` };
  if (provider === 'nanogpt') return { Authorization: `Bearer ${key}`, 'x-api-key': key };
  return { Authorization: `Bearer ${key}` };
}

const SAFE_CODE_RE = /^[A-Z][A-Z0-9_]{2,39}$/;
const TIMEOUT_CODES = new Set([
  'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT', 'ERR_CONNECTION_TIMED_OUT', 'ERR_TIMED_OUT',
]);
const DNS_CODES = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'EAI_NODATA', 'EAI_NONAME', 'EAI_FAIL', 'ERR_NAME_NOT_RESOLVED',
]);
const TLS_CODES = new Set([
  'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN', 'ERR_TLS_CERT_ALTNAME_INVALID',
]);
const OFFLINE_CODES = new Set([
  'ENETDOWN', 'ENETUNREACH', 'EHOSTUNREACH', 'ERR_INTERNET_DISCONNECTED', 'ERR_NETWORK_CHANGED',
]);
const CONN_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ECONNABORTED', 'EPIPE', 'UND_ERR_SOCKET',
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_SOCKET_NOT_CONNECTED',
]);

function collectProxyErrorSignals(err) {
  const codes = [];
  const names = [];
  const messages = [];
  const seen = new Set();
  const queue = [{ val: err, depth: 0 }];
  while (queue.length) {
    const { val, depth } = queue.shift();
    if (val == null || depth > 5 || seen.has(val)) continue;
    if (typeof val === 'string') { if (val.trim()) messages.push(val); continue; }
    if (typeof val !== 'object') continue;
    seen.add(val);
    if (typeof val.name === 'string' && val.name) names.push(val.name);
    if (typeof val.message === 'string' && val.message) messages.push(val.message);
    for (const rawCode of [val.code, val.errno]) {
      if (typeof rawCode === 'string') {
        const up = rawCode.trim().toUpperCase();
        if (SAFE_CODE_RE.test(up) && !codes.includes(up)) codes.push(up);
      }
    }
    if (val.cause !== undefined) queue.push({ val: val.cause, depth: depth + 1 });
    if (Array.isArray(val.errors)) {
      for (const inner of val.errors.slice(0, 4)) queue.push({ val: inner, depth: depth + 1 });
    }
  }
  return { codes, names, messages };
}

/** Extracts a safe, bounded failure cause without leaking URLs, credentials, keys, or headers. */
export function classifyProxyCause(err) {
  const { codes, names, messages } = collectProxyErrorSignals(err);
  const text = messages.join(' | ');
  const withCode = (label, c) => (c ? `${label} (${c})` : label);

  if (
    names.includes('AbortError') ||
    codes.includes('ABORT_ERR') ||
    (!codes.some((c) => CONN_CODES.has(c)) && /\b(?:operation was aborted|signal is aborted|request aborted|cancelled)\b/i.test(text))
  ) {
    return withCode('cancelled', codes.find((x) => x === 'ABORT_ERR'));
  }
  const tCode = codes.find((c) => TIMEOUT_CODES.has(c));
  if (tCode || names.includes('TimeoutError') || /\btimed?\s*out\b|\btimeout\b|ETIMEDOUT|UND_ERR_.*TIMEOUT/i.test(text)) {
    return withCode('timed out', tCode);
  }
  const dCode = codes.find((c) => DNS_CODES.has(c) || c.startsWith('ERR_DNS'));
  if (dCode || /ENOTFOUND|EAI_AGAIN|EAI_NODATA|EAI_NONAME|ERR_NAME_NOT_RESOLVED|\bgetaddrinfo\b|\bdns\b/i.test(text)) {
    return withCode('DNS lookup failed', dCode);
  }
  const tlsCode = codes.find((c) => TLS_CODES.has(c) || c.startsWith('ERR_CERT_') || c.startsWith('ERR_TLS_') || c.startsWith('ERR_SSL_'));
  if (tlsCode || /\b(?:tls|ssl|cert(?:ificate)?|self[- ]signed|unable to verify)\b|ERR_CERT_|ERR_TLS_|ERR_SSL_/i.test(text)) {
    return withCode('TLS error', tlsCode);
  }
  const offCode = codes.find((c) => OFFLINE_CODES.has(c));
  if (offCode || /\boffline\b|ERR_INTERNET_DISCONNECTED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|network is unreachable/i.test(text)) {
    return withCode('network unreachable', offCode);
  }
  const connCode = codes.find((c) => CONN_CODES.has(c));
  if (connCode || /ECONNREFUSED|ECONNRESET|ECONNABORTED|EPIPE|UND_ERR_SOCKET|connection\s+(?:refused|reset|closed|aborted)|socket hang up|other side closed/i.test(text)) {
    const refused = connCode === 'ECONNREFUSED' || connCode === 'ERR_CONNECTION_REFUSED' || /refused/i.test(text);
    return withCode(refused ? 'connection refused' : 'connection reset or closed', connCode);
  }
  return withCode('network error', codes[0]);
}

/**
 * Handles one proxied request (already past the loopback and X-OGS checks).
 * @returns {Promise<void>}
 */
export async function handleProxy(req, res, keys, opts = {}) {
  const startedAt = Date.now();
  const logFn = typeof opts?.onLog === 'function' ? opts.onLog : (entry) => console.warn('[provider-proxy]', JSON.stringify(entry));
  const emitError = (provider, host, status, cause) => {
    recordDiagEvent({ op: 'proxy', kind: 'error', code: `${provider || 'unknown'}:${String(cause ?? '').slice(0, 40)}`, status, ms: Date.now() - startedAt });
    try {
      logFn({
        event: 'proxy-error',
        provider: provider || 'unknown',
        host: host || 'unknown',
        status,
        ms: Date.now() - startedAt,
        cause: String(cause ?? '').slice(0, 240),
      });
    } catch { /* logging must never break proxy response */ }
  };
  const fail = (status, msg, extra) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: msg, ...extra }));
  };
  let target;
  try { target = new URL(String(req.headers['x-ogs-target'] ?? '')); } catch { return fail(400, 'bad target'); }
  // https, the default port, no credentials in the URL, and a host from the list: nothing else is ever contacted.
  const provider = KEYED_HOSTS[target.hostname.toLowerCase()];
  if (target.protocol !== 'https:' || target.port !== '' || target.username || target.password || !provider) {
    return fail(403, `host not allowed: ${target.hostname || 'unknown'}`);
  }
  const method = String(req.headers['x-ogs-method'] ?? 'GET').toUpperCase();
  if (!METHODS.has(method)) return fail(400, 'bad method');
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQUEST.test(k) && typeof v === 'string') headers[k] = v;
  if (req.headers['x-ogs-auth'] === '1') {
    const key = await keys.get(provider);
    if (!key) {
      emitError(provider, target.hostname, 401, 'missing stored key');
      return fail(401, `No ${provider} key is stored. Add it in Settings.`);
    }
    Object.assign(headers, authHeaders(provider, key));
  }
  const hasBody = method !== 'GET' && method !== 'DELETE';
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  let upstream;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      redirect: 'manual',
      signal: abort.signal,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    });
  } catch (err) {
    // Never the request (it carries the key): only that the provider was not reached and a safe cause.
    const cause = classifyProxyCause(err);
    emitError(provider, target.hostname, 502, cause);
    return fail(502, `Could not reach ${target.hostname} (${cause})`, { cause });
  }
  if (upstream.status >= 400) {
    emitError(provider, target.hostname, upstream.status, `http ${upstream.status}`);
  } else {
    recordDiagEvent({ op: 'proxy', kind: 'ok', code: provider, status: upstream.status, ms: Date.now() - startedAt });
  }
  res.statusCode = upstream.status;
  upstream.headers.forEach((v, k) => { if (!DROP_RESPONSE.test(k)) res.setHeader(k, v); });
  res.setHeader('Cache-Control', 'no-store');
  if (!upstream.body) return void res.end();
  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}
