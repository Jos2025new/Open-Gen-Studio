import { HttpError, NetworkError, isAbort } from '../../lib/http';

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

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const URL_CREDS_RE = /(https?:\/\/)([^:@\s/]+):([^@\s/]+)@/gi;
const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const AUTH_HEADER_RE = /\b(Authorization|Proxy-Authorization|X-Api-Key|X-Auth-Token|Cookie|Set-Cookie)(["']?\s*[:=]\s*)[^\r\n]+/gi;
const SECRET_KV_RE = /([A-Za-z0-9_.-]*(?:access_?token|refresh_?token|id_?token|auth_?token|api_?key|apikey|secret|password|passwd|session_?(?:id|token)|cookie|token))(["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"'&,;}{)\]]+)/gi;
const KNOWN_TOKEN_RE = /\b(?:(?:sk|pk|rk|ak)-(?:or-v\d+-|ant-|proj-)?[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|nvapi-[A-Za-z0-9_-]{12,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
const QUERY_SECRET_RE = /([?&](?:key|api_?key|apikey|token|access_token|secret)=)([^&#\s]+)/gi;

/** Sanitizes provider error text/metadata, redacting keys/tokens/headers and bounding length. */
function sanitizeErrorText(input: unknown, maxChars = 400): string {
  const raw = String(input ?? '').replace(ANSI_RE, '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const clean = raw
    .replace(URL_CREDS_RE, '$1[REDACTED]@')
    .replace(QUERY_SECRET_RE, '$1[REDACTED]')
    .replace(AUTH_SCHEME_RE, '$1 [REDACTED]')
    .replace(AUTH_HEADER_RE, '$1$2[REDACTED]')
    .replace(SECRET_KV_RE, '$1$2[REDACTED]')
    .replace(KNOWN_TOKEN_RE, '[REDACTED_KEY]');
  return clean.length <= maxChars ? clean : `${clean.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/** Extracts sanitized OpenRouter `metadata.raw`/`provider_name` or proxy `cause` from an error body (<= 400 chars). */
export function extractHttpErrorDetail(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as Record<string, unknown>;
  const errObj = b.error && typeof b.error === 'object' ? (b.error as Record<string, unknown>) : undefined;
  const meta = (errObj?.metadata && typeof errObj.metadata === 'object'
    ? errObj.metadata
    : b.metadata && typeof b.metadata === 'object'
      ? b.metadata
      : undefined) as Record<string, unknown> | undefined;

  const providerName = typeof meta?.provider_name === 'string' ? sanitizeErrorText(meta.provider_name, 80) : '';
  const rawVal = meta?.raw;
  const rawText = typeof rawVal === 'string'
    ? sanitizeErrorText(rawVal, 400)
    : rawVal && typeof rawVal === 'object'
      ? sanitizeErrorText(JSON.stringify(rawVal), 400)
      : '';

  if (providerName && rawText) {
    const combined = rawText.toLowerCase().includes(providerName.toLowerCase()) ? rawText : `${providerName}: ${rawText}`;
    return sanitizeErrorText(combined, 400);
  }
  if (rawText) return rawText;
  if (providerName) return `Upstream provider: ${providerName}`;
  if (typeof b.cause === 'string' && b.cause.trim()) return sanitizeErrorText(b.cause, 400);
  return undefined;
}

/** Attaches sanitized extended detail onto an HttpError when metadata.raw, provider_name, or proxy cause is present. */
export function withHttpErrorDetail(err: HttpError): HttpError {
  const detail = extractHttpErrorDetail(err.body);
  return detail ? Object.assign(err, { detail }) : err;
}

function safeErrorCode(raw: unknown): string | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  return /^[A-Za-z0-9._:-]{1,48}$/.test(clean) ? clean : undefined;
}

export interface ProviderErrorSummary {
  status?: number;
  errorCode?: string;
  cause: string;
  detail?: string;
}

/** Summarizes any LLM provider failure into safe fields for `app.log` and `NoticeFeedItem.detail`. */
export function summarizeProviderError(err: unknown): ProviderErrorSummary {
  if (err instanceof ProviderNetworkError) {
    return {
      errorCode: err.code ?? err.kind,
      cause: sanitizeErrorText(err.diagnostic || err.message, 240),
    };
  }
  if (err instanceof HttpError) {
    const body = err.body && typeof err.body === 'object' ? (err.body as Record<string, unknown>) : undefined;
    const inner = body?.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : undefined;
    const detail = extractHttpErrorDetail(err.body) ?? (typeof (err as { detail?: unknown }).detail === 'string' ? sanitizeErrorText((err as { detail?: string }).detail, 400) : undefined);
    const errorCode = safeErrorCode(inner?.code ?? body?.code ?? inner?.type ?? body?.type) ?? `http_${err.status}`;
    const cause = sanitizeErrorText(detail ? `${err.message} — ${detail}` : err.message, 240);
    return { status: err.status, errorCode, cause, ...(detail ? { detail } : {}) };
  }
  if (err instanceof NetworkError) {
    return { errorCode: 'network_error', cause: sanitizeErrorText(err.message, 240) };
  }
  const rawMsg = err instanceof Error
    ? err.message
    : err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : err;
  return { cause: sanitizeErrorText(rawMsg, 240) };
}
