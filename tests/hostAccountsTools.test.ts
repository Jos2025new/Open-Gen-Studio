// @ts-nocheck -- tests OGS Director tool-calling + multimodal image transport across host subscription CLIs
import { EventEmitter } from 'node:events';
import { PassThrough, Readable, Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createHostAccountsHandler } from '../server/host-accounts.js';
import { extractOgsToolCalls } from '../server/host-accounts-parse.js';
import { readSse } from '../src/lib/http';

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

  it('completes a 2-turn tool loop correlating two calls to the same tool by tool_call_id', async () => {
    const readTool = {
      type: 'function',
      function: { name: 'read_doc', description: 'Read a document', parameters: { type: 'object', properties: { docId: { type: 'string' } } } },
    };
    const capturedPrompts: string[] = [];
    let turn = 0;
    const spawnFn = vi.fn(() => {
      turn += 1;
      const thisTurn = turn;
      let stdinBuf = '';
      const child = createFakeChild((line) => {
        stdinBuf += (stdinBuf ? '\n' : '') + line;
      });
      child.stdin.on('finish', () => {
        capturedPrompts[thisTurn - 1] = stdinBuf;
        if (thisTurn === 1) {
          const reply = [
            '```ogs-tool-call',
            '{"name":"read_doc","arguments":{"docId":"doc-A","page":1}}',
            '```',
            '```ogs-tool-call',
            '{"name":"read_doc","arguments":"{\\"docId\\":\\"doc-B\\",\\"page\\":2}"}',
            '```',
          ].join('\n');
          child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: reply } }) + '\n');
          child.emit('close', 0);
        } else {
          child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm2', type: 'agent_message', text: 'Combined Alpha + Beta.' } }) + '\n');
          child.emit('close', 0);
        }
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res1 = await callChat(handler, {
      id: 'codex',
      messages: [{ role: 'user', content: 'Compare doc-A and doc-B' }],
      tools: [readTool],
    });
    expect(res1.status).toBe(200);
    const tcChunk = parseSse(res1.text).find((c) => c.choices?.[0]?.delta?.tool_calls);
    const calls = tcChunk.choices[0].delta.tool_calls;
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[0].function.arguments)).toEqual({ docId: 'doc-A', page: 1 });
    expect(JSON.parse(calls[1].function.arguments)).toEqual({ docId: 'doc-B', page: 2 });
    expect(calls[0].id).not.toBe(calls[1].id);

    // Turn 2: OGS sends assistant tool_calls + role:'tool' results (with tool_call_id only, matching LlmMessage)
    const res2 = await callChat(handler, {
      id: 'codex',
      messages: [
        { role: 'user', content: 'Compare doc-A and doc-B' },
        { role: 'assistant', content: '', tool_calls: calls },
        { role: 'tool', tool_call_id: calls[0].id, content: '{"summary":"Alpha"}' },
        { role: 'tool', tool_call_id: calls[1].id, content: '{"summary":"Beta"}' },
      ],
      tools: [readTool],
    });
    expect(res2.status).toBe(200);
    // Verify turn-2 CLI prompt preserved both IDs, args, and correlated tool results
    expect(capturedPrompts[1]).toContain(`"id":"${calls[0].id}"`);
    expect(capturedPrompts[1]).toContain(`"id":"${calls[1].id}"`);
    expect(capturedPrompts[1]).toContain(`Tool (read_doc | id=${calls[0].id}):`);
    expect(capturedPrompts[1]).toContain(`Tool (read_doc | id=${calls[1].id}):`);
    expect(capturedPrompts[1]).toContain('{"summary":"Alpha"}');
    expect(capturedPrompts[1]).toContain('{"summary":"Beta"}');

    const chunks2 = parseSse(res2.text);
    const textChunk = chunks2.find((c) => c.choices?.[0]?.delta?.content);
    expect(textChunk.choices[0].delta.content).toBe('Combined Alpha + Beta.');
    expect(chunks2.at(-1).choices[0].finish_reason).toBe('stop');
  });

  it('accepts a >2 MiB image attachment (~3.3 MiB base64) and rejects payloads over 16 MiB with 413', async () => {
    const bigBuf = Buffer.alloc(2.5 * 1024 * 1024, 0x41);
    const bigDataUrl = `data:image/png;base64,${bigBuf.toString('base64')}`;
    let capturedArgs: string[] = [];
    const spawnFn = vi.fn((_bin: string, args: string[]) => {
      capturedArgs = args;
      const child = createFakeChild();
      queueMicrotask(() => {
        child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'Saw large image.' } }) + '\n');
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const okRes = await callChat(handler, {
      id: 'codex',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Describe' }, { type: 'image_url', image_url: { url: bigDataUrl } }] }],
    });
    expect(okRes.status).toBe(200);
    expect(capturedArgs).toContain('-i');

    // Payload exceeding 16 MiB HTTP cap must return 413 without spawning CLI
    const huge = 'x'.repeat(17 * 1024 * 1024);
    const tooBigRes = await callChat(handler, { id: 'codex', prompt: huge });
    expect(tooBigRes.status).toBe(413);
    expect(spawnFn).toHaveBeenCalledTimes(1);
  });

  it('prioritizes the newest turn image when conversation history already exceeds 8 images', async () => {
    let sentBlocks: Array<Record<string, unknown>> = [];
    const spawnFn = vi.fn(() =>
      createFakeChild((line, child) => {
        const parsed = JSON.parse(line);
        sentBlocks = parsed.message.content.filter((b: Record<string, unknown>) => b.type === 'image');
        child.stdout.write(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'OK' }] } }) + '\n');
        child.emit('close', 0);
      }),
    );

    const oldImg = `data:image/png;base64,${Buffer.from('OLD').toString('base64')}`;
    const newestImg = `data:image/png;base64,${Buffer.from('NEWEST_TURN').toString('base64')}`;
    const messages = [
      ...Array.from({ length: 8 }, (_, i) => ({
        role: 'user',
        content: [{ type: 'text', text: `old ${i}` }, { type: 'image_url', image_url: { url: oldImg } }],
      })),
      { role: 'user', content: [{ type: 'text', text: 'current' }, { type: 'image_url', image_url: { url: newestImg } }] },
    ];

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, { id: 'claude', messages });
    expect(res.status).toBe(200);
    expect(sentBlocks).toHaveLength(8);
    expect((sentBlocks.at(-1)?.source as { data: string }).data).toBe(Buffer.from('NEWEST_TURN').toString('base64'));
  });

  it('rejects array, null, and invalid JSON string arguments instead of coercing them to {}', () => {
    const tools = [PLAN_TOOL];
    const invalidPayloads = [
      '{"name":"propose_plan","arguments":[]}',
      '{"name":"propose_plan","arguments":["x"]}',
      '{"name":"propose_plan","arguments":"{invalid-json"}',
      '{"name":"propose_plan","arguments":null}',
    ];
    for (const json of invalidPayloads) {
      const out = extractOgsToolCalls(`\`\`\`ogs-tool-call\n${json}\n\`\`\``, tools);
      expect(out.toolCalls).toEqual([]);
    }

    const validObj = extractOgsToolCalls('```ogs-tool-call\n{"name":"propose_plan","arguments":{"title":"Valid"}}\n```', tools);
    expect(validObj.toolCalls).toHaveLength(1);
    expect(JSON.parse(validObj.toolCalls[0].arguments)).toEqual({ title: 'Valid' });

    const validStr = extractOgsToolCalls('```ogs-tool-call\n{"name":"propose_plan","arguments":"{\\"title\\":\\"FromStr\\"}"}\n```', tools);
    expect(validStr.toolCalls).toHaveLength(1);
    expect(JSON.parse(validStr.toolCalls[0].arguments)).toEqual({ title: 'FromStr' });
  });

  it('emits periodic data: {"choices":[]} keepalives delivered by readSse() to reset STALL_MS while thinking', async () => {
    const spawnFn = vi.fn(() => {
      const child = createFakeChild();
      setTimeout(() => {
        const reply = '```ogs-tool-call\n{"name":"propose_plan","arguments":{"title":"Slow Plan"}}\n```';
        child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: reply } }) + '\n');
        child.emit('close', 0);
      }, 130);
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn, keepaliveMs: 25 });
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({
      id: 'codex',
      messages: [{ role: 'user', content: 'Think hard and plan' }],
      tools: [PLAN_TOOL],
    }))]), {
      method: 'POST',
      url: '/x/store/accounts/chat',
      headers: { host: 'localhost:5173', 'x-ogs': '1' },
      socket: { remoteAddress: '127.0.0.1' },
    });

    // Pipe the Node PassThrough directly into a Web ReadableStream so readSse() consumes live chunks
    const { res } = createMockRes();
    const webStream = new ReadableStream<Uint8Array>({
      start(controller) {
        res.on('data', (chunk) => controller.enqueue(new Uint8Array(chunk)));
        res.on('end', () => controller.close());
        res.on('error', (err) => controller.error(err));
      },
    });
    void handler(req, res, '/accounts/chat');

    // Watchdog shorter than the 130ms CLI thinking delay (75ms) — must NOT stall thanks to 25ms data keepalives
    const ac = new AbortController();
    let stalled = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const arm = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => { stalled = true; ac.abort(); }, 75);
    };
    arm();

    let keepaliveCount = 0;
    let gotToolCall = false;
    try {
      for await (const raw of readSse(webStream, ac.signal)) {
        arm();
        if (raw === '[DONE]') break;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.choices) && parsed.choices.length === 0) keepaliveCount += 1;
        if (parsed.choices?.[0]?.delta?.tool_calls?.[0]?.function?.name === 'propose_plan') gotToolCall = true;
      }
    } finally {
      if (watchdog) clearTimeout(watchdog);
    }

    expect(stalled).toBe(false);
    expect(keepaliveCount).toBeGreaterThanOrEqual(2);
    expect(gotToolCall).toBe(true);
  });

  it('ignores transient Codex Reconnecting... events when a reply arrives and forwards -m for submodels', async () => {
    let capturedArgs: string[] = [];
    const spawnFn = vi.fn((_bin: string, args: string[]) => {
      capturedArgs = args;
      const child = createFakeChild();
      queueMicrotask(() => {
        child.stdout.write(JSON.stringify({ type: 'error', message: 'Reconnecting... 1/5 (transient)' }) + '\n');
        child.stdout.write(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'Recovered reply.' } }) + '\n');
        child.emit('close', 0);
      });
      return child;
    });

    const handler = createHostAccountsHandler({ execFileFn: vi.fn(), spawnFn });
    const res = await callChat(handler, {
      id: 'codex',
      model: 'host:codex/gpt-5.4',
      messages: [{ role: 'user', content: 'Hello' }],
    });

    expect(res.status).toBe(200);
    const mIdx = capturedArgs.indexOf('-m');
    expect(mIdx).toBeGreaterThan(-1);
    expect(capturedArgs[mIdx + 1]).toBe('gpt-5.4');
    const chunks = parseSse(res.text);
    expect(chunks.find((c) => c.choices?.[0]?.delta?.content)?.choices?.[0]?.delta?.content).toBe('Recovered reply.');
  });
});
