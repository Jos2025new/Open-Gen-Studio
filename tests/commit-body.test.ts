import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { bytesBelow } from '../src/lib/disk';
import { commitBodyText, SYNC_LIMIT, type SessionText } from '../src/lib/saveWorker';
import { createSaveHandler, type SaveRequest } from '../src/lib/saveWorkerCore';

/*
 * The disk commit body built off the main thread (history 088): the server must receive the same bytes as before, a
 * worker failure falls back to building the text here, and a retry of the same commit keeps its commitId.
 */
vi.mock('../src/lib/writerLock', () => ({ holdsWriterLock: () => true }));

/** The body as disk.ts built it before 088 (one string, sessions escaped inline). */
const oldBody = (head: string, list: SessionText[], tail: string) =>
  `${head}${list.map(([id, text]) => `${JSON.stringify(id)}:${JSON.stringify(text)}`).join(',')}${tail}`;

/** A fake Worker running the real save worker core (saveWorkerCore.ts) in this thread; `mode` makes it fail. */
const fake = { mode: 'ok' as 'ok' | 'error' | 'crash' | 'silent', made: 0, posted: 0 };
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  handle = createSaveHandler(new IDBFactory());
  constructor() { fake.made++; }
  postMessage(msg: SaveRequest) {
    fake.posted++;
    setTimeout(async () => {
      if (fake.mode === 'crash') return this.onerror?.();
      if (fake.mode === 'silent') return;
      this.onmessage?.({ data: fake.mode === 'error' ? { id: msg.id, error: 'boom' } : await this.handle(msg) });
    }, 0);
  }
  terminate() {}
}

const sent: Array<{ body: string; keepalive: boolean; wasBlob: boolean }> = [];
let status = 204;
beforeEach(() => {
  vi.resetModules();
  fake.mode = 'ok'; fake.made = 0; fake.posted = 0;
  sent.length = 0; status = 204;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/x/store/ping') return new Response('ok');
    const b = init?.body;
    sent.push({ body: typeof b === 'string' ? b : await (b as Blob).text(), keepalive: !!init?.keepalive, wasBlob: typeof b !== 'string' });
    return new Response(null, { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const big = JSON.stringify({ id: 'ses_a', shapes: Array.from({ length: 4000 }, (_, i) => ({ d: `M${i} 0C1 2 3 4 5 6Z`, fill: 'hsl(1 2% 3%)', note: 'ñ "q" \\  ' })) });
const commit = (savedAt: number, text: string) => ({ savedAt, version: 1, globals: '{"settings":{}}', order: ['ses_a'], changed: [['ses_a', text]] as SessionText[] });
const strip = (body: string) => { const o = JSON.parse(body); delete o.commitId; return o; };

describe('commit body', () => {
  it('is the same text the old inline build gave, with ids and texts escaped', () => {
    const list: SessionText[] = [['ses_"a', big], ['b', '{"x":" ñ"}']];
    expect(commitBodyText('{"savedAt":1,"sessions":{', list, '},"commitId":"c"}')).toBe(oldBody('{"savedAt":1,"sessions":{', list, '},"commitId":"c"}'));
  });

  it('measures bytes, not characters, near the keepalive limit', () => {
    for (const text of ['a'.repeat(59_999), 'a'.repeat(60_000), 'ñ'.repeat(29_999), 'ñ'.repeat(30_000), '€'.repeat(19_999), '€'.repeat(20_001)]) {
      expect(bytesBelow(text, 60_000)).toBe(new TextEncoder().encode(text).length < 60_000);
    }
    expect(bytesBelow(new Blob(['a'.repeat(10)]), 60_000)).toBe(true);
  });

  it('sends a large session as a worker-built Blob with the same bytes as the main-thread build', async () => {
    expect(big.length).toBeGreaterThan(SYNC_LIMIT);
    const { disk } = await import('../src/lib/disk');
    expect(await disk.setCommit(commit(1000, big))).toBe('ok');
    expect(fake.posted).toBe(1);
    expect(sent[0].wasBlob).toBe(true);
    expect(sent[0].keepalive).toBe(false);

    vi.resetModules();
    vi.stubGlobal('Worker', undefined);
    const plain = await import('../src/lib/disk');
    expect(await plain.disk.setCommit(commit(1000, big))).toBe('ok');
    expect(sent[1].wasBlob).toBe(false);
    expect(strip(sent[0].body)).toEqual(strip(sent[1].body));
    expect(sent[0].body.replace(/"commitId":"[^"]+"/, '')).toBe(sent[1].body.replace(/"commitId":"[^"]+"/, ''));
  });

  it('keeps small commits on the main thread, as before', async () => {
    const { disk } = await import('../src/lib/disk');
    expect(await disk.setCommit(commit(1000, '{"id":"ses_a"}'))).toBe('ok');
    expect(fake.made).toBe(0);
    expect(sent[0]).toMatchObject({ wasBlob: false, keepalive: true });
  });

  for (const mode of ['error', 'crash'] as const) {
    it(`falls back to the main-thread text when the worker ${mode === 'error' ? 'reports an error' : 'crashes'}`, async () => {
      fake.mode = mode;
      const { disk } = await import('../src/lib/disk');
      expect(await disk.setCommit(commit(1000, big))).toBe('ok');
      expect(sent[0].wasBlob).toBe(false);
      expect(JSON.parse(sent[0].body).sessions.ses_a).toBe(big);
    });
  }

  it('rejects instead of hanging when the fallback build itself throws, and the next commit still goes out', async () => {
    fake.mode = 'error';
    const { disk } = await import('../src/lib/disk');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stringify = JSON.stringify;
    vi.spyOn(JSON, 'stringify').mockImplementation(((v: unknown, ...rest: never[]) => { if (v === big) throw new RangeError('Invalid string length'); return stringify(v, ...rest); }) as typeof JSON.stringify);
    expect(await disk.setCommit(commit(1000, big))).toBe('fail');
    vi.mocked(JSON.stringify).mockRestore();
    expect(await disk.setCommit(commit(1001, '{"id":"ses_a"}'))).toBe('ok');
  });

  it('falls back when the worker never answers', async () => {
    vi.useFakeTimers();
    try {
      fake.mode = 'silent';
      const { disk } = await import('../src/lib/disk');
      const r = disk.setCommit(commit(1000, big));
      await vi.advanceTimersByTimeAsync(15_001);
      expect(await r).toBe('ok');
      expect(JSON.parse(sent[0].body).sessions.ses_a).toBe(big);
    } finally { vi.useRealTimers(); }
  });

  it('a retry of the same large commit keeps its commitId and is not listed in retryOf', async () => {
    const { disk } = await import('../src/lib/disk');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    status = 500;
    expect(await disk.setCommit(commit(1000, big))).toBe('fail');
    // The first failure changes the delta (the whole order is stated); from then on the same commit is the same body.
    expect(await disk.setCommit(commit(1000, big))).toBe('fail');
    status = 204;
    // The same text as a different string object: equal content is the same commit.
    expect(await disk.setCommit(commit(1000, (' ' + big).slice(1)))).toBe('ok');
    const [a, b, c] = sent.map((s) => JSON.parse(s.body));
    expect(b.commitId).not.toBe(a.commitId);
    expect(c.commitId).toBe(b.commitId);
    expect(c.retryOf).toEqual([a.commitId]);
  });

  it('a changed text after a failure is a new commit that names the unconfirmed one', async () => {
    const { disk } = await import('../src/lib/disk');
    status = 500;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await disk.setCommit(commit(1000, big));
    status = 204;
    await disk.setCommit(commit(1000, big.replace('ses_a', 'ses_A')));
    const [a, b] = sent.map((s) => JSON.parse(s.body));
    expect(b.commitId).not.toBe(a.commitId);
    expect(b.retryOf).toEqual([a.commitId]);
  });
});
