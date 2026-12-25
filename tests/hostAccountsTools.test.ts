// @ts-nocheck -- tests OGS Director tool-calling + multimodal image transport across host subscription CLIs
import { EventEmitter } from 'node:events';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createHostAccountsHandler } from '../server/host-accounts.js';

const PNG_1X1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const PLAN_TOOL = {
  type: 'function',
  function: {
    name: 'propose_plan',
    description: 'Create an execution plan',
    parameters: { type: 'object', properties: { title: { type: 'string' } } },
  },
};

function createMockRes() {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(Buffer.from(c)));
  const res = Object.assign(out, {
    statusCode: 0,
    hdrs: {} as Record<string, string>,
    setHeader(k: string, v: string) { res.hdrs[k.toLowerCase()] = v; },
  });
  const done = new Promise<{ status: number; text: string }>((resolve) => {
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
  });
  return { res, done };
}

async function callChat(handler: (req: unknown, res: unknown, path: string) => Promise<void>, body: unknown) {
  const raw = JSON.stringify(body);
  const req = Object.assign(Readable.from([Buffer.from(raw)]), {
    method: 'POST',
    url: '/x/store/accounts/chat',
    headers: { host: 'localhost:5173', 'x-ogs': '1' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  const { res, done } = createMockRes();
  await handler(req, res, '/accounts/chat');
  return done;
}

function createFakeChild(onStdin?: (line: string, child: EventEmitter & { stdout: PassThrough }) => void) {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough; stderr: PassThrough; stdin: Writable;
    killed: boolean; exitCode: number | null; pid: number; kill: () => boolean;
  };
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.exitCode = null;
  child.pid = 424242;
  child.kill = () => { child.killed = true; return true; };
  let buf = '';
  child.stdin = new Writable({
    write(chunk, _enc, cb) {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const l of lines) if (l.trim()) onStdin?.(l, child);
      cb();
    },
    final(cb) {
      if (buf.trim()) onStdin?.(buf, child);
      cb();
    },
  });
  return child;
}

function parseSse(text: string) {
  return text.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
}

describe('host subscription Director parity (OGS app tools + multimodal vision)', () => {
  it('Codex: stages image via -i and bridges ogs-tool-call to native OpenAI SSE tool_calls', async () => {
    let capturedArgs: string[] = [];
    const spawnFn = vi.fn((_bin: string, args: string[]) => {
      capturedArgs = args;
      const child = createFakeChild();
      queueMicrotask(() => {
        const reply = 'Planning now.\n```ogs-tool-call\n{"name":"propose_plan","arguments":{"title":"Hero shot","steps":[]}}\n```';
        child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: reply } }) + '\n');
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, {
      id: 'codex',
      system: 'You are the OGS Director.',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Analyze this photo' }, { type: 'image_url', image_url: { url: PNG_1X1 } }] }],
      tools: [PLAN_TOOL],
    });

    expect(res.status).toBe(200);
    const imgIdx = capturedArgs.indexOf('-i');
    expect(imgIdx).toBeGreaterThan(-1);
    expect(capturedArgs[imgIdx + 1]).toMatch(/img-0\.png$/);

    const chunks = parseSse(res.text);
    const toolChunk = chunks.find((c) => c.choices?.[0]?.delta?.tool_calls);
    expect(toolChunk).toBeDefined();
    expect(toolChunk.choices[0].finish_reason).toBe('tool_calls');
    expect(toolChunk.choices[0].delta.tool_calls[0].function.name).toBe('propose_plan');
    expect(JSON.parse(toolChunk.choices[0].delta.tool_calls[0].function.arguments)).toEqual({ title: 'Hero shot', steps: [] });
  });

  it('Claude: sends Anthropic base64 image block via --input-format stream-json and bridges tool_calls', async () => {
    let capturedArgs: string[] = [];
    let stdinMsg: Record<string, unknown> | null = null;
    const spawnFn = vi.fn((_bin: string, args: string[]) => {
      capturedArgs = args;
      return createFakeChild((line, child) => {
        stdinMsg = JSON.parse(line);
        const reply = '```ogs-tool-call\n{"name":"propose_plan","arguments":{"title":"Poster"}}\n```';
        child.stdout.write(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } }) + '\n');
        child.emit('close', 0);
      });
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, {
      id: 'claude',
      system: 'OGS Director',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Inspect' }, { type: 'image_url', image_url: { url: PNG_1X1 } }] }],
      tools: [PLAN_TOOL],
    });

    expect(res.status).toBe(200);
    expect(capturedArgs).toContain('--input-format');
    expect(capturedArgs).toContain('stream-json');
    const blocks = (stdinMsg as { message: { content: Array<Record<string, unknown>> } }).message.content;
    const imgBlock = blocks.find((b) => b.type === 'image');
    expect(imgBlock).toBeDefined();
    expect((imgBlock?.source as { media_type: string }).media_type).toBe('image/png');

    const toolChunk = parseSse(res.text).find((c) => c.choices?.[0]?.delta?.tool_calls);
    expect(toolChunk.choices[0].delta.tool_calls[0].function.name).toBe('propose_plan');
  });

  it('Antigravity ACP: sends image content block in session/prompt and bridges tool_calls', async () => {
    let promptParams: Record<string, unknown> | null = null;
    const spawnFn = vi.fn(() =>
      createFakeChild((line, child) => {
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
        } else if (msg.method === 'session/new') {
          child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 's1' } }) + '\n');
        } else if (msg.method === 'session/prompt') {
          promptParams = msg.params;
          const reply = '```ogs-tool-call\n{"name":"propose_plan","arguments":{"title":"ACP Plan"}}\n```';
          child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } } } }) + '\n');
          child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\n');
          child.emit('close', 0);
        }
      }),
    );

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, {
      id: 'antigravity',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Look at this' }, { type: 'image_url', image_url: { url: PNG_1X1 } }] }],
      tools: [PLAN_TOOL],
    });

    expect(res.status).toBe(200);
    const promptBlocks = (promptParams as { prompt: Array<Record<string, unknown>> }).prompt;
    const imgBlock = promptBlocks.find((b) => b.type === 'image');
    expect(imgBlock).toMatchObject({ type: 'image', mimeType: 'image/png' });

    const toolChunk = parseSse(res.text).find((c) => c.choices?.[0]?.delta?.tool_calls);
    expect(toolChunk.choices[0].delta.tool_calls[0].function.name).toBe('propose_plan');
  });

  it('ignores non-allowlisted tool names inside ogs-tool-call blocks', async () => {
    const spawnFn = vi.fn(() => {
      const child = createFakeChild();
      queueMicrotask(() => {
        const reply = '```ogs-tool-call\n{"name":"evil_shell_exec","arguments":{"cmd":"rm -rf /"}}\n```';
        child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: reply } }) + '\n');
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, {
      id: 'codex',
      messages: [{ role: 'user', content: 'Hi' }],
      tools: [PLAN_TOOL],
    });

    expect(res.status).toBe(200);
    const chunks = parseSse(res.text);
    expect(chunks.find((c) => c.choices?.[0]?.delta?.tool_calls)).toBeUndefined();
    expect(chunks.at(-1)?.choices?.[0]?.finish_reason).toBe('stop');
  });
});
