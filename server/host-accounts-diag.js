/** Bounded, secret-redacted per-turn diagnostics for server/host-accounts.js. */
import { firstLine } from './host-accounts-parse.js';

export const STDERR_RING_MAX_CHARS = 500;
const RAW_TAIL_LIMIT = 2048;
const MSG_STDERR_SNIPPET = 220;

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const AUTH_HEADER_RE = /\b(Authorization|Proxy-Authorization|X-Api-Key|X-Auth-Token|Cookie|Set-Cookie)(["']?\s*[:=]\s*)[^\r\n]+/gi;
const SECRET_KV_RE = /([A-Za-z0-9_.-]*(?:access_?token|refresh_?token|id_?token|auth_?token|api_?key|secret|password|passwd|session_?(?:id|token)|cookie|token))(["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"'&,;}{)\]]+)/gi;
const KNOWN_TOKEN_RE = /\b(?:(?:sk|pk|rk|ak)-(?:or-v\d+-|ant-|proj-)?[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|nvapi-[A-Za-z0-9_-]{12,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
const URL_CREDS_RE = /(https?:\/\/)([^:@\s/]+):([^@\s/]+)@/gi;

export function sanitizeDiagText(input) {
  const raw = String(input ?? '').replace(ANSI_RE, '');
  if (!raw) return '';
  return raw
    .replace(URL_CREDS_RE, '$1[REDACTED]@')
    .replace(AUTH_SCHEME_RE, '$1 [REDACTED]')
    .replace(AUTH_HEADER_RE, '$1$2[REDACTED]')
    .replace(SECRET_KV_RE, '$1$2[REDACTED]')
    .replace(KNOWN_TOKEN_RE, '[REDACTED_KEY]');
}

export function createTurnDiag(opts = {}) {
  const maxChars = Math.max(100, opts.stderrMaxChars ?? STDERR_RING_MAX_CHARS);
  let rawStderrTail = '';
  let rawStdoutTail = '';
  let lastCliEvent = '';
  let recognizedEvents = 0;
  let unrecognizedStdoutLines = 0;

  return {
    pushStderr(chunk) {
      const text = typeof chunk === 'string' ? chunk : chunk?.toString?.('utf8') ?? '';
      if (!text) return;
      rawStderrTail = (rawStderrTail + text).slice(-RAW_TAIL_LIMIT);
    },
    recordEvent(name) {
      if (!name) return;
      lastCliEvent = String(name).slice(0, 80);
      recognizedEvents += 1;
    },
    recordUnrecognizedStdout(line) {
      unrecognizedStdoutLines += 1;
      const text = typeof line === 'string' ? line.trim() : '';
      if (text) rawStdoutTail = (rawStdoutTail + (rawStdoutTail ? '\n' : '') + text).slice(-512);
    },
    getStderr() {
      const clean = sanitizeDiagText(rawStderrTail).trim();
      if (!clean) return '';
      if (clean.length <= maxChars) return clean;
      return `…${clean.slice(-(maxChars - 1))}`;
    },
    getUnrecognizedSample() {
      const clean = sanitizeDiagText(rawStdoutTail).trim();
      if (!clean) return '';
      return clean.length <= 240 ? clean : `…${clean.slice(-239)}`;
    },
    snapshot() {
      return {
        lastCliEvent: lastCliEvent || null,
        recognizedEvents,
        unrecognizedStdoutLines,
        stderr: this.getStderr(),
      };
    },
    formatContext({ includeStderr = true } = {}) {
      const stderr = includeStderr ? this.getStderr() : '';
      const parts = [];
      if (lastCliEvent) {
        parts.push(`last CLI event: ${lastCliEvent}`);
        if (unrecognizedStdoutLines > 0) {
          parts.push(`${unrecognizedStdoutLines} unrecognized stdout line${unrecognizedStdoutLines === 1 ? '' : 's'}`);
        }
      } else if (unrecognizedStdoutLines > 0) {
        parts.push(`received ${unrecognizedStdoutLines} unrecognized stdout line${unrecognizedStdoutLines === 1 ? '' : 's'}, no recognized CLI events`);
      } else if (!stderr) {
        parts.push('no stdout or stderr output received');
      } else {
        parts.push('no recognized CLI events');
      }
      if (stderr) {
        const oneLine = stderr.replace(/\s+/g, ' ').trim();
        const snippet = oneLine.length > MSG_STDERR_SNIPPET ? `…${oneLine.slice(-(MSG_STDERR_SNIPPET - 1))}` : oneLine;
        parts.push(`stderr: ${snippet}`);
      }
      return parts.join('; ');
    },
  };
}

export function formatTurnLog(accountId, status, message, snap) {
  return `[host-accounts] ${accountId} failed (${status}): ${message}` +
    ` [lastEvent=${snap.lastCliEvent ?? 'none'}, unrecognizedStdout=${snap.unrecognizedStdoutLines}` +
    `${snap.stderr ? `, stderr=${JSON.stringify(snap.stderr)}` : ''}]`;
}

export function resolveTurnCloseError({ spec, code, streamError, diag, acpIncomplete, authErrRe }) {
  const safeStderr = diag.getStderr();
  const safeStdout = diag.getUnrecognizedSample();
  const stderrLine = firstLine(safeStderr);
  const errText = streamError || stderrLine || firstLine(safeStdout);
  if (code !== 0 || streamError) {
    if (authErrRe.test(`${errText}\n${safeStderr}\n${safeStdout}`)) {
      return { status: 401, message: errText || spec.loginHint };
    }
    const ctx = diag.formatContext({ includeStderr: !stderrLine || Boolean(streamError) });
    if (code !== 0) {
      return { status: 502, message: errText ? `${errText} (${ctx})` : `${spec.label} exited with code ${code ?? 'unknown'} (${ctx}).` };
    }
    return { status: 502, message: `${errText} (${ctx})` };
  }
  if (acpIncomplete) {
    const msg = stderrLine || spec.loginHint;
    return {
      status: authErrRe.test(safeStderr) ? 401 : 502,
      message: `${msg} (${diag.formatContext({ includeStderr: !stderrLine })})`,
    };
  }
  return null;
}
