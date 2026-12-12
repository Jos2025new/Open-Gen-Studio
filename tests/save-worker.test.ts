import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaveHandler, type SaveRequest } from '../src/lib/saveWorkerCore';

/*
 * The save worker (history 088) end to end: the real idb.ts and idb-keyval over an in-memory IndexedDB, with a fake
 * Worker that runs the real worker core against the SAME database. Large format-2 writes go to the worker, small ones
 * stay here, all in call order; a crash falls back to writing here; an IndexedDB error is still an error; the disk
 * commit body reuses the session the worker already holds; the worker never blocks deleting the database.
 */
vi.mock('../src/lib/writerLock', () => ({ holdsWriterLock: () => true }));

const fake = { mode: 'ok' as 'ok' | 'crash' | 'error', delay: 0, reqs: [] as SaveRequest[] };
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  handle = createSaveHandler(indexedDB);
  dead = false;
  postMessage(msg: SaveRequest) {
    fake.reqs.push(msg);
    if (fake.mode === 'crash') { setTimeout(() => this.onerror?.(), 0); return; }
    // Like a browser: the work starts after `delay`, and a terminated worker does nothing more.
    setTimeout(async () => {
      if (this.dead) return;
      const r = fake.mode === 'error' && msg.kind === 'v2' ? { id: msg.id, error: 'QuotaExceededError' } : await this.handle(msg);
      if (!this.dead && msg.kind !== 'forget') this.onmessage?.({ data: r });
    }, fake.delay);
  }
  terminate() { this.dead = true; }
}

const commits: string[] = [];
let diskUp = false;
beforeEach(() => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  fake.mode = 'ok'; fake.delay = 0; fake.reqs.length = 0;
  commits.length = 0; diskUp = false;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/x/store/ping') return diskUp ? new Response('ok') : new Response(null, { status: 404 });
    if (url === '/x/store/v2/commit') {
      const b = init?.body;
      commits.push(typeof b === 'string' ? b : await (b as Blob).text());
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const bigSession = (tag: string) => JSON.stringify({ id: 'ses_a', tag, shapes: Array.from({ length: 6000 }, (_, i) => ({ i, d: 'M0 0C1 2 3 4 5 6Z', note: 'ñ "q"' })) });
const value = (sessions: Record<string, string>) => ({
  text: () => '', blob: () => new Blob([]),
  v2: { version: 1, globals: '{"settings":{}}', order: Object.keys(sessions), sessions: new Map(Object.entries(sessions)) },
}) as never;
const page = async () => (await import('../src/lib/idb')).stateDb;
/** What a fresh page reads from IndexedDB (format 2). */
async function reread(): Promise<Record<string, unknown>> {
  vi.resetModules();
  vi.stubGlobal('Worker', undefined);
  const db = await page();
  return JSON.parse((await db.get('ogs-app')) as string).state.sessions;
}

describe('save worker', () => {
  it('a large session is written by the worker and a fresh page reads it back', async () => {
    const db = await page();
    const text = bigSession('one');
    await db.set('ogs-app', value({ ses_a: text, ses_b: '{"id":"ses_b"}' }));
    expect(fake.reqs.filter((r) => r.kind === 'v2')).toHaveLength(1);
    const read = await reread();
    expect(JSON.stringify(read.ses_a)).toBe(text);
    expect(read.ses_b).toEqual({ id: 'ses_b' });
  });

  it('small writes stay on this thread', async () => {
    const db = await page();
    await db.set('ogs-app', value({ ses_b: '{"id":"ses_b"}' }));
    expect(fake.reqs).toHaveLength(0);
  });

  it('a slow large write and a quick small one land in call order', async () => {
    fake.delay = 30;
    const db = await page();
    expect(bigSession('x').length).toBeGreaterThan(200_000);
    const first = db.set('ogs-app', value({ ses_a: bigSession('first') }));
    const second = db.set('ogs-app', value({ ses_a: '{"id":"ses_a","tag":"second"}' }));
    await Promise.all([first, second]);
    expect(fake.reqs.filter((r) => r.kind === 'v2')).toHaveLength(1);
    expect((await reread()).ses_a).toEqual({ id: 'ses_a', tag: 'second' });
  });

  it('a worker that crashes mid-write: the same write is done here and nothing is lost', async () => {
    fake.mode = 'crash';
    const db = await page();
    const text = bigSession('crash');
    await db.set('ogs-app', value({ ses_a: text }));
    expect(fake.reqs).toHaveLength(1);
    expect(JSON.stringify((await reread()).ses_a)).toBe(text);
  });

  it('a worker that cannot write: the save is done here, and later ones stay here', async () => {
    fake.mode = 'error';
    const db = await page();
    const text = bigSession('quota');
    await db.set('ogs-app', value({ ses_a: text }));
    await db.set('ogs-app', value({ ses_a: bigSession('quota2') }));
    expect(fake.reqs.filter((r) => r.kind === 'v2')).toHaveLength(1);
    expect(JSON.stringify((await reread()).ses_a)).toBe(bigSession('quota2'));
  });

  it('a page that hides while a large write is still in the worker: the newest save is written here at once and wins', async () => {
    fake.delay = 50;
    const db = await page();
    const older = db.set('ogs-app', value({ ses_a: bigSession('older') }));
    await new Promise((r) => setTimeout(r, 5)); // the older write is in the worker now
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    const newer = db.set('ogs-app', value({ ses_a: bigSession('newer'), ses_b: '{"id":"ses_b"}' }));
    await Promise.all([older, newer]);
    await new Promise((r) => setTimeout(r, 80)); // a worker that was not ended would land its older write now
    expect(fake.reqs.filter((r) => r.kind === 'v2')).toHaveLength(1);
    const read = await reread();
    expect(JSON.stringify(read.ses_a)).toBe(bigSession('newer'));
    expect(read.ses_b).toEqual({ id: 'ses_b' });
  });

  it('a large write still in the worker when the page hides is redone here at once', async () => {
    fake.delay = 50;
    const db = await page();
    const saving = db.set('ogs-app', value({ ses_a: bigSession('in-flight') }));
    await new Promise((r) => setTimeout(r, 5));
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    const t0 = Date.now();
    (await import('../src/lib/idb')).pageLeaving();
    await saving;
    // Done here, not by the worker 50 ms later (which a closing page would not live to see).
    expect(Date.now() - t0).toBeLessThan(40);
    expect(JSON.stringify((await reread()).ses_a)).toBe(bigSession('in-flight'));
  });

  it('an older save skipped by the commit written at hide is not sent to the disk after it', async () => {
    diskUp = true;
    fake.delay = 50;
    const db = await page();
    const older = db.set('ogs-app', value({ ses_a: bigSession('older') }));
    await new Promise((r) => setTimeout(r, 5));
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    const newer = db.set('ogs-app', value({ ses_a: bigSession('newer') }));
    expect(await older).toBe('browser-only'); // not the result of a send it did not make
    await newer;
    expect(commits.map((c) => JSON.parse(c).sessions.ses_a?.includes('"tag":"newer"'))).toEqual([true]);
  });

  it('a session text written here afterwards is let go by the worker', async () => {
    const db = await page();
    await db.set('ogs-app', value({ ses_a: bigSession('held') }));
    await db.set('ogs-app', value({ ses_a: '{"id":"ses_a","small":true}' }));
    expect(fake.reqs.at(-1)).toMatchObject({ kind: 'forget', drop: ['ses_a'] });
  });

  it('the disk commit names the session the worker holds and the server gets the full, same bytes', async () => {
    diskUp = true;
    const db = await page();
    const text = bigSession('disk');
    expect(await db.set('ogs-app', value({ ses_a: text }))).toBe('ok');
    const body = fake.reqs.find((r) => r.kind === 'body');
    expect(body && body.kind === 'body' && body.sessions).toEqual([['ses_a', null]]);
    expect(JSON.parse(commits[0]).sessions.ses_a).toBe(text);
  });

  it('the worker connection never blocks deleting the database (wipe)', async () => {
    const factory = new IDBFactory();
    const handle = createSaveHandler(factory);
    expect(await handle({ id: 1, kind: 'v2', puts: [['globals', '{}']], dels: [], hold: [], drop: [] })).toEqual({ id: 1, ok: true });
    const outcome = await new Promise<string>((resolve) => {
      const req = factory.deleteDatabase('ogs-store-v2');
      req.onsuccess = () => resolve('deleted');
      req.onblocked = () => resolve('blocked');
    });
    expect(outcome).toBe('deleted');
    // The next write opens a new connection.
    expect(await handle({ id: 2, kind: 'v2', puts: [['globals', '{}']], dels: [], hold: [], drop: [] })).toEqual({ id: 2, ok: true });
  });
});
