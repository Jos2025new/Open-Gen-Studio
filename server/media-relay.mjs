// Shared media-relay and static-proxy middlewares for both Vite dev/preview and standalone Node server.
import { HOST_NOT_ALLOWED, TOO_MANY_REDIRECTS, mediaUrlAllowed, nextHop } from '../src/lib/mediaHosts.ts';
import { recordDiagEvent } from './host-diag.mjs';

export const PROXY_PREFIXES = [
  ['/x/atlas-static', 'https://static.atlascloud.ai'],
  ['/x/fal-web', 'https://fal.ai'],
];

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MiB
export const MAX_STATIC_PROXY_BYTES = 10 * 1024 * 1024; // 10 MiB

const SAFE_MEDIA_CT = /^(image|video|audio|model)\/|^application\/(octet-stream|zip)\b/i;
const SAFE_STATIC_CT = /^(application\/json|text\/plain|application\/octet-stream|image\/(png|jpeg|webp|gif|avif))\b/i;
const MAX_SAME_ORIGIN_REDIRECTS = 3;

export async function readBodyWithLimit(upstream, maxBytes) {
  const lenHeader = upstream.headers.get('content-length');
  if (lenHeader) {
    const parsed = Number(lenHeader);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      await upstream.body?.cancel?.().catch(() => undefined);
      return { tooLarge: true };
    }
  }
  if (!upstream.body) {
    const buf = new Uint8Array(await upstream.arrayBuffer());
    return buf.byteLength > maxBytes ? { tooLarge: true } : { body: buf };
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
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return { body: out };
}

export async function mediaRelayMiddleware(req, res, next) {
  const reqUrl = req.url;
  if (!reqUrl?.startsWith('/x/media?')) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('method not allowed');
  }
  const target = new URL(reqUrl, 'http://local').searchParams.get('url') ?? '';
  let url;
  try { url = new URL(target); } catch { res.statusCode = 400; return res.end('bad url'); }
  if (!mediaUrlAllowed(url)) {
    recordDiagEvent({ op: 'media', kind: 'error', code: 'host_not_allowed', status: 403 });
    res.statusCode = 403;
    return res.end(HOST_NOT_ALLOWED);
  }

  // Redirects are followed manually so every hop passes the same https + allow-list check.
  const startedAt = Date.now();
  const signal = AbortSignal.timeout(30_000);
  let upstream = await fetch(url, { method: req.method, redirect: 'manual', signal }).catch(() => null);
  for (let hop = 1; upstream && upstream.status >= 300 && upstream.status < 400 && upstream.headers.get('location'); hop++) {
    const step = nextHop(url, upstream.headers.get('location'), hop);
    if ('tooMany' in step) {
      recordDiagEvent({ op: 'media', kind: 'error', code: 'too_many_redirects', status: 508, ms: Date.now() - startedAt });
      res.statusCode = 508;
      return res.end(TOO_MANY_REDIRECTS);
    }
    if ('refused' in step) {
      recordDiagEvent({ op: 'media', kind: 'error', code: 'redirect_refused', status: 403, ms: Date.now() - startedAt });
      res.statusCode = 403;
      return res.end(`${HOST_NOT_ALLOWED}: ${step.refused}`);
    }
    url = step.url;
    upstream = await fetch(url, { method: req.method, redirect: 'manual', signal }).catch(() => null);
  }
  if (!upstream?.ok) {
    const status = upstream?.status ?? 502;
    recordDiagEvent({ op: 'media', kind: 'error', code: 'upstream_failed', status, ms: Date.now() - startedAt });
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('upstream failed');
  }

  let body = null;
  if (req.method !== 'HEAD') {
    if (!upstream.body) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('upstream failed');
    }
    try {
      const read = await readBodyWithLimit(upstream, MAX_MEDIA_BYTES);
      if ('tooLarge' in read) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end('media too large');
      }
      body = read.body;
    } catch {
      res.statusCode = 504;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('media download timed out');
    }
  }

  const type = upstream.headers.get('content-type') ?? '';
  res.setHeader('Content-Type', SAFE_MEDIA_CT.test(type) ? type : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  recordDiagEvent({ op: 'media', kind: 'ok', code: 'relay', status: 200, ms: Date.now() - startedAt });
  res.end(body ?? undefined);
}

export async function staticProxyMiddleware(req, res, next) {
  const reqUrl = req.url ?? '';
  const match = PROXY_PREFIXES.find(([prefix]) => reqUrl.startsWith(`${prefix}/`) || reqUrl === prefix);
  if (!match) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('method not allowed');
  }
  const [prefix, targetOrigin] = match;
  const suffix = reqUrl.slice(prefix.length) || '/';
  const signal = AbortSignal.timeout(30_000);
  let url;
  try { url = new URL(suffix, targetOrigin); } catch {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('bad url');
  }
  if (url.origin !== targetOrigin) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('forbidden origin');
  }

  // Never follow redirects to arbitrary origins (prevents SSRF to 127.0.0.1 / LAN / metadata).
  let upstream = await fetch(url, { method: req.method, redirect: 'manual', signal }).catch(() => null);
  for (let hop = 1; upstream && upstream.status >= 300 && upstream.status < 400 && upstream.headers.get('location'); hop++) {
    if (hop > MAX_SAME_ORIGIN_REDIRECTS) {
      res.statusCode = 508;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end(TOO_MANY_REDIRECTS);
    }
    let nextUrl;
    try { nextUrl = new URL(upstream.headers.get('location'), url); } catch { nextUrl = null; }
    if (!nextUrl || nextUrl.origin !== targetOrigin) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('upstream redirect blocked');
    }
    url = nextUrl;
    upstream = await fetch(url, { method: req.method, redirect: 'manual', signal }).catch(() => null);
  }
  if (!upstream) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('upstream failed');
  }

  let body = null;
  if (req.method !== 'HEAD') {
    try {
      const read = await readBodyWithLimit(upstream, MAX_STATIC_PROXY_BYTES);
      if ('tooLarge' in read) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end('upstream payload too large');
      }
      body = read.body;
    } catch {
      res.statusCode = 504;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.end('upstream timed out');
    }
  }

  res.statusCode = upstream.status;
  const ct = upstream.headers.get('content-type') ?? '';
  res.setHeader('Content-Type', SAFE_STATIC_CT.test(ct) ? ct : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body ?? undefined);
}
