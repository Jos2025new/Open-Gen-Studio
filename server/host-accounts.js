// Local subscription runtime bridge for Antigravity (agy acp), Codex (codex exec), and Claude Code (claude -p).
// Uses ONLY allowlisted official CLIs with shell:false, minimal env, and empty temp cwd; never reads credential files.
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ALLOWED_ACCOUNTS,
  appendDiag,
  buildChatPrompt,
  classifyCliEvent,
  createLineReader,
  extractAcpReasoning,
  extractAcpUpdateText,
  extractClaudeReasoning,
  extractClaudeText,
  extractCodexReasoning,
  extractCodexText,
  extractImagesFromMessages,
  extractOgsToolCalls,
  firstLine,
  readCodexCachedModels,
  specFor,
  textFromCodexContent,
} from './host-accounts-parse.js';
import { createTurnDiag, formatTurnLog, resolveTurnCloseError, sanitizeDiagText } from './host-accounts-diag.js';

export { ALLOWED_ACCOUNTS };

const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
const DEFAULT_CHAT_TIMEOUT_MS = 180_000;
const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_KEEPALIVE_MS = 15_000;
const MAX_ACTIVE_CHATS = 2;
const MAX_TURN_OUTPUT_BYTES = 2 * 1024 * 1024;
const MAX_SMALL_BODY_BYTES = 64 * 1024;
const MAX_CHAT_BODY_BYTES = 16 * 1024 * 1024;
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

function isEnoent(err) {
  return Boolean(err && (err.code === 'ENOENT' || err.errno === 'ENOENT' || /\bENOENT\b/.test(String(err.message ?? ''))));
}

function killChild(child, scratch) {
  const removeScratch = () => cleanScratchDir(scratch);
  if (!child) return void removeScratch();
  try { child.stdin?.end?.(); } catch { /* ignore */ }
  const alive = () => child.exitCode == null && child.signalCode == null;
  const sendSig = (sig) => {
    if (process.platform === 'win32' && typeof child.pid === 'number' && child.pid > 0) {
      try { nodeExecFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false }, () => undefined); return; } catch { /* fallback */ }
    }
    if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
      try { process.kill(-child.pid, sig); return; } catch { /* fallback to direct child */ }
    }
    try { child.kill?.(sig); } catch { /* ignore */ }
  };
  if (!child.killed && alive()) {
    sendSig('SIGTERM');
    const forceKill = setTimeout(() => {
      if (alive()) sendSig('SIGKILL');
      removeScratch();
    }, 1500);
    forceKill.unref?.();
    const onDone = () => { clearTimeout(forceKill); removeScratch(); };
    child.once?.('exit', onDone);
    child.once?.('close', onDone);
  } else {
    removeScratch();
  }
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

async function readJsonBody(req, maxBytes = MAX_SMALL_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    size += buf.length;
    if (size > maxBytes) throw Object.assign(new Error('Request body too large.'), { statusCode: 413 });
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
      killChild(child, scratch);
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
      finish('login_required', firstLine(sanitizeDiagText(stderr)) || 'Antigravity ACP initialize timed out.');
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
      return finish(EXPIRED_RE.test(stderr) ? 'expired' : 'login_required', firstLine(sanitizeDiagText(err?.message || stderr)) || spec.loginHint);
    });
    child.on('close', () => {
      reader.flush();
      const safe = sanitizeDiagText(stderr);
      finish(EXPIRED_RE.test(safe) ? 'expired' : 'login_required', firstLine(safe) || spec.loginHint);
    });

    child.stdin?.on('error', () => undefined);
    child.stdin?.write(ACP_INIT_MSG);
  });
}

export function createHostAccountsHandler(opts = {}) {
  const execFileFn = opts.execFileFn ?? nodeExecFile;
  const spawnFn = opts.spawnFn ?? nodeSpawn;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const idleTimeoutMs = opts.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const probeTimeoutMs = opts.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const keepaliveMs = opts.keepaliveMs ?? DEFAULT_KEEPALIVE_MS;
  const logDiag = typeof opts.log === 'function' ? opts.log : (msg) => console.warn(msg);

  const probeInflight = new Map();
  let activeChats = 0;
  let codexNoDaemon = null;

  async function supportsCodexNoDaemon() {
    if (execFileFn !== nodeExecFile) return false;
    if (codexNoDaemon !== null) return codexNoDaemon;
    const h = await runExecFile(execFileFn, 'codex', ['--help'], probeTimeoutMs);
    codexNoDaemon = Boolean(h.ok && /--no-daemon\b/.test(`${h.stdout}\n${h.stderr}`));
    return codexNoDaemon;
  }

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
      const models = spec.id === 'codex' && execFileFn === nodeExecFile ? readCodexCachedModels() : [];
      return {
        id: spec.id,
        label: spec.label,
        runtime: spec.runtime,
        status: 'available',
        detail: firstLine(combined) || `Signed in to ${spec.label}.`,
        ...(version ? { version } : {}),
        ...(models.length ? { models } : {}),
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

  function streamChat(req, res, spec, promptText, body = {}, useNoDaemon = false) {
    if (activeChats >= MAX_ACTIVE_CHATS) {
      return sendJson(res, 429, { error: 'Too many active local account chats. Wait for a turn to finish.' });
    }
    const scratch = makeScratchDir();
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const hasTools = tools.length > 0;
    let images;
    let useClaudeStreamInput = false;
    let args;
    try {
      images = extractImagesFromMessages(body.messages, spec.id === 'codex' ? scratch : null);
      useClaudeStreamInput = spec.id === 'claude' && images.blocks.length > 0;
      const rawModel = typeof body.model === 'string' ? body.model.trim() : '';
      const prefix = `host:${spec.id}/`;
      const cand = rawModel.startsWith(prefix) ? rawModel.slice(prefix.length) : '';
      const subModel = /^[A-Za-z0-9._:-]{1,80}$/.test(cand) ? cand : '';
      // CLI stays sandboxed from arbitrary OS mutations; OGS executes all app tools natively via tool_calls SSE.
      if (spec.id === 'codex') {
        args = [...(useNoDaemon ? ['--no-daemon'] : []), 'exec', '--sandbox', 'read-only', '--json', '--skip-git-repo-check'];
        if (subModel) args.push('-m', subModel);
        for (const imgFile of images.files) args.push('-i', imgFile);
        args.push('-');
      } else if (spec.id === 'claude') {
        const emptyMcp = join(scratch, 'empty-mcp.json');
        writeFileSync(emptyMcp, '{"mcpServers":{}}\n', 'utf8');
        args = ['-p', '--tools', '', '--strict-mcp-config', '--mcp-config', emptyMcp, '--output-format', 'stream-json', '--verbose'];
        if (subModel) args.push('--model', subModel);
        if (useClaudeStreamInput) args.push('--input-format', 'stream-json');
      } else {
        args = ['acp'];
      }
    } catch (err) {
      cleanScratchDir(scratch);
      return sendJson(res, 500, { error: err?.message || 'Failed to prepare local turn.' });
    }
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
    const diag = createTurnDiag();
    let streamError = '';
    let emittedBytes = 0;
    let bufferedText = '';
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

    const keepaliveTimer = hasTools && keepaliveMs > 0
      ? setInterval(() => {
          if (settled || clientClosed || res.writableEnded) return;
          ensureSseHeaders();
          res.write('data: {"choices":[]}\n\n');
        }, keepaliveMs)
      : null;
    keepaliveTimer?.unref?.();

    const cleanup = () => {
      if (settled) return;
      settled = true;
      activeChats = Math.max(0, activeChats - 1);
      clearTimeout(timer);
      clearTimeout(idleTimer);
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      res.off?.('close', onClientClose);
      killChild(child, scratch);
    };

    const sendReasoning = (thought) => {
      if (!thought || settled || clientClosed || res.writableEnded) return;
      emittedBytes += thought.length;
      if (emittedBytes > MAX_TURN_OUTPUT_BYTES) return;
      armIdle();
      ensureSseHeaders();
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: thought } }] })}\n\n`);
    };

    const sendDelta = (content) => {
      if (!content || settled || clientClosed || res.writableEnded) return;
      emittedBytes += content.length;
      if (emittedBytes > MAX_TURN_OUTPUT_BYTES) {
        finishError(502, `${spec.label} output exceeded the safety limit.`);
        return;
      }
      armIdle();
      if (hasTools) {
        // Stream normal prose immediately; only buffer once a triple-backtick fence starts (potential `ogs-tool-call`).
        bufferedText += content;
        const fenceIdx = bufferedText.indexOf('```');
        if (fenceIdx === -1) {
          const keep = bufferedText.endsWith('``') ? 2 : bufferedText.endsWith('`') ? 1 : 0;
          const flushable = keep ? bufferedText.slice(0, -keep) : bufferedText;
          if (flushable) {
            bufferedText = keep ? bufferedText.slice(-keep) : '';
            ensureSseHeaders();
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: flushable } }] })}\n\n`);
          }
        } else if (fenceIdx > 0) {
          const prefix = bufferedText.slice(0, fenceIdx);
          bufferedText = bufferedText.slice(fenceIdx);
          ensureSseHeaders();
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: prefix } }] })}\n\n`);
        }
        return;
      }
      ensureSseHeaders();
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    };

    const finishSuccess = () => {
      if (settled) return;
      cleanup();
      if (!clientClosed && !res.writableEnded) {
        ensureSseHeaders();
        if (hasTools) {
          const { text, toolCalls } = extractOgsToolCalls(bufferedText, tools);
          if (text) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
          if (toolCalls.length) {
            const wireCalls = toolCalls.map((tc, index) => ({
              index,
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: tc.arguments },
            }));
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: wireCalls }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`);
            res.end();
            return;
          }
        }
        res.write('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
        res.end();
      }
    };

    const finishError = (status, message) => {
      if (settled) return;
      cleanup();
      const snap = diag.snapshot();
      logDiag(formatTurnLog(spec.id, status, message, snap));
      if (clientClosed || res.writableEnded) return;
      if (!headersSent) return sendJson(res, status, { error: message, diagnostic: snap });
      res.write(`data: ${JSON.stringify({ error: { message, diagnostic: snap } })}\n\ndata: [DONE]\n\n`);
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
      finishError(504, `${spec.label} timed out (${diag.formatContext()}).`);
    }, timeoutMs);
    timer.unref?.();

    const effectiveIdleMs = Math.min(timeoutMs, idleTimeoutMs);
    let idleTimer;
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        const secs = Math.max(1, Math.round(effectiveIdleMs / 1000));
        finishError(504, `${spec.label} stopped responding after ${secs}s of inactivity (${diag.formatContext()}).`);
      }, effectiveIdleMs);
      idleTimer.unref?.();
    };
    armIdle();

    const handleCodexOrClaudeLine = (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        diag.recordUnrecognizedStdout(line);
        return;
      }
      const eventName = classifyCliEvent(spec.id, parsed);
      if (!eventName) {
        diag.recordUnrecognizedStdout(line);
        return;
      }
      diag.recordEvent(eventName);
      if (parsed.type === 'error' || parsed.error || (parsed.type === 'result' && parsed.is_error)) {
        const msg = parsed.error?.message ?? parsed.error ?? parsed.message ?? parsed.result ?? '';
        const clean = typeof msg === 'string' ? sanitizeDiagText(msg).trim() : '';
        if (clean && parsed.severity !== 'warning' && !/^reconnecting\b/i.test(clean)) streamError = clean;
        return;
      }
      const thought = spec.id === 'codex' ? extractCodexReasoning(parsed) : extractClaudeReasoning(parsed);
      if (thought) sendReasoning(thought);
      const chunk = spec.id === 'codex'
        ? extractCodexText(parsed, codexStreamed)
        : extractClaudeText(parsed, claudeState);
      if (chunk) {
        streamError = '';
        sendDelta(chunk);
      }
    };

    const handleAcpLine = (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { diag.recordUnrecognizedStdout(line); return; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) { diag.recordUnrecognizedStdout(line); return; }
      if (replyAcpServerRequest(child, msg)) { diag.recordEvent(`acp:${msg.method}`); return; }

      if (msg.method === 'session/update' && msg.params) {
        const su = typeof msg.params.update?.sessionUpdate === 'string' ? msg.params.update.sessionUpdate : '';
        const thought = extractAcpReasoning(msg.params);
        const chunk = extractAcpUpdateText(msg.params);
        if (!su && !thought && !chunk) { diag.recordUnrecognizedStdout(line); return; }
        diag.recordEvent(su ? `session/update:${su}` : 'session/update');
        if (thought) sendReasoning(thought);
        if (chunk) {
          acpHasUpdate = true;
          sendDelta(chunk);
        }
        return;
      }

      if (msg.id === 1 && acpPhase === 'init') {
        diag.recordEvent('acp:initialize');
        if (msg.error || !Object.hasOwn(msg, 'result')) {
          const errMsg = sanitizeDiagText(msg.error?.message ?? msg.error ?? spec.loginHint);
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        acpPhase = 'session_new';
        child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: scratch, mcpServers: [] } })}\n`);
        return;
      }

      if (msg.id === 2 && acpPhase === 'session_new') {
        diag.recordEvent('acp:session/new');
        if (msg.error || !Object.hasOwn(msg, 'result')) {
          const errMsg = sanitizeDiagText(msg.error?.message ?? msg.error ?? 'Failed to start ACP session.');
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        const sessionId = typeof msg.result?.sessionId === 'string' && msg.result.sessionId.trim()
          ? msg.result.sessionId.trim()
          : (typeof msg.result?.id === 'string' && msg.result.id.trim() ? msg.result.id.trim() : '');
        if (!sessionId) return finishError(502, 'Antigravity did not return a valid session ID.');
        acpPhase = 'prompt';
        const acpPrompt = [{ type: 'text', text: promptText }, ...images.blocks.map((img) => ({ type: 'image', mimeType: img.mimeType, data: img.data }))];
        child.stdin?.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'session/prompt',
          params: { sessionId, prompt: acpPrompt },
        })}\n`);
        return;
      }

      if (msg.id === 3 && acpPhase === 'prompt') {
        diag.recordEvent('acp:session/prompt');
        if (msg.error) {
          const errMsg = sanitizeDiagText(msg.error?.message ?? msg.error ?? 'Antigravity prompt failed.');
          return finishError(AUTH_ERR_RE.test(errMsg) ? 401 : 502, errMsg);
        }
        if (!acpHasUpdate) {
          const fallback = typeof msg.result?.text === 'string'
            ? msg.result.text
            : textFromCodexContent(msg.result?.content);
          if (fallback) sendDelta(fallback);
        }
        finishSuccess();
        return;
      }

      diag.recordUnrecognizedStdout(line);
    };

    const reader = createLineReader(spec.id === 'antigravity' ? handleAcpLine : handleCodexOrClaudeLine);

    child.stdout?.on('data', (chunk) => reader.push(chunk));
    child.stderr?.on('data', (chunk) => { diag.pushStderr(chunk); });
    child.on('error', (err) => {
      if (isEnoent(err)) return finishError(503, `${spec.label} CLI (${spec.bin}) is not installed.`);
      const msg = sanitizeDiagText(err?.message) || `Failed to run ${spec.label}.`;
      return finishError(502, `${msg} (${diag.formatContext()})`);
    });
    child.on('close', (code) => {
      reader.flush();
      if (settled) return;
      const err = resolveTurnCloseError({
        spec,
        code,
        streamError,
        diag,
        acpIncomplete: spec.id === 'antigravity' && acpPhase !== 'prompt',
        authErrRe: AUTH_ERR_RE,
      });
      if (err) return finishError(err.status, err.message);
      finishSuccess();
    });

    child.stdin?.on('error', () => undefined);
    if (spec.id === 'antigravity') {
      child.stdin?.write(ACP_INIT_MSG);
    } else if (useClaudeStreamInput) {
      const contentBlocks = [
        { type: 'text', text: promptText },
        ...images.blocks.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mimeType, data: img.data } })),
      ];
      child.stdin?.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: contentBlocks } })}\n`);
      child.stdin?.end();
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
        body = await readJsonBody(req, MAX_SMALL_BODY_BYTES);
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
        body = await readJsonBody(req, MAX_CHAT_BODY_BYTES);
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { error: err?.message || 'Invalid request body.' });
      }
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON body.' });
      const spec = specFor(body.id);
      if (!spec) return sendJson(res, 400, { error: 'Unknown or unsupported account id.' });
      const promptText = buildChatPrompt(body);
      if (!promptText) return sendJson(res, 400, { error: 'Missing prompt or messages.' });
      const useNoDaemon = spec.id === 'codex' ? await supportsCodexNoDaemon() : false;
      return streamChat(req, res, spec, promptText, body, useNoDaemon);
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
