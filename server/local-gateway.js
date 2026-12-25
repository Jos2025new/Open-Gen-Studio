// Loopback-only proxy for local OpenAI-compatible gateways (OmniRoute, FreeLLMAPI, Ollama, LM Studio, etc.).
// Never shares KEYED_HOSTS, never injects cloud API keys, and refuses redirects (no SSRF via 302).
import { Readable } from 'node:stream';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const METHODS = new Set(['GET', 'POST']);
const DROP_REQUEST = /^(host|connection|content-length|transfer-encoding|authorization|x-api-key|proxy-authorization|cookie|origin|referer|x-ogs.*|sec-.*|accept-encoding|keep-alive|upgrade)$/i;
const DROP_RESPONSE = /^(set-cookie|set-cookie2|access-control-.*|content-encoding|content-length|transfer-encoding|connection|keep-alive|www-authenticate|strict-transport-security)$/i;

/**
 * Validates that a local gateway target URL is http(s) on exact loopback,
 * carries no embedded credentials, and targets a /models or /chat/completions endpoint.
 * @param {string} rawUrl
 * @returns {{ ok: true; url: URL } | { ok: false; error: string }}
 */
export function validateLoopbackGatewayUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'Missing local gateway target URL.' };
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid local gateway URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: `Protocol not allowed for local gateway: ${url.protocol}` };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Credentials in local gateway URL are not allowed.' };
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    return { ok: false, error: `Only loopback hosts are allowed for local gateways (got ${url.hostname || 'unknown'}).` };
  }
  if (!url.pathname.endsWith('/models') && !url.pathname.endsWith('/chat/completions')) {
    return { ok: false, error: `Local gateway path must end with /models or /chat/completions (got ${url.pathname}).` };
  }
  return { ok: true, url };
}

/**
 * Handles one local gateway proxy call (already past the loopback and X-OGS checks in local-store.js).
 * @returns {Promise<void>}
 */
export async function handleLocalGatewayProxy(req, res) {
  const fail = (status, msg) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: msg }));
  };

  const rawMethod = req.headers['x-ogs-method'];
  const method = (rawMethod === undefined ? 'GET' : typeof rawMethod === 'string' ? rawMethod : '').toUpperCase();
  if (!METHODS.has(method)) {
    return fail(400, `Method not allowed for local gateway: ${method || 'invalid'}`);
  }

  const rawTarget = req.headers['x-ogs-target'];
  const check = validateLoopbackGatewayUrl(typeof rawTarget === 'string' ? rawTarget : '');
  if (!check.ok) {
    return fail(403, check.error);
  }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!DROP_REQUEST.test(k) && typeof v === 'string') headers[k] = v;
  }
  // Forward Authorization only when explicitly supplied for local gateway auth (e.g. OmniRoute/FreeLLMAPI).
  const localAuth = req.headers['x-ogs-local-auth'];
  if (typeof localAuth === 'string' && localAuth.trim() && !/[\r\n]/.test(localAuth)) {
    headers.Authorization = localAuth.trim();
  }

  const hasBody = method === 'POST';
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  let timer = null;
  let stream = null;
  const idleMs = method === 'GET' ? 15_000 : 120_000;
  const armTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      abort.abort();
      if (stream && !stream.destroyed) stream.destroy(new Error('Gateway body timed out'));
      if (!res.headersSent) fail(504, `Local gateway at ${check.url.host} timed out.`);
      else if (!res.writableEnded) res.destroy();
    }, idleMs);
    timer.unref?.();
  };
  armTimer();

  let upstream;
  try {
    upstream = await fetch(check.url, {
      method,
      headers,
      redirect: 'manual',
      signal: abort.signal,
      ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
    });
  } catch (err) {
    clearTimeout(timer);
    return fail(502, `Could not reach local gateway at ${check.url.host}${err?.name === 'AbortError' ? ' (timed out or cancelled)' : ''}`);
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    clearTimeout(timer);
    await upstream.body?.cancel?.().catch(() => undefined);
    return fail(502, 'Redirects are not allowed for local gateways.');
  }

  res.statusCode = upstream.status;
  upstream.headers.forEach((v, k) => {
    if (!DROP_RESPONSE.test(k)) res.setHeader(k, v);
  });
  res.setHeader('Cache-Control', 'no-store');
  if (!upstream.body) {
    clearTimeout(timer);
    return void res.end();
  }
  stream = Readable.fromWeb(upstream.body);
  stream.on('data', armTimer);
  stream.on('end', () => clearTimeout(timer));
  stream.on('close', () => clearTimeout(timer));
  stream.on('error', () => { clearTimeout(timer); res.destroy(); });
  res.on('close', () => clearTimeout(timer));
  stream.pipe(res);
}
