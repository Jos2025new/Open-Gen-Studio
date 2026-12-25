// Local subscription runtime bridge for Antigravity (agy acp), Codex (codex exec), and Claude Code (claude -p).
// Uses ONLY allowlisted official CLIs with shell:false, minimal env, and empty temp cwd; never reads credential files.
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ALLOWED_ACCOUNTS = Object.freeze(['antigravity', 'codex', 'claude']);

const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
const DEFAULT_CHAT_TIMEOUT_MS = 180_000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const MAX_ACTIVE_CHATS = 2;
const MAX_TURN_OUTPUT_BYTES = 2 * 1024 * 1024;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_DIAG_BYTES = 16 * 1024;
const MAX_LINE_BYTES = 256 * 1024;
const SAFE_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'NO_COLOR',
  'TMPDIR', 'TEMP', 'TMP', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME',
  'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'SYSTEMROOT', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE',
]);
const buildSafeEnv = () => {
  const out = {};
  for (const k of SAFE_ENV_KEYS) if (typeof process.env[k] === 'string') out[k] = process.env[k];
  return out;
};
const makeScratchDir = () => mkdtempSync(join(tmpdir(), 'ogs-host-'));
const cleanScratchDir = (dir) => { try { if (dir) rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } };
const ACP_INIT_MSG = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: 'open-gen-studio', version: '0.6.0' },
  },
}) + '\n';
const AUTH_ERR_RE = /not logged in|not authenticated|login required|please sign in|sign in|unauthenticated|unauthorized|auth(?:entication)? (?:failed|required|error)|invalid (?:token|credentials|session|api key)|expired|\/login|run ["']?(?:codex|claude) login/i;
const EXPIRED_RE = /\bexpired\b|session.*expired|token.*expired|re-?authenticate/i;

const ACCOUNT_SPECS = Object.freeze({
  antigravity: Object.freeze({
    id: 'antigravity',
    label: 'Antigravity',
    runtime: 'agy acp',
    bin: 'agy',
    loginHint: 'Open Antigravity and sign in, then click Check again.',
  }),
  codex: Object.freeze({
    id: 'codex',
    label: 'Codex / ChatGPT',
    runtime: 'codex exec',
    bin: 'codex',
    loginHint: 'Run "codex login" or sign in to Codex, then click Check again.',
  }),
  claude: Object.freeze({
    id: 'claude',
    label: 'Claude Code',
    runtime: 'claude -p',
    bin: 'claude',
    loginHint: 'Run "claude login" or open Claude Code, then click Check again.',
  }),
});

function specFor(id) {
  if (typeof id !== 'string' || !ALLOWED_ACCOUNTS.includes(id)) return null;
  return ACCOUNT_SPECS[id] ?? null;
}

function isEnoent(err) {
  return Boolean(err && (err.code === 'ENOENT' || err.errno === 'ENOENT' || /\bENOENT\b/.test(String(err.message ?? ''))));
}

function firstLine(text) {
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line) return line.slice(0, 240);
  }
  return '';
}

function appendDiag(buf, chunk) {
  if (buf.length >= MAX_DIAG_BYTES) return buf;
  const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  return (buf + text).slice(0, MAX_DIAG_BYTES);
}

function killChild(child) {
  if (!child) return;
  try { child.stdin?.end?.(); } catch { /* ignore */ }
  const sendSig = (sig) => {
    if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
      try { process.kill(-child.pid, sig); return; } catch { /* fallback to direct child */ }
    }
    try { child.kill?.(sig); } catch { /* ignore */ }
  };
  if (!child.killed && child.exitCode == null) {
    sendSig('SIGTERM');
    const forceKill = setTimeout(() => {
      if (child.exitCode == null) sendSig('SIGKILL');
    }, 1500);
    forceKill.unref?.();
  }
}

function createLineReader(onLine) {
  let buf = '';
  return {
    push(chunk) {
      buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      if (buf.length > MAX_LINE_BYTES) buf = buf.slice(-MAX_LINE_BYTES);
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (line.trim()) onLine(line);
      }
    },
    flush() {
      const tail = buf.replace(/\r$/, '');
      buf = '';
      if (tail.trim()) onLine(tail);
    },
  };
}

function replyAcpServerRequest(child, msg) {
  if (msg.id == null || typeof msg.method !== 'string') return false;
  try {
    if (msg.method === 'session/request_permission') {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'cancelled' } } })}\n`);
      return true;
    }
    child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Client capabilities disabled in chat-only mode.' } })}\n`);
  } catch { /* stdin closed */ }
  return true;
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large.'), { statusCode: 413 });
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function extractMessageText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const part of content) {
    if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string') {
      parts.push(part.text);
    } else if (part && typeof part === 'object' && part.type === 'image_url') {
      parts.push('[image]');
    }
  }
  return parts.join('\n');
}

function buildChatPrompt(body) {
  const system = typeof body.system === 'string' ? body.system.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const messages = Array.isArray(body.messages) ? body.messages : [];

  if (!system && messages.length === 0) return prompt;

  const sections = [];
  if (system) sections.push(`System:\n${system}`);
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const text = extractMessageText(msg.content).trim();
    if (!text) continue;
    const role = msg.role === 'assistant' ? 'Assistant' : msg.role === 'tool' ? 'Tool' : 'User';
    sections.push(`${role}:\n${text}`);
  }
  if (prompt) sections.push(`User:\n${prompt}`);
  return sections.join('\n\n');
}

function runExecFile(execFileFn, bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const scratch = makeScratchDir();
    const finish = (err, stdout = '', stderr = '') => {
      if (settled) return;
      settled = true;
      cleanScratchDir(scratch);
      resolve({
        ok: !err,
        enoent: isEnoent(err),
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        err,
      });
    };
    try {
      const ret = execFileFn(
        bin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, shell: false, cwd: scratch, env: buildSafeEnv() },
        (err, stdout, stderr) => finish(err, stdout, stderr),
      );
      if (ret && typeof ret.then === 'function') {
        ret.then(
          (val) => finish(null, val?.stdout ?? '', val?.stderr ?? ''),
          (err) => finish(err, err?.stdout ?? '', err?.stderr ?? ''),
        );
      }
    } catch (err) {
      finish(err);
    }
  });
}

function probeAntigravityAcp(spawnFn, spec, version, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let stderr = '';
    let child;
    const scratch = makeScratchDir();
    const finish = (status, detail) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killChild(child);
      cleanScratchDir(scratch);
      resolve({
        id: spec.id,
        label: spec.label,
        runtime: spec.runtime,
        status,
        detail,
        ...(version ? { version } : {}),
      });
    };

    const timer = setTimeout(() => {
      finish('login_required', firstLine(stderr) || 'Antigravity ACP initialize timed out.');
    }, timeoutMs);
    timer.unref?.();

    try {
      child = spawnFn(spec.bin, ['acp'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
        detached: process.platform !== 'win32',
        cwd: scratch,
        env: buildSafeEnv(),
      });
    } catch (err) {
      if (isEnoent(err)) return finish('not_detected', 'Antigravity is not installed on this computer.');
      return finish('login_required', firstLine(err?.message) || spec.loginHint);
    }

    let probePhase = 'init';
    const reader = createLineReader((line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (replyAcpServerRequest(child, msg)) return;
      if (msg.id === 1 && probePhase === 'init') {
        if (msg.error) {
          const errMsg = String(msg.error?.message ?? msg.error ?? '');
          return finish(EXPIRED_RE.test(errMsg) ? 'expired' : 'login_required', firstLine(errMsg) || spec.loginHint);
        }
        if (Object.hasOwn(msg, 'result')) {
          probePhase = 'session_new';
          child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: scratch, mcpServers: [] } })}\n`);
        }
        return;
      }
      if (msg.id === 2 && probePhase === 'session_new') {
        if (msg.error) {
          const errMsg = String(msg.error?.message ?? msg.error ?? '');
          return finish(EXPIRED_RE.test(errMsg) ? 'expired' : 'login_required', firstLine(errMsg) || spec.loginHint);
        }
        if (Object.hasOwn(msg, 'result')) {
          return finish('available', 'Antigravity session ready.');
        }
      }
    });

    child.stdout?.on('data', (chunk) => reader.push(chunk));
    child.stderr?.on('data', (chunk) => { stderr = appendDiag(stderr, chunk); });
    child.on('error', (err) => {
      if (isEnoent(err)) return finish('not_detected', 'Antigravity is not installed on this computer.');
      return finish(EXPIRED_RE.test(stderr) ? 'expired' : 'login_required', firstLine(err?.message || stderr) || spec.loginHint);
    });
    child.on('close', () => {
      reader.flush();
      finish(EXPIRED_RE.test(stderr) ? 'expired' : 'login_required', firstLine(stderr) || spec.loginHint);
    });

    child.stdin?.on('error', () => undefined);
    child.stdin?.write(ACP_INIT_MSG);
  });
}

function textFromCodexContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' && typeof p.text === 'string' ? p.text : ''))
    .join('');
}

function extractCodexText(event, streamedByItem) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'error' || event.error) return '';

  const deltaVal = typeof event.delta === 'string'
    ? event.delta
    : event.delta && typeof event.delta === 'object'
      ? (typeof event.delta.text === 'string' ? event.delta.text : typeof event.delta.content === 'string' ? event.delta.content : '')
      : '';
  if (deltaVal) {
    const itemKey = typeof event.item_id === 'string' ? event.item_id : '__default__';
    streamedByItem.set(itemKey, (streamedByItem.get(itemKey) ?? '') + deltaVal);
    return deltaVal;
  }

  if (event.type === 'item.completed' && event.item && typeof event.item === 'object') {
    const item = event.item;
    const itemType = item.type;
    if (itemType && itemType !== 'agent_message' && itemType !== 'message') return '';
    const full = typeof item.text === 'string' ? item.text : textFromCodexContent(item.content);
    if (!full) return '';
    const itemKey = typeof item.id === 'string' ? item.id : '__default__';
    const prior = streamedByItem.get(itemKey) ?? '';
    if (prior && full.startsWith(prior)) return full.slice(prior.length);
    return prior === full ? '' : full;
  }

  if (event.type === 'agent_message' || event.type === 'message' || event.role === 'assistant') {
    return typeof event.text === 'string' ? event.text : textFromCodexContent(event.content);
  }
  return '';
}

function extractClaudeText(event, state) {
  if (!event || typeof event !== 'object') return '';
  const inner = event.type === 'stream_event' && event.event && typeof event.event === 'object' ? event.event : event;

  if (inner.type === 'message_start') {
    state.deltaText = '';
    return '';
  }
  if (inner.type === 'content_block_delta') {
    const text = typeof inner.delta === 'string'
      ? inner.delta
      : inner.delta && typeof inner.delta === 'object' && typeof inner.delta.text === 'string'
        ? inner.delta.text
        : '';
    if (text) {
      state.deltaText += text;
      state.emittedAny = true;
    }
    return text;
  }
  if (event.type === 'assistant') {
    const rawContent = event.message?.content ?? event.content;
    const text = typeof event.text === 'string' ? event.text : textFromCodexContent(rawContent);
    if (!text) return '';
    if (state.deltaText && text.startsWith(state.deltaText)) {
      const rest = text.slice(state.deltaText.length);
      state.deltaText = '';
      if (rest) state.emittedAny = true;
      return rest;
    }
    state.deltaText = '';
    state.emittedAny = true;
    return text;
  }
  if (event.type === 'result' && !event.is_error && typeof event.result === 'string') {
    if (state.emittedAny) return '';
    state.emittedAny = true;
    return event.result;
  }
  return '';
}

function extractAcpUpdateText(params) {
  if (!params || typeof params !== 'object') return '';
  const upd = params.update && typeof params.update === 'object' ? params.update : null;
  if (upd) {
    const kind = upd.sessionUpdate;
    if (kind && kind !== 'agent_message_chunk' && kind !== 'message') return '';
    if (typeof upd.text === 'string') return upd.text;
    if (typeof upd.delta === 'string') return upd.delta;
    if (typeof upd.content === 'string') return upd.content;
    if (upd.content && typeof upd.content === 'object' && typeof upd.content.text === 'string') return upd.content.text;
  }
  if (typeof params.delta === 'string') return params.delta;
  if (params.delta && typeof params.delta === 'object' && typeof params.delta.text === 'string') return params.delta.text;
  if (typeof params.text === 'string') return params.text;
  if (typeof params.content === 'string') return params.content;
  if (params.content && typeof params.content === 'object' && typeof params.content.text === 'string') return params.content.text;
  if (Array.isArray(params.content)) return textFromCodexContent(params.content);
  return '';
}

export function createHostAccountsHandler(opts = {}) {
  const execFileFn = opts.execFileFn ?? nodeExecFile;
  const spawnFn = opts.spawnFn ?? nodeSpawn;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const probeTimeoutMs = opts.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;

  const probeInflight = new Map();
  let activeChats = 0;

  async function probeHostAccount(id) {
    const spec = specFor(id);
    if (!spec) {
      return {
        id: String(id ?? ''),
        label: String(id ?? ''),
        runtime: '',
        status: 'not_detected',
        detail: 'Unknown account id.',
      };
    }
    const existing = probeInflight.get(spec.id);
    if (existing) return existing;
    const run = probeHostAccountInner(spec).finally(() => probeInflight.delete(spec.id));
    probeInflight.set(spec.id, run);
    return run;
  }

  async function probeHostAccountInner(spec) {

    const ver = await runExecFile(execFileFn, spec.bin, ['--version'], probeTimeoutMs);
    if (ver.enoent) {
      return {
        id: spec.id,
        label: spec.label,
        runtime: spec.runtime,
        status: 'not_detected',
        detail: `${spec.label} CLI (${spec.bin}) was not found.`,
      };
    }
    const version = firstLine(ver.stdout) || firstLine(ver.stderr) || undefined;

    if (spec.id === 'antigravity') {
      return probeAntigravityAcp(spawnFn, spec, version, Math.min(probeTimeoutMs, DEFAULT_PROBE_TIMEOUT_MS));
    }

    const statusArgs = spec.id === 'codex' ? ['login', 'status'] : ['auth', 'status'];
    const auth = await runExecFile(execFileFn, spec.bin, statusArgs, probeTimeoutMs);
    if (auth.enoent) {
      return {
        id: spec.id,
        label: spec.label,
        runtime: spec.runtime,
        status: 'not_detected',
        detail: `${spec.label} CLI (${spec.bin}) was not found.`,
      };
    }

    const combined = `${auth.stdout}\n${auth.stderr}`.trim();
    if (auth.ok) {
      if (spec.id === 'claude') {
        try {
          const parsed = JSON.parse(auth.stdout);
          if (parsed && (parsed.loggedIn === false || parsed.authenticated === false)) {
            return {
              id: spec.id,
              label: spec.label,
              runtime: spec.runtime,
              status: EXPIRED_RE.test(combined) ? 'expired' : 'login_required',
              detail: firstLine(combined) || spec.loginHint,
              ...(version ? { version } : {}),
            };
          }
        } catch { /* plain text output */ }
      }
      if (AUTH_ERR_RE.test(combined)) {
        return {
          id: spec.id,
          label: spec.label,
          runtime: spec.runtime,
          status: EXPIRED_RE.test(combined) ? 'expired' : 'login_required',
          detail: firstLine(combined) || spec.loginHint,
          ...(version ? { version } : {}),
        };
      }
      return {
        id: spec.id,
        label: spec.label,
        runtime: spec.runtime,
        status: 'available',
        detail: firstLine(combined) || `Signed in to ${spec.label}.`,
        ...(version ? { version } : {}),
      };
    }

    const status = EXPIRED_RE.test(combined) ? 'expired' : 'login_required';
    return {
      id: spec.id,
      label: spec.label,
      runtime: spec.runtime,
      status,
      detail: firstLine(combined) || spec.loginHint,
      ...(version ? { version } : {}),
    };
  }

  function streamChat(req, res, spec, promptText) {
    if (activeChats >= MAX_ACTIVE_CHATS) {
      return sendJson(res, 429, { error: 'Too many active local account chats. Wait for a turn to finish.' });
    }
    // Explicit read-only / no-tools chat-only mode for every host CLI.
    let args;
    if (spec.id === 'codex') args = ['exec', '--sandbox', 'read-only', '--json', '--skip-git-repo-check', '-'];
    else if (spec.id === 'claude') args = ['-p', '--tools', '', '--output-format', 'stream-json', '--verbose'];
    else args = ['acp'];

    const scratch = makeScratchDir();
    let child;
    try {
      child = spawnFn(spec.bin, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
        detached: process.platform !== 'win32',
        cwd: scratch,
        env: buildSafeEnv(),
      });
    } catch (err) {
      cleanScratchDir(scratch);
      if (isEnoent(err)) return sendJson(res, 503, { error: `${spec.label} is not installed.` });
      return sendJson(res, 502, { error: err?.message || `Failed to start ${spec.label}.` });
    }

    activeChats += 1;
    let settled = false;
    let headersSent = false;
    let clientClosed = false;
    let stderr = '';
    let streamError = '';
    let emittedBytes = 0;
    const codexStreamed = new Map();
    const claudeState = { deltaText: '', emittedAny: false };
    let acpPhase = 'init';
    let acpHasUpdate = false;

    const ensureSseHeaders = () => {
      if (headersSent || res.writableEnded) return;
      headersSent = true;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-store');
    };

    const cleanup = () => {
      if (settled) return;
      settled = true;
      activeChats = Math.max(0, activeChats - 1);
      clearTimeout(timer);
      clearTimeout(idleTimer);
      res.off?.('close', onClientClose);
      killChild(child);
      cleanScratchDir(scratch);
    };

    const sendDelta = (content) => {
      if (!content || settled || clientClosed || res.writableEnded) return;
      emittedBytes += content.length;
      if (emittedBytes > MAX_TURN_OUTPUT_BYTES) {
        finishError(502, `${spec.label} output exceeded the safety limit.`);
        return;
      }
      armIdle();
      ensureSseHeaders();
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    };

    const finishSuccess = () => {
      if (settled) return;
      cleanup();
      if (!clientClosed && !res.writableEnded) {
        ensureSseHeaders();
        res.write('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
        res.end();
      }
    };

    const finishError = (status, message) => {
      if (settled) return;
      cleanup();
      if (clientClosed || res.writableEnded) return;
      if (!headersSent) return sendJson(res, status, { error: message });
      res.write(`data: ${JSON.stringify({ error: { message } })}\n\ndata: [DONE]\n\n`);
      res.end();
    };

    const onClientClose = () => {
      if (!res.writableEnded) {
        clientClosed = true;
        cleanup();
      }
    };
    res.on('close', onClientClose);

    const timer = setTimeout(() => {
      finishError(504, `${spec.label} timed out.`);
    }, timeoutMs);
    timer.unref?.();

    let idleTimer;
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => finishError(504, `${spec.label} stopped responding.`), Math.min(timeoutMs, DEFAULT_IDLE_TIMEOUT_MS));
      idleTimer.unref?.();
    };
    armIdle();

    const handleCodexOrClaudeLine = (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        // Ignore non-JSON startup banners/warnings on stdout; preserve bounded diagnostic text.
        stderr = appendDiag(stderr, `${line}\n`);
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.type === 'error' || parsed.error || (parsed.type === 'result' && parsed.is_error)) {
        const msg = parsed.error?.message ?? parsed.error ?? parsed.message ?? parsed.result ?? '';
        if (typeof msg === 'string' && msg.trim()) streamError = msg.trim();
        return;
      }
      const chunk = spec.id === 'codex'
        ? extractCodexText(parsed, codexStreamed)
        : extractClaudeText(parsed, claudeState);
      if (chunk) sendDelta(chunk);
    };

    const handleAcpLine = (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (replyAcpServerRequest(child, msg)) return;

      if (msg.method === 'session/update' && msg.params) {
        const chunk = extractAcpUpdateText(msg.params);
        if (chunk) {
          acpHasUpdate = true;
          sendDelta(chunk);
        }
        return;
      }

      if (msg.id === 1 && acpPhase === 'init') {
        if (msg.error || !Object.hasOwn(msg, 'result')) {
          const errMsg = String(msg.error?.message ?? msg.error ?? spec.loginHint);
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        acpPhase = 'session_new';
        child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: scratch, mcpServers: [] } })}\n`);
        return;
      }

      if (msg.id === 2 && acpPhase === 'session_new') {
        if (msg.error || !Object.hasOwn(msg, 'result')) {
          const errMsg = String(msg.error?.message ?? msg.error ?? 'Failed to start ACP session.');
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        const sessionId = typeof msg.result?.sessionId === 'string' && msg.result.sessionId.trim()
          ? msg.result.sessionId.trim()
          : (typeof msg.result?.id === 'string' && msg.result.id.trim() ? msg.result.id.trim() : '');
        if (!sessionId) return finishError(502, 'Antigravity did not return a valid session ID.');
        acpPhase = 'prompt';
        child.stdin?.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'session/prompt',
          params: { sessionId, prompt: [{ type: 'text', text: promptText }] },
        })}\n`);
        return;
      }

      if (msg.id === 3 && acpPhase === 'prompt') {
        if (msg.error) {
          const errMsg = String(msg.error?.message ?? msg.error ?? 'Antigravity prompt failed.');
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        if (!acpHasUpdate) {
          const fallback = typeof msg.result?.text === 'string'
            ? msg.result.text
            : textFromCodexContent(msg.result?.content);
          if (fallback) sendDelta(fallback);
        }
        finishSuccess();
      }
    };

    const reader = createLineReader(spec.id === 'antigravity' ? handleAcpLine : handleCodexOrClaudeLine);

    child.stdout?.on('data', (chunk) => reader.push(chunk));
    child.stderr?.on('data', (chunk) => { stderr = appendDiag(stderr, chunk); });
    child.on('error', (err) => {
      if (isEnoent(err)) return finishError(503, `${spec.label} CLI (${spec.bin}) is not installed.`);
      return finishError(502, err?.message || `Failed to run ${spec.label}.`);
    });
    child.on('close', (code) => {
      reader.flush();
      if (settled) return;
      const errText = streamError || firstLine(stderr);
      if (code !== 0 || streamError) {
        if (AUTH_ERR_RE.test(`${errText}\n${stderr}`)) {
          return finishError(401, errText || spec.loginHint);
        }
        if (code !== 0) {
          return finishError(502, errText || `${spec.label} exited with code ${code ?? 'unknown'}.`);
        }
        return finishError(502, errText);
      }
      if (spec.id === 'antigravity' && acpPhase !== 'prompt') {
        const msg = firstLine(stderr) || spec.loginHint;
        return finishError(AUTH_ERR_RE.test(stderr) ? 401 : 502, msg);
      }
      finishSuccess();
    });

    child.stdin?.on('error', () => undefined);
    if (spec.id === 'antigravity') {
      child.stdin?.write(ACP_INIT_MSG);
    } else {
      child.stdin?.write(promptText);
      child.stdin?.end();
    }
  }

  async function handle(req, res, path) {
    if (path === '/accounts/probe') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      const accounts = await Promise.all(ALLOWED_ACCOUNTS.map((id) => probeHostAccount(id)));
      return sendJson(res, 200, { accounts });
    }

    if (path === '/accounts/test') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid request body.' });
      }
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON body.' });
      const spec = specFor(body.id);
      if (!spec) return sendJson(res, 400, { error: 'Unknown or unsupported account id.' });
      const account = await probeHostAccount(spec.id);
      return sendJson(res, 200, { ok: account.status === 'available', account });
    }

    if (path === '/accounts/chat') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' });
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid request body.' });
      }
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON body.' });
      const spec = specFor(body.id);
      if (!spec) return sendJson(res, 400, { error: 'Unknown or unsupported account id.' });
      const promptText = buildChatPrompt(body);
      if (!promptText) return sendJson(res, 400, { error: 'Missing prompt or messages.' });
      return streamChat(req, res, spec, promptText);
    }

    return sendJson(res, 404, { error: 'Not found' });
  }

  handle.probeHostAccount = probeHostAccount;
  return handle;
}

const defaultHandler = createHostAccountsHandler();

export const probeHostAccount = defaultHandler.probeHostAccount;

/**
 * Handles /accounts, /accounts/test, and /accounts/chat (behind local-store.js loopback and X-OGS guards).
 * @returns {Promise<void>}
 */
export function handleHostAccounts(req, res, path) {
  return defaultHandler(req, res, path);
}
