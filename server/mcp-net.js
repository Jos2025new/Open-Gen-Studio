// Network, SSRF (full 128-bit IPv6 + IANA IPv4 CIDR), DNS-pinned HTTP(S) client, and incremental SSE JSON-RPC parser for MCP.
import { lookup as defaultDnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIPv4, isIPv6 } from 'node:net';
import { StringDecoder } from 'node:string_decoder';

export const MCP_MAX_LINE_BYTES = 2 * 1024 * 1024;
export const MCP_RPC_TIMEOUT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const FORBIDDEN_REQ_HEADERS = new Set(['host', 'content-length', 'transfer-encoding', 'connection', 'cookie', 'upgrade', 'te']);

const MAX_WWW_AUTH_CHARS = 2048;

function stripControlAndBidi(raw, maxLen = 512) {
  return String(raw || '')
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/** Linear O(n) RFC 9728 / RFC 6750 Bearer challenge parser (safe against ReDoS, quoted-scheme spoofing, and multi-challenge overwrite). */
export function parseWwwAuthenticateBearer(headerValue) {
  if (typeof headerValue !== 'string' || !headerValue.trim()) return null;
  const s = headerValue.slice(0, MAX_WWW_AUTH_CHARS);
  const len = s.length;
  let i = 0;

  const skipWsComma = () => {
    while (i < len && (s[i] === ' ' || s[i] === '\t' || s[i] === ',')) i++;
  };
  const readToken = () => {
    const start = i;
    while (i < len && /[a-zA-Z0-9_.-]/.test(s[i])) i++;
    return s.slice(start, i);
  };
  const readQuoted = () => {
    i++; // opening quote
    let out = '';
    while (i < len && s[i] !== '"') {
      if (s[i] === '\\' && i + 1 < len) { i++; out += s[i++]; }
      else out += s[i++];
    }
    if (i < len && s[i] === '"') i++;
    return out;
  };
  const readUnquoted = () => {
    const start = i;
    while (i < len && s[i] !== ',' && s[i] !== ' ' && s[i] !== '\t') i++;
    return s.slice(start, i);
  };

  while (i < len) {
    skipWsComma();
    if (i >= len) break;
    const scheme = readToken();
    if (!scheme) { i++; continue; }
    while (i < len && (s[i] === ' ' || s[i] === '\t')) i++;
    const isBearer = scheme.toLowerCase() === 'bearer';
    const params = Object.create(null);

    // Parse auth-params belonging ONLY to this challenge; stop when a new scheme token (not followed by '=') starts.
    while (i < len) {
      while (i < len && (s[i] === ' ' || s[i] === '\t')) i++;
      if (i >= len) break;
      if (s[i] === ',') { i++; continue; }
      const save = i;
      const key = readToken();
      if (!key) { i++; continue; }
      while (i < len && (s[i] === ' ' || s[i] === '\t')) i++;
      if (i >= len || s[i] !== '=') {
        // Rewind: this token starts the next challenge scheme.
        i = save;
        break;
      }
      i++; // '='
      while (i < len && (s[i] === ' ' || s[i] === '\t')) i++;
      const val = i < len && s[i] === '"' ? readQuoted() : readUnquoted();
      if (isBearer) {
        const lower = key.toLowerCase();
        if (!(lower in params)) params[lower] = val;
      }
    }

    if (isBearer) {
      let resourceMetadataUrl;
      if (typeof params.resource_metadata === 'string' && params.resource_metadata.trim()) {
        const cleaned = stripControlAndBidi(params.resource_metadata, 512);
        const valid = validateMcpUrl(cleaned, { allowQuery: false });
        if (valid.ok) resourceMetadataUrl = valid.url;
      }
      return {
        scheme: 'Bearer',
        resourceMetadataUrl,
        realm: params.realm ? stripControlAndBidi(params.realm, 128) : undefined,
        scope: params.scope ? stripControlAndBidi(params.scope, 256) : undefined,
        error: params.error ? stripControlAndBidi(params.error, 128) : undefined,
      };
    }
  }
  return null;
}

/** Structured HTTP error preserving status and validated RFC 9728 WWW-Authenticate metadata. */
export class McpHttpError extends Error {
  constructor(status, statusText, body = '', wwwAuthenticate = '') {
    const safeAuth = typeof wwwAuthenticate === 'string' ? wwwAuthenticate.slice(0, MAX_WWW_AUTH_CHARS) : '';
    const bearer = status === 401 ? parseWwwAuthenticateBearer(safeAuth) : null;
    const summary = status === 401
      ? (bearer?.resourceMetadataUrl
          ? `MCP server requires OAuth/Bearer authentication (401; resource_metadata: ${bearer.resourceMetadataUrl}).`
          : 'MCP server requires authentication (HTTP 401). Provide a Bearer token.')
      : `MCP HTTP ${status}: ${stripControlAndBidi(body, 240) || stripControlAndBidi(statusText, 120) || 'Error'}`;
    super(summary);
    this.name = 'McpHttpError';
    this.status = status;
    this.statusText = stripControlAndBidi(statusText, 120);
    this.body = stripControlAndBidi(body, 1024);
    this.wwwAuthenticate = stripControlAndBidi(safeAuth, MAX_WWW_AUTH_CHARS);
    this.resourceMetadataUrl = bearer?.resourceMetadataUrl;
    this.code = status === 401 ? 'auth_required' : 'http_error';
  }
}

/** Structured JSON-RPC 2.0 error preserving numeric code and data payload (e.g. -32022 supported versions). */
export class McpRpcError extends Error {
  constructor(code, message, data = undefined) {
    super(message || `MCP error ${code ?? ''}`.trim());
    this.name = 'McpRpcError';
    this.code = typeof code === 'number' ? code : -32000;
    this.data = data;
  }
}

/** Extracts `data.supported` version strings from a -32022 UnsupportedProtocolVersionError. */
export function extractSupportedVersions(err) {
  if (!(err instanceof McpRpcError) || err.code !== -32022) return null;
  const list = err.data && typeof err.data === 'object' ? err.data.supported : null;
  if (!Array.isArray(list)) return null;
  return list.filter((v) => typeof v === 'string' && v.trim().length > 0);
}

function parseIpv4ToUint32(ip) {
  if (!isIPv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function isPrivateOrReservedIpv4Num(n) {
  const a = (n >>> 24) & 0xff;
  const b = (n >>> 16) & 0xff;
  const c = (n >>> 8) & 0xff;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

/** Parses any valid IPv6 literal (including :: compression, leading zeros, zone IDs, and embedded IPv4 tail) into 128-bit BigInt. */
export function parseIpv6ToBigInt(raw) {
  const clean = String(raw || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!isIPv6(clean)) return null;
  let work = clean;
  const lastColon = work.lastIndexOf(':');
  if (lastColon !== -1 && work.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4ToUint32(work.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    work = `${work.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = work.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8) return null;
  let out = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out = (out << 16n) | BigInt(parseInt(g, 16));
  }
  return out;
}

const IPV6_GLOBAL_EXCEPTIONS = [
  ['2001::', 32],       // Teredo / IETF protocol assignments
  ['2001:2::', 48],     // Benchmarking
  ['2001:3::', 32],     // AMT
  ['2001:4:112::', 48], // AS112-v6
  ['2001:10::', 28],    // ORCHID
  ['2001:20::', 28],    // ORCHIDv2
  ['2001:30::', 28],    // Drone Remote ID
  ['2001:db8::', 32],   // Documentation
  ['2002::', 16],       // 6to4 (can embed private IPv4)
  ['3fff::', 20],       // Documentation (RFC 9637)
].map(([addr, prefix]) => {
  const base = parseIpv6ToBigInt(addr);
  const shift = BigInt(128 - prefix);
  return { net: base >> shift, shift };
});

/** Full 128-bit IANA non-global IPv4/IPv6 check (IPv6 requires Global Unicast 2000::/3 minus special-purpose sub-blocks). */
export function isPrivateOrReservedIp(ip) {
  const bare = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!bare) return true;
  const v4 = parseIpv4ToUint32(bare);
  if (v4 !== null) return isPrivateOrReservedIpv4Num(v4);
  const v6 = parseIpv6ToBigInt(bare);
  if (v6 !== null) {
    // Allowlist: only Global Unicast 2000::/3 (top 3 bits === 001) can be public.
    if ((v6 >> 125n) !== 1n) return true;
    for (const { net, shift } of IPV6_GLOBAL_EXCEPTIONS) {
      if ((v6 >> shift) === net) return true;
    }
    return false;
  }
  return false;
}

function isPrivateOrReservedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  return isPrivateOrReservedIp(h);
}

/** Validates an MCP HTTP(S) URL: loopback allows http(s), remote requires https, rejects private/reserved hosts and manual query strings. */
export function validateMcpUrl(raw, { allowQuery = false } = {}) {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'MCP server URL is required.' };
  let u;
  try { u = new URL(raw.trim()); } catch { return { ok: false, error: 'Invalid MCP server URL.' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'MCP URL must use http:// or https://.' };
  }
  if (u.username || u.password) {
    return { ok: false, error: 'MCP URL must not contain embedded credentials.' };
  }
  if (!allowQuery && (u.search || u.hash)) {
    return { ok: false, error: 'MCP URL must not include query parameters or fragments (use the Bearer token field for auth).' };
  }
  const hostRaw = u.hostname.toLowerCase();
  const hostNoDot = hostRaw.replace(/\.+$/, '');
  if (LOOPBACK_HOSTS.has(hostRaw) && hostRaw === hostNoDot) return { ok: true, url: u.href, loopback: true };
  if (hostNoDot === 'localhost') {
    return { ok: false, error: 'Use canonical localhost without trailing dots.' };
  }
  if (u.protocol !== 'https:') {
    return { ok: false, error: 'Remote MCP servers must use https:// (http:// is allowed only on localhost/127.0.0.1).' };
  }
  if (isPrivateOrReservedHost(hostRaw)) {
    return { ok: false, error: 'Private, link-local, multicast, or reserved host addresses are not allowed.' };
  }
  return { ok: true, url: u.href, loopback: false };
}

/** Filters forbidden hop-by-hop/control headers, deduplicates case-insensitively (last wins), and rejects CRLF/NUL injection. */
export function sanitizeOutgoingHeaders(rawHeaders = {}) {
  const out = {};
  const seenLower = new Map();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (typeof k !== 'string' || typeof v !== 'string') continue;
    const key = k.trim();
    const lower = key.toLowerCase();
    if (!key || FORBIDDEN_REQ_HEADERS.has(lower)) continue;
    if (/[\r\n\0]/.test(key) || /[\r\n\0]/.test(v)) {
      throw new Error(`Invalid control characters in HTTP header "${key}".`);
    }
    const prevKey = seenLower.get(lower);
    if (prevKey && prevKey !== key) delete out[prevKey];
    seenLower.set(lower, key);
    out[key] = v;
  }
  return out;
}

export function isValidMcpSessionId(sid) {
  return typeof sid === 'string' && sid.length > 0 && sid.length <= 256 && !/[\r\n\0\x00-\x1f\x7f]/.test(sid);
}

/** Validates a JSON-RPC 2.0 response message strictly against expected id. */
export function validateJsonRpcResponse(msg, expectId) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return null;
  if (msg.jsonrpc !== '2.0') return null;
  if (expectId !== undefined && msg.id !== expectId) return null;
  if (!('result' in msg) && !('error' in msg)) return null;
  return msg;
}

function tryExtractSseEvent(block, expectId) {
  const dataLines = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
  }
  if (!dataLines.length) return null;
  try {
    const parsed = JSON.parse(dataLines.join('\n'));
    return validateJsonRpcResponse(parsed, expectId);
  } catch {
    return null;
  }
}

/**
 * Resolves DNS once for remote hosts, validates every IP (128-bit), pins the socket directly to the validated IP,
 * and supports incremental SSE JSON-RPC resolution (closing immediately once the matching `id` arrives).
 */
export async function pinnedHttpPost(
  urlStr,
  headers,
  bodyStr,
  { signal, timeoutMs = MCP_RPC_TIMEOUT_MS, maxBytes = MCP_MAX_LINE_BYTES, dnsLookupFn = defaultDnsLookup, skipIpCheck = false, expectJsonRpcId = undefined } = {},
) {
  const u = new URL(urlStr);
  const host = u.hostname.toLowerCase();
  const bare = host.replace(/^\[|\]$/g, '');
  const isLoopback = LOOPBACK_HOSTS.has(host);
  const isIpLiteral = isIPv4(bare) || isIPv6(bare);

  let pinnedList = null;
  if (!isLoopback) {
    if (isIpLiteral) {
      if (!skipIpCheck && isPrivateOrReservedIp(bare)) {
        throw new Error('MCP host resolves to a private, loopback, or reserved address.');
      }
      pinnedList = [{ address: bare, family: isIPv6(bare) ? 6 : 4 }];
    } else {
      const records = await dnsLookupFn(bare, { all: true }).catch(() => null);
      if (!records || !records.length) throw new Error(`Could not resolve MCP host "${bare}".`);
      for (const rec of records) {
        if ((!isIPv4(rec.address) && !isIPv6(rec.address)) || (!skipIpCheck && isPrivateOrReservedIp(rec.address))) {
          throw new Error('MCP host resolves to a private, loopback, or reserved address.');
        }
      }
      pinnedList = records.map((r) => ({ address: r.address, family: r.family || (isIPv6(r.address) ? 6 : 4) }));
    }
  }

  const transport = u.protocol === 'https:' ? https : http;
  const bodyBuf = Buffer.from(bodyStr, 'utf8');
  const cleanHeaders = sanitizeOutgoingHeaders(headers);

  const attempt = (pinned) => new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn(val);
    };

    const req = transport.request(
      {
        protocol: u.protocol,
        hostname: bare,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: {
          ...cleanHeaders,
          Host: u.host,
          'Content-Length': String(bodyBuf.byteLength),
        },
        ...(u.protocol === 'https:' && !isIpLiteral ? { servername: bare } : {}),
        ...(pinned
          ? {
              lookup: (_h, opts, cb) => {
                if (typeof opts === 'function') return opts(null, pinned.address, pinned.family);
                if (opts && opts.all) return cb(null, [{ address: pinned.address, family: pinned.family }]);
                return cb(null, pinned.address, pinned.family);
              },
            }
          : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return done(reject, new Error('MCP server returned a redirect, which is blocked for security.'));
        }
        const ct = String(res.headers['content-type'] ?? '').toLowerCase();
        const isSse = expectJsonRpcId !== undefined && status >= 200 && status < 300 && ct.includes('text/event-stream');
        const chunks = [];
        const sseDecoder = isSse ? new StringDecoder('utf8') : null;
        let sseBuf = '';
        let total = 0;

        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            return done(reject, new Error('MCP HTTP response exceeded size limit.'));
          }
          if (isSse && sseDecoder) {
            sseBuf += sseDecoder.write(chunk);
            let sep;
            while ((sep = sseBuf.search(/\r?\n\r?\n/)) !== -1) {
              const block = sseBuf.slice(0, sep);
              sseBuf = sseBuf.slice(sep).replace(/^\r?\n\r?\n/, '');
              const match = tryExtractSseEvent(block, expectJsonRpcId);
              if (match) {
                req.destroy();
                return done(resolve, {
                  status,
                  statusText: res.statusMessage ?? '',
                  headers: res.headers,
                  text: JSON.stringify(match),
                  jsonRpc: match,
                });
              }
            }
          } else {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          if (isSse && sseDecoder) {
            sseBuf += sseDecoder.end();
            const trailing = sseBuf.trim() ? tryExtractSseEvent(sseBuf, expectJsonRpcId) : null;
            return done(resolve, {
              status,
              statusText: res.statusMessage ?? '',
              headers: res.headers,
              text: trailing ? JSON.stringify(trailing) : '',
              jsonRpc: trailing,
            });
          }
          done(resolve, {
            status,
            statusText: res.statusMessage ?? '',
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', (err) => done(reject, err));
      },
    );

    const onAbort = () => {
      req.destroy();
      done(reject, new Error('MCP request aborted.'));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      req.destroy();
      done(reject, new Error(`MCP HTTP request timed out after ${timeoutMs / 1000}s.`));
    }, timeoutMs);

    req.on('error', (err) => done(reject, err));
    req.end(bodyBuf);
  });

  if (!pinnedList) return attempt(null);
  let lastErr;
  for (const pinned of pinnedList) {
    try {
      return await attempt(pinned);
    } catch (err) {
      lastErr = err;
      // Only fall back to next validated IP on network/socket connect errors, not HTTP/protocol errors.
      const code = err && typeof err === 'object' ? err.code : undefined;
      if (!code || !['ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'EADDRNOTAVAIL'].includes(String(code))) {
        throw err;
      }
    }
  }
  throw lastErr;
}
