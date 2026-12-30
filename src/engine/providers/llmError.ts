import { NetworkError, isAbort } from '../../lib/http';

export type NetworkErrorKind = 'timeout' | 'dns' | 'tls' | 'connection' | 'offline' | 'abort' | 'unknown';

export interface NetworkErrorDiagnosis {
  kind: NetworkErrorKind;
  code?: string;
  summary: string;
  detail: string;
}

export class ProviderNetworkError extends NetworkError {
  readonly kind: NetworkErrorKind;
  readonly code?: string;
  readonly diagnostic: string;

  constructor(message: string, diagnosis: NetworkErrorDiagnosis) {
    super(message);
    this.name = 'ProviderNetworkError';
    this.kind = diagnosis.kind;
    this.code = diagnosis.code;
    this.diagnostic = diagnosis.detail;
  }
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

function collectErrorSignals(err: unknown): { codes: string[]; names: string[]; messages: string[] } {
  const codes: string[] = [];
  const names: string[] = [];
  const messages: string[] = [];
  const seen = new Set<unknown>();
  const queue: Array<{ val: unknown; depth: number }> = [{ val: err, depth: 0 }];

  while (queue.length) {
    const { val, depth } = queue.shift()!;
    if (val == null || depth > 5 || seen.has(val)) continue;
    if (typeof val === 'string') {
      if (val.trim()) messages.push(val);
      continue;
    }
    if (typeof val !== 'object') continue;
    seen.add(val);
    const rec = val as Record<string, unknown>;
    if (typeof rec.name === 'string' && rec.name) names.push(rec.name);
    if (typeof rec.message === 'string' && rec.message) messages.push(rec.message);
    for (const rawCode of [rec.code, rec.errno]) {
      if (typeof rawCode === 'string') {
        const up = rawCode.trim().toUpperCase();
        if (SAFE_CODE_RE.test(up) && !codes.includes(up)) codes.push(up);
      }
    }
    if (rec.cause !== undefined) queue.push({ val: rec.cause, depth: depth + 1 });
    if (Array.isArray(rec.errors)) {
      for (const inner of rec.errors.slice(0, 4)) queue.push({ val: inner, depth: depth + 1 });
    }
  }
  return { codes, names, messages };
}

function withCode(summary: string, code?: string): NetworkErrorDiagnosis['detail'] {
  return code ? `${summary} (${code})` : summary;
}

/** Extracts a safe, bounded network failure diagnosis without leaking URLs, keys, or headers. */
export function classifyNetworkError(err: unknown, opts?: { online?: boolean }): NetworkErrorDiagnosis {
  const { codes, names, messages } = collectErrorSignals(err);
  const text = messages.join(' | ');
  const code = codes[0];
  const online = opts?.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  if (
    isAbort(err) ||
    names.includes('AbortError') ||
    codes.includes('ABORT_ERR') ||
    (!codes.some((c) => CONN_CODES.has(c)) && /\b(?:operation was aborted|signal is aborted|request aborted|^aborted$)\b/i.test(text.trim()))
  ) {
    const c = codes.find((x) => x === 'ABORT_ERR');
    const summary = 'request aborted';
    return { kind: 'abort', ...(c ? { code: c } : {}), summary, detail: withCode(summary, c) };
  }

  const timeoutCode = codes.find((c) => TIMEOUT_CODES.has(c));
  if (
    timeoutCode ||
    names.includes('TimeoutError') ||
    /\btimed?\s*out\b|\btimeout\b|ETIMEDOUT|UND_ERR_.*TIMEOUT/i.test(text)
  ) {
    const summary = 'connection timed out';
    return { kind: 'timeout', ...(timeoutCode ? { code: timeoutCode } : {}), summary, detail: withCode(summary, timeoutCode) };
  }

  const dnsCode = codes.find((c) => DNS_CODES.has(c) || c.startsWith('ERR_DNS'));
  if (
    dnsCode ||
    /ENOTFOUND|EAI_AGAIN|EAI_NODATA|EAI_NONAME|ERR_NAME_NOT_RESOLVED|\bgetaddrinfo\b|\bdns\b/i.test(text)
  ) {
    const summary = 'DNS lookup failed';
    return { kind: 'dns', ...(dnsCode ? { code: dnsCode } : {}), summary, detail: withCode(summary, dnsCode) };
  }

  const tlsCode = codes.find((c) => TLS_CODES.has(c) || c.startsWith('ERR_CERT_') || c.startsWith('ERR_TLS_') || c.startsWith('ERR_SSL_'));
  if (
    tlsCode ||
    /\b(?:tls|ssl|cert(?:ificate)?|self[- ]signed|unable to verify)\b|ERR_CERT_|ERR_TLS_|ERR_SSL_/i.test(text)
  ) {
    const summary = 'TLS/certificate error';
    return { kind: 'tls', ...(tlsCode ? { code: tlsCode } : {}), summary, detail: withCode(summary, tlsCode) };
  }

  const offlineCode = codes.find((c) => OFFLINE_CODES.has(c));
  if (
    online === false ||
    offlineCode ||
    /\boffline\b|ERR_INTERNET_DISCONNECTED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|internet disconnected|network is unreachable/i.test(text)
  ) {
    const summary = 'no network connection (offline)';
    return { kind: 'offline', ...(offlineCode ? { code: offlineCode } : {}), summary, detail: withCode(summary, offlineCode) };
  }

  const connCode = codes.find((c) => CONN_CODES.has(c));
  if (
    connCode ||
    /ECONNREFUSED|ECONNRESET|ECONNABORTED|EPIPE|UND_ERR_SOCKET|connection\s+(?:refused|reset|closed|aborted)|socket hang up|other side closed/i.test(text)
  ) {
    const refused = connCode === 'ECONNREFUSED' || connCode === 'ERR_CONNECTION_REFUSED' || /refused/i.test(text);
    const summary = refused ? 'connection refused' : 'connection closed or reset';
    return { kind: 'connection', ...(connCode ? { code: connCode } : {}), summary, detail: withCode(summary, connCode) };
  }

  const summary = 'network request failed';
  return { kind: 'unknown', ...(code ? { code } : {}), summary, detail: withCode(summary, code) };
}

export function formatProviderNetworkError(
  providerLabel: string,
  err: unknown,
  opts?: { online?: boolean },
): ProviderNetworkError {
  const diagnosis = classifyNetworkError(err, opts);
  return new ProviderNetworkError(`Could not reach ${providerLabel}: ${diagnosis.detail}.`, diagnosis);
}
