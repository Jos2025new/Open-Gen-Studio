/** Pure JSONL / ACP event extractors, OGS tool-call protocol, and multimodal image helpers for server/host-accounts.js. */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DATA_IMG_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;
const EXT_BY_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export function textFromCodexContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' && typeof p.text === 'string' ? p.text : ''))
    .join('');
}

export function extractCodexText(event, streamedByItem) {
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

export function extractClaudeText(event, state) {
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

export function extractAcpUpdateText(params) {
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

export function extractAcpReasoning(params) {
  const upd = params?.update && typeof params.update === 'object' ? params.update : null;
  if (!upd || upd.sessionUpdate !== 'agent_thought_chunk') return '';
  if (typeof upd.text === 'string') return upd.text;
  if (typeof upd.content === 'string') return upd.content;
  if (upd.content && typeof upd.content === 'object' && typeof upd.content.text === 'string') return upd.content.text;
  return '';
}

export function extractCodexReasoning(event) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'item.completed' && event.item?.type === 'reasoning') {
    const t = typeof event.item.text === 'string' ? event.item.text : textFromCodexContent(event.item.content);
    return t || '';
  }
  return '';
}

export function extractClaudeReasoning(event) {
  if (!event || typeof event !== 'object') return '';
  const inner = event.type === 'stream_event' && event.event && typeof event.event === 'object' ? event.event : event;
  if (inner.type === 'content_block_delta' && inner.delta?.type === 'thinking_delta' && typeof inner.delta.thinking === 'string') {
    return inner.delta.thinking;
  }
  return '';
}

const CODEX_EVENTS = new Set([
  'thread.started', 'turn.started', 'turn.completed', 'turn.failed',
  'item.started', 'item.updated', 'item.completed', 'item.delta',
  'agent_message', 'message', 'reasoning', 'error', 'response.output_text.delta',
]);
const CLAUDE_EVENTS = new Set(['system', 'assistant', 'user', 'result', 'error']);
const CLAUDE_STREAM_EVENTS = new Set([
  'message_start', 'message_delta', 'message_stop',
  'content_block_start', 'content_block_delta', 'content_block_stop', 'ping',
]);

/** Returns a short recognized CLI event name for codex/claude JSONL objects, or '' if unrecognized. */
export function classifyCliEvent(accountId, event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return '';
  if (accountId === 'codex') {
    if (event.type === 'error' || event.error) return 'error';
    if (typeof event.type === 'string' && CODEX_EVENTS.has(event.type)) {
      if ((event.type === 'item.started' || event.type === 'item.updated' || event.type === 'item.completed')
        && typeof event.item?.type === 'string' && event.item.type) {
        return `${event.type}:${event.item.type}`;
      }
      return event.type;
    }
    if (typeof event.delta === 'string' || (event.delta && typeof event.delta === 'object')) return 'delta';
    if (event.role === 'assistant') return 'assistant';
    return '';
  }
  if (accountId === 'claude') {
    if (event.type === 'stream_event' && event.event && typeof event.event === 'object') {
      const sub = typeof event.event.type === 'string' ? event.event.type : '';
      return CLAUDE_STREAM_EVENTS.has(sub) ? `stream_event:${sub}` : '';
    }
    if (event.type === 'result' && event.is_error) return 'result:error';
    if (typeof event.type === 'string' && CLAUDE_EVENTS.has(event.type)) return event.type;
    if (typeof event.type === 'string' && CLAUDE_STREAM_EVENTS.has(event.type)) return event.type;
    return '';
  }
  return '';
}

/** Formats Open Gen Studio ToolSpec[] into a strict fenced tool-call protocol block for host CLIs. */
export function formatToolsPrompt(tools) {
  if (!Array.isArray(tools) || !tools.length) return '';
  const specs = tools
    .map((t) => {
      const fn = t?.function;
      if (!fn?.name) return null;
      return { name: fn.name, description: fn.description ?? '', parameters: fn.parameters ?? {} };
    })
    .filter(Boolean);
  if (!specs.length) return '';
  return [
    'Open Gen Studio App Tools (you have FULL access to these app tools):',
    'To invoke one or more tools, output a fenced block with language `ogs-tool-call` containing valid JSON:',
    '```ogs-tool-call',
    '{"name":"<tool_name>","arguments":{...}}',
    '```',
    'You may emit multiple `ogs-tool-call` blocks in one turn. Do not invent tool results; stop after emitting tool calls so Open Gen Studio executes them and returns the results on the next turn.',
    `Available tools JSON:\n${JSON.stringify(specs)}`,
  ].join('\n');
}

/** Extracts validated `ogs-tool-call` blocks from assistant output and returns remaining prose + structured toolCalls. */
let hostToolCallSequence = 0;

export function extractOgsToolCalls(fullText, tools) {
  if (typeof fullText !== 'string' || !fullText.includes('ogs-tool-call')) {
    return { text: fullText ?? '', toolCalls: [] };
  }
  const allowed = new Set(
    (Array.isArray(tools) ? tools : [])
      .map((t) => t?.function?.name)
      .filter((n) => typeof n === 'string' && n),
  );
  const toolCalls = [];
  const re = /```ogs-tool-call\s*\r?\n([\s\S]*?)```/g;
  const cleaned = fullText.replace(re, (match, rawJson) => {
    try {
      const parsed = JSON.parse(String(rawJson).trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      let matchedAny = false;
      for (const item of items) {
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        if (!name || !allowed.has(name)) continue;
        let argsObj;
        if (item.arguments === undefined) {
          argsObj = {};
        } else if (item.arguments !== null && typeof item.arguments === 'object' && !Array.isArray(item.arguments)) {
          argsObj = item.arguments;
        } else if (typeof item.arguments === 'string' && item.arguments.trim()) {
          try {
            const parsedArgs = JSON.parse(item.arguments);
            if (parsedArgs !== null && typeof parsedArgs === 'object' && !Array.isArray(parsedArgs)) {
              argsObj = parsedArgs;
            }
          } catch { /* invalid JSON string -> reject call */ }
        }
        if (argsObj === undefined) continue;
        toolCalls.push({
          id: `call_host_${Date.now().toString(36)}_${hostToolCallSequence++}`,
          name,
          arguments: JSON.stringify(argsObj),
        });
        matchedAny = true;
      }
      return matchedAny ? '' : match;
    } catch {
      return match;
    }
  });
  return { text: cleaned.trim(), toolCalls };
}

/** Stages data-URL image attachments (newest-first priority, chronological output) into scratchDir. */
export function extractImagesFromMessages(messages, scratchDir) {
  const files = [];
  const blocks = [];
  if (!Array.isArray(messages)) return { files, blocks };
  let totalBytes = 0;
  const picked = [];

  for (let mi = messages.length - 1; mi >= 0 && picked.length < MAX_IMAGES; mi -= 1) {
    const m = messages[mi];
    if (!m || !Array.isArray(m.content)) continue;
    for (let pi = m.content.length - 1; pi >= 0 && picked.length < MAX_IMAGES; pi -= 1) {
      const part = m.content[pi];
      if (!part || typeof part !== 'object' || part.type !== 'image_url') continue;
      const url = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url;
      if (typeof url !== 'string') continue;
      const match = DATA_IMG_RE.exec(url.trim());
      if (!match) continue;
      const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      const b64 = match[2].replace(/\s+/g, '');
      const buf = Buffer.from(b64, 'base64');
      if (!buf.length || totalBytes + buf.length > MAX_IMAGE_BYTES) continue;
      totalBytes += buf.length;
      picked.push({ mimeType, data: b64, buf });
    }
  }

  picked.reverse();
  for (const img of picked) {
    blocks.push({ mimeType: img.mimeType, data: img.data });
    if (scratchDir) {
      const ext = EXT_BY_MIME[img.mimeType] ?? 'png';
      const filePath = join(scratchDir, `img-${files.length}.${ext}`);
      writeFileSync(filePath, img.buf);
      files.push(filePath);
    }
  }
  return { files, blocks };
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

function parseCallArgs(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { return JSON.parse(raw); } catch { return raw; }
  }
  return {};
}

/** Builds a correlated multi-turn prompt for host CLIs preserving tool_call_id, tool names, and arguments. */
export function buildChatPrompt(body) {
  const system = typeof body.system === 'string' ? body.system.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const toolsBlock = formatToolsPrompt(body.tools);

  if (!system && !toolsBlock && messages.length === 0) return prompt;

  const toolNameById = new Map();
  const sections = [];
  if (system) sections.push(`System:\n${system}`);
  if (toolsBlock) sections.push(toolsBlock);
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const text = extractMessageText(msg.content).trim();
    const role = msg.role === 'assistant' ? 'Assistant' : msg.role === 'tool' ? 'Tool' : 'User';
    let calls = '';
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      const blocks = msg.tool_calls.map((c) => {
        const id = typeof c?.id === 'string' && c.id ? c.id : undefined;
        const name = typeof c?.function?.name === 'string' ? c.function.name : '';
        if (id && name) toolNameById.set(id, name);
        const payload = { ...(id ? { id } : {}), name, arguments: parseCallArgs(c?.function?.arguments) };
        return `\`\`\`ogs-tool-call\n${JSON.stringify(payload)}\n\`\`\``;
      });
      calls = `\n${blocks.join('\n')}`;
    }
    let toolLabel = '';
    if (msg.role === 'tool') {
      const callId = typeof msg.tool_call_id === 'string' && msg.tool_call_id ? msg.tool_call_id : '';
      const resolvedName = (typeof msg.name === 'string' && msg.name) || (callId ? toolNameById.get(callId) : '') || '';
      const meta = [resolvedName, callId ? `id=${callId}` : ''].filter(Boolean).join(' | ');
      toolLabel = meta ? ` (${meta})` : '';
    }
    if (!text && !calls) continue;
    sections.push(`${role}${toolLabel}:\n${text}${calls}`.trim());
  }
  if (prompt) sections.push(`User:\n${prompt}`);
  return sections.join('\n\n');
}

/** Reads public listed model slugs from Codex CLI's local models_cache.json (never reads auth/credentials). */
export function readCodexCachedModels() {
  try {
    const raw = readFileSync(join(homedir(), '.codex', 'models_cache.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.models)) return [];
    const out = [];
    for (const m of parsed.models) {
      if (!m || typeof m !== 'object' || m.visibility !== 'list') continue;
      const slug = typeof m.slug === 'string' ? m.slug.trim() : '';
      if (!/^[A-Za-z0-9._:-]{1,80}$/.test(slug)) continue;
      const name = typeof m.display_name === 'string' && m.display_name.trim() ? m.display_name.trim() : slug;
      out.push({ slug, name });
    }
    return out;
  } catch {
    return [];
  }
}

export const ALLOWED_ACCOUNTS = Object.freeze(['antigravity', 'codex', 'claude']);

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

export function specFor(id) {
  if (typeof id !== 'string' || !ALLOWED_ACCOUNTS.includes(id)) return null;
  return ACCOUNT_SPECS[id] ?? null;
}

export function firstLine(text) {
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line) return line.slice(0, 240);
  }
  return '';
}

export function appendDiag(buf, chunk, maxBytes = 16 * 1024) {
  if (buf.length >= maxBytes) return buf;
  const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
  return (buf + text).slice(0, maxBytes);
}

export function createLineReader(onLine, maxLineBytes = 256 * 1024) {
  let buf = '';
  return {
    push(chunk) {
      buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      if (buf.length > maxLineBytes) buf = buf.slice(-maxLineBytes);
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
