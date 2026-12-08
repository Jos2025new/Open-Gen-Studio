import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/writerLock', () => ({ holdsWriterLock: () => true }));
import { localStore } from '../server/local-store.js';

const json = (v: unknown) => JSON.stringify(v);
const dirs: string[] = [];

async function mountStore() {
  const dir = await mkdtemp(join(tmpdir(), 'ogs-v2-delta-'));
  dirs.push(dir);
  let handler: ((req: unknown, res: unknown, next?: () => void) => Promise<void> | void) | null = null;
  const plugin = localStore(dir, '.');
  (plugin.configureServer as (s: unknown) => void)({
    middlewares: {
      use(a: unknown, b?: unknown) { handler = (typeof a === 'function' ? a : b) as typeof handler; },
    },
  });
  async function call(method: string, url: string, body = '') {
    let status = 200;
    let out = '';
    const req = {
      method,
      url,
      headers: { 'x-ogs': '1', host: '127.0.0.1:5183' },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() {
        if (body) yield new TextEncoder().encode(body);
      },
    };
    await new Promise<void>((resolve) => {
      const res = {
        set statusCode(code: number) { status = code; },
        get statusCode() { return status; },
        setHeader() {},
        end(chunk?: string | Uint8Array) {
          if (chunk != null) out += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
          resolve();
        },
      };
      handler!(req, res, () => { status = 404; resolve(); });
    });
    return { status, text: out };
  }
  return { dir, call };
}

function stubFetchTo(call: (method: string, url: string, body?: string) => Promise<{ status: number; text: string }>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const r = await call(init?.method ?? 'GET', String(url), typeof init?.body === 'string' ? init.body : '');
    return new Response(r.status === 204 ? null : r.text, { status: r.status });
  }));
}

afterEach(async () => {
  vi.unstubAllGlobals();
  while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true });
});

describe('store-v2 delta commits (Ola 0)', () => {
  it('accepts disk.setCommit delta after a fresh state.json write and rotates spendLog accurately', async () => {
    vi.resetModules();
    const { dir, call } = await mountStore();
    stubFetchTo(call);
    const { disk } = await import('../src/lib/disk');
    disk.reset();

    const s1 = { id: 'ses_a', name: 'One', feed: [{ id: 'm1', role: 'user', text: 'hello' }] };
    const s2 = { id: 'ses_b', name: 'Two', feed: [] };
    const initialState = json({
      savedAt: 1000,
      state: {
        ui: { zoom: 1 },
        generations: { g1: { id: 'g1', sessionId: 'ses_a', prompt: 'cat' } },
        assets: { a1: { id: 'a1', sessionId: 'ses_a', name: 'img.png' } },
        library: [{ id: 'lib_1', name: 'Card' }],
        spendLog: [{ id: 'sp1', usd: 0.01 }, { id: 'sp2', usd: 0.02 }, { id: 'sp3', usd: 0.03 }],
        sessions: { ses_a: s1, ses_b: s2 },
      },
      version: 1,
    });

    // Mirrors idb.ts when IndexedDB had local state and the fresh sandbox disk was empty: writes state.json.
    expect(await disk.setState(initialState)).toBe('ok');
    expect(existsSync(join(dir, 'state.json'))).toBe(true);
    expect(existsSync(join(dir, 'ogs.sqlite'))).toBe(false);

    // Next autosave sends a delta commit via disk.setCommit; rotates spendLog [sp1,sp2,sp3] -> [sp2,sp3,sp4].
    const g2 = {
      ui: { zoom: 2 },
      generations: { g1: { id: 'g1', sessionId: 'ses_a', prompt: 'cat' } },
      assets: { a1: { id: 'a1', sessionId: 'ses_a', name: 'img.png' } },
      library: [{ id: 'lib_1', name: 'Card' }, { id: 'lib_2', name: 'Badge' }],
      spendLog: [{ id: 'sp2', usd: 0.02 }, { id: 'sp3', usd: 0.03 }, { id: 'sp4', usd: 0.04 }],
    };
    const s1Updated = { ...s1, name: 'One edited' };
    const res = await disk.setCommit({
      savedAt: 2000,
      version: 1,
      globals: json(g2),
      globalsObj: g2,
      order: ['ses_a', 'ses_b'],
      changed: [['ses_a', json(s1Updated)]],
      all: [['ses_a', json(s1Updated)], ['ses_b', json(s2)]],
    });
    expect(res).toBe('ok');
    expect(existsSync(join(dir, 'store-v2', 'HEAD.json'))).toBe(true);
    expect(existsSync(join(dir, 'ogs.sqlite'))).toBe(false);
    expect(readdirSync(join(dir, 'backups')).some((f) => f.startsWith('format1-'))).toBe(true);

    // Follow-up incremental delta commit on store-v2/HEAD.json: reorder sessions, edit/delete records, rotate spendLog again.
    const g3 = {
      ui: { zoom: 3 },
      generations: { g2: { id: 'g2', sessionId: 'ses_b', prompt: 'dog' } },
      assets: { a1: { id: 'a1', sessionId: 'ses_a', name: 'img.png' } },
      library: [{ id: 'lib_2', name: 'Badge' }],
      spendLog: [{ id: 'sp3', usd: 0.03 }, { id: 'sp4', usd: 0.04 }, { id: 'sp5', usd: 0.05 }],
    };
    const res2 = await disk.setCommit({
      savedAt: 3000,
      version: 1,
      globals: json(g3),
      globalsObj: g3,
      order: ['ses_b', 'ses_a'],
      changed: [],
      all: [['ses_b', json(s2)], ['ses_a', json(s1Updated)]],
    });
    expect(res2).toBe('ok');

    const stored = JSON.parse((await call('GET', '/x/store/state')).text);
    expect(stored.savedAt).toBe(3000);
    expect(stored.state.ui).toEqual({ zoom: 3 });
    expect(Object.keys(stored.state.sessions)).toEqual(['ses_b', 'ses_a']);
    expect(stored.state.sessions.ses_a.name).toBe('One edited');
    expect(Object.keys(stored.state.generations)).toEqual(['g2']);
    expect(stored.state.library).toEqual([{ id: 'lib_2', name: 'Badge' }]);
    expect(stored.state.spendLog.map((e: { id: string }) => e.id)).toEqual(['sp3', 'sp4', 'sp5']);
  });

  it('preserves baseAt conflict, possible-loss + keep, and guards against malformed deltas', async () => {
    vi.resetModules();
    const { call } = await mountStore();
    stubFetchTo(call);
    const { disk } = await import('../src/lib/disk');
    disk.reset();

    const g1 = {
      ui: { zoom: 1 },
      generations: { g1: { id: 'g1', prompt: 'a' } },
      assets: {},
      library: [
        { id: 'l1', name: 'One' },
        { id: 'l2', name: 'Two' },
        { id: 'l3', name: 'Three' },
        { id: 'l4', name: 'Four' },
      ],
      spendLog: [{ id: 'sp1', usd: 0.01 }],
    };
    const initial = json({
      savedAt: 1000,
      state: {
        ...g1,
        sessions: {
          ses_a: { id: 'ses_a', feed: [{ id: 'm1', text: 'hello' }] },
          ses_b: { id: 'ses_b', feed: [{ id: 'm2', text: 'world' }] },
        },
      },
      version: 1,
    });
    expect(await disk.setState(initial)).toBe('ok');

    // Migrate to store-v2 via delta commit.
    expect(await disk.setCommit({
      savedAt: 2000,
      version: 1,
      globals: json(g1),
      globalsObj: g1,
      order: ['ses_a', 'ses_b'],
      changed: [],
      all: [
        ['ses_a', json({ id: 'ses_a', feed: [{ id: 'm1', text: 'hello' }] })],
        ['ses_b', json({ id: 'ses_b', feed: [{ id: 'm2', text: 'world' }] })],
      ],
    })).toBe('ok');

    // 1) Stale baseAt -> 409 conflict before applying delta.
    const conflictRes = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 2500, baseAt: 999, version: 1, delta: { small: '{"ui":{"zoom":9}}' }, sessions: {},
    }));
    expect(conflictRes.status).toBe(409);

    // 2) Malformed spend (negative from / non-string append) -> 400.
    const badSpend = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 2501, baseAt: 2000, version: 1, delta: { spend: { from: -1, append: [] } }, sessions: {},
    }));
    expect(badSpend.status).toBe(400);
    const badAppend = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 2502, baseAt: 2000, version: 1, delta: { spend: { from: 0, append: [123] } }, sessions: {},
    }));
    expect(badAppend.status).toBe(400);

    // 3) Missing `after` anchor even when `before` is valid -> 400 missing order anchor.
    const badAnchor = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 2503, baseAt: 2000, version: 1,
      delta: { order: { library: [{ ids: ['l1'], before: 'l2', after: 'missing_id' }] } },
      sessions: {},
    }));
    expect(badAnchor.status).toBe(400);
    expect(badAnchor.text).toContain('missing order anchor');

    // 4) Duplicate ids in delta.order.library must not duplicate items; SMALL_SKIP in delta.small must not overwrite collections; __proto__ key stays safe.
    const safeDelta = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 2600, baseAt: 2000, version: 1,
      delta: {
        small: json({ ui: { zoom: 4 }, generations: { hijacked: true } }),
        up: { generations: { ['__proto__']: '{"id":"proto_item"}' } },
        order: { library: [{ ids: ['l1', 'l1'], before: 'l3' }] },
      },
      sessions: {},
    }));
    expect(safeDelta.status).toBe(204);
    const afterSafe = JSON.parse((await call('GET', '/x/store/state')).text);
    expect(afterSafe.state.library.map((x: { id: string }) => x.id)).toEqual(['l2', 'l1', 'l3', 'l4']);
    expect(afterSafe.state.generations.g1).toEqual({ id: 'g1', prompt: 'a' });
    expect(afterSafe.state.generations.hijacked).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(afterSafe.state.generations, '__proto__')).toBe(true);

    // 5) Wiping library via delta must trigger 409 possible-loss (rejected), not silent overwrite.
    const staleBaseRes = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 3000, baseAt: 2600, version: 1,
      delta: { del: { library: ['l1', 'l2', 'l3', 'l4'] } },
      sessions: {},
    }));
    expect(staleBaseRes.status).toBe(409);
    const body409 = JSON.parse(staleBaseRes.text);
    expect(body409.reason).toBe('possible-loss');
    expect(body409.records?.some((r: { coll: string }) => r.coll === 'library')).toBe(true);

    // 6) Array delta.up.generations must be rejected with 400.
    const arrayUp = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 3001, baseAt: 2600, version: 1,
      delta: { up: { generations: ['{"id":"x"}'] } },
      sessions: {},
    }));
    expect(arrayUp.status).toBe(400);
  });

  it('recovers idempotently via commitId/retryOf after network drop and allows synthetic libraryIds in delta.order.library', async () => {
    vi.resetModules();
    const { call } = await mountStore();
    let dropNextAfterWrite = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const r = await call(init?.method ?? 'GET', String(url), typeof init?.body === 'string' ? init.body : '');
      if (url === '/x/store/v2/commit' && dropNextAfterWrite) {
        dropNextAfterWrite = false;
        throw new TypeError('connection dropped after server write');
      }
      return new Response(r.status === 204 ? null : r.text, { status: r.status });
    }));
    const { disk } = await import('../src/lib/disk');
    disk.reset();

    const s1 = { id: 'ses_a', feed: [{ id: 'm1', text: 'hi' }] };
    const g1 = {
      ui: { zoom: 1 },
      generations: {},
      assets: {},
      library: [{ name: 'NoId0' }, { id: 'dup', name: 'Dup1' }, { id: 'dup', name: 'Dup2' }],
      spendLog: [{ id: 'sp1', usd: 0.01 }],
    };
    expect(await disk.setState(json({ savedAt: 1000, state: { ...g1, sessions: { ses_a: s1 } }, version: 1 }))).toBe('ok');
    expect(await disk.setCommit({
      savedAt: 2000, version: 1, globals: json(g1), globalsObj: g1,
      order: ['ses_a'], changed: [], all: [['ses_a', json(s1)]],
    })).toBe('ok');

    // Simulate network drop after store-v2 already wrote HEAD.json with commitId.
    dropNextAfterWrite = true;
    const g2 = { ...g1, ui: { zoom: 2 }, spendLog: [{ id: 'sp1', usd: 0.01 }, { id: 'sp2', usd: 0.02 }] };
    expect(await disk.setCommit({
      savedAt: 3000, version: 1, globals: json(g2), globalsObj: g2,
      order: ['ses_a'], changed: [], all: [['ses_a', json(s1)]],
    })).toBe('fail');
    expect(disk.isStale()).toBe(false);

    // Follow-up commit carries retryOf=[commitId1], reorders synthetic libraryIds (#0, dup, dup#2), and appends sp3 without duplicating sp2.
    const g3 = {
      ...g2,
      ui: { zoom: 3 },
      library: [{ id: 'dup', name: 'Dup2' }, { name: 'NoId0' }, { id: 'dup', name: 'Dup1' }],
      spendLog: [{ id: 'sp1', usd: 0.01 }, { id: 'sp2', usd: 0.02 }, { id: 'sp3', usd: 0.03 }],
    };
    expect(await disk.setCommit({
      savedAt: 4000, version: 1, globals: json(g3), globalsObj: g3,
      order: ['ses_a'], changed: [], all: [['ses_a', json(s1)]],
    })).toBe('ok');
    expect(disk.isStale()).toBe(false);

    const stored = JSON.parse((await call('GET', '/x/store/state')).text);
    expect(stored.savedAt).toBe(4000);
    expect(stored.state.ui).toEqual({ zoom: 3 });
    expect(stored.state.library.map((x: { name: string }) => x.name)).toEqual(['Dup2', 'NoId0', 'Dup1']);
    expect(stored.state.spendLog.map((x: { id: string }) => x.id)).toEqual(['sp1', 'sp2', 'sp3']);
  });

  it('guards Sol audit edge cases: rotated spendLog retry (P1), unconfirmed order (P2), legacy migration looksLost (P4), and inherited session ids (P5)', async () => {
    vi.resetModules();
    const { call } = await mountStore();
    let dropNextAfterWrite = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const r = await call(init?.method ?? 'GET', String(url), typeof init?.body === 'string' ? init.body : '');
      if (url === '/x/store/v2/commit' && dropNextAfterWrite) {
        dropNextAfterWrite = false;
        throw new TypeError('connection dropped after server write');
      }
      return new Response(r.status === 204 ? null : r.text, { status: r.status });
    }));
    const { disk } = await import('../src/lib/disk');
    disk.reset();

    // P5: inherited Object.prototype key 'constructor' with empty sessions must return 400.
    const protoOrder = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 500, baseAt: 0, version: 1, globals: '{}', order: ['constructor'], sessions: {},
    }));
    expect(protoOrder.status).toBe(400);

    // P4: first migration from state.json must run looksLost against legacy session text.
    const bigFeed = Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, role: 'user', text: 'x'.repeat(1024) }));
    const sBig = { id: 'ses_a', feed: bigFeed };
    const g1 = {
      ui: { zoom: 1 },
      generations: {},
      assets: {},
      library: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      spendLog: [{ id: 'A', usd: 1 }, { id: 'B', usd: 2 }, { id: 'C', usd: 3 }],
    };
    expect(await disk.setState(json({ savedAt: 1000, state: { ...g1, sessions: { ses_a: sBig } }, version: 1 }))).toBe('ok');
    const shrinkOnMigrate = await call('PUT', '/x/store/v2/commit', json({
      savedAt: 1500, baseAt: 1000, version: 1, globals: json(g1), order: ['ses_a'],
      sessions: { ses_a: json({ id: 'ses_a', feed: [] }) },
    }));
    expect(shrinkOnMigrate.status).toBe(409);
    expect(JSON.parse(shrinkOnMigrate.text).reason).toBe('possible-loss');

    // Migrate cleanly to store-v2.
    expect(await disk.setCommit({
      savedAt: 2000, version: 1, globals: json(g1), globalsObj: g1,
      order: ['ses_a'], changed: [], all: [['ses_a', json(sBig)]],
    })).toBe('ok');

    // P1 + P2: drop ack after writing [B,C,D] and library [a,b,c], then send [C,D,E] and library [a,b,d,c].
    dropNextAfterWrite = true;
    const g2 = {
      ...g1,
      library: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }],
      spendLog: [{ id: 'B', usd: 2 }, { id: 'C', usd: 3 }, { id: 'D', usd: 4 }],
    };
    expect(await disk.setCommit({
      savedAt: 3000, version: 1, globals: json(g2), globalsObj: g2,
      order: ['ses_a'], changed: [], all: [['ses_a', json(sBig)]],
    })).toBe('fail');

    const g3 = {
      ...g1,
      library: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'd', name: 'D' }, { id: 'c', name: 'C' }],
      spendLog: [{ id: 'C', usd: 3 }, { id: 'D', usd: 4 }, { id: 'E', usd: 5 }],
    };
    expect(await disk.setCommit({
      savedAt: 4000, version: 1, globals: json(g3), globalsObj: g3,
      order: ['ses_a'], changed: [], all: [['ses_a', json(sBig)]],
    })).toBe('ok');

    const stored = JSON.parse((await call('GET', '/x/store/state')).text);
    expect(stored.state.spendLog.map((x: { id: string }) => x.id)).toEqual(['C', 'D', 'E']);
    expect(stored.state.library.map((x: { id: string }) => x.id)).toEqual(['a', 'b', 'd', 'c']);
  });
});
