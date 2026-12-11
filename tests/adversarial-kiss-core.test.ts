import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.hoisted(() => {
  if (typeof globalThis.window === 'undefined') {
    Object.assign(globalThis, {
      window: { setTimeout, clearTimeout, addEventListener: () => undefined },
      document: {
        addEventListener: () => undefined,
        visibilityState: 'visible',
        createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect: () => undefined, drawImage: () => undefined }) }),
      },
    });
  }
});

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async (id: string) => id,
  wipeLocalDatabases: async () => undefined,
}));

// @ts-expect-error untyped js module
import { validateDelta } from '../server/commit-validate.js';
import { createStoreV2 } from '../server/store-v2.js';
import * as storeSqliteMod from '../server/store-sqlite.js';
// @ts-expect-error untyped js module
import { joinArgs } from '../server/media-join.js';
import { localStore } from '../server/local-store.js';
import { distributeBoxes, distributeDeltas } from '../src/engine/design/transform';
import * as rasterMod from '../src/engine/design/raster';
import { beginLiveStroke, endLiveStroke, erasingLive, markErasing, paintingLive, repaintLiveStroke } from '../src/engine/design/rasterLive';
import { deleteDoc, getDoc, mutateDoc, newBlankDoc, renameDoc, selectDoc } from '../src/engine/design/docActions';
const { createSqliteStore, validateSqliteCommit } = storeSqliteMod as unknown as {
  createSqliteStore: (dir: string) => { commit: (b: unknown) => { status: number }; close: () => void };
  validateSqliteCommit: (b: unknown, fresh?: boolean) => { status: number } | null;
};
import { useStore } from '../src/store/store';
import { ADAPTERS } from '../src/engine/providers/registry';
import { forgetBalances, onAgentCredit, onGenerationCredit } from '../src/engine/credit';
import { useAlerts } from '../src/engine/alerts';
import type { Layer, ModelSummary } from '../src/engine/types';

const tmpDirs: string[] = [];
function makeTmp(prefix = 'ogs-adv-'): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length) {
    const d = tmpDirs.pop()!;
    rmSync(d, { recursive: true, force: true });
  }
});

// ---
// 1. commit-validate.js, store-v2.js, store-sqlite.js
// ---
describe('1. commit-validate + store-v2 + store-sqlite parity', () => {
  const baseFullDelta = (overrides: Record<string, unknown> = {}) => ({
    savedAt: 100,
    baseAt: 0,
    version: 1,
    sessions: { ses_1: '{"id":"ses_1","messages":[]}' },
    delta: {
      full: true,
      small: '{}',
      up: { generations: {}, assets: {}, library: {} },
      del: { generations: [], assets: [], library: [], sessions: [] },
      order: { generations: [], assets: [], library: [], sessions: [] },
      ...overrides,
    },
  });

  it('rejects malformed delta.small, up, del, and orderMoves identically in validateDelta, v2, and sqlite', async () => {
    const cases: Array<{ name: string; patch: Record<string, unknown> }> = [
      { name: 'small is number', patch: { small: 123 } },
      { name: 'small is array string', patch: { small: '[]' } },
      { name: 'small is unclosed brace', patch: { small: '{broken' } },
      { name: 'small is invalid json inside braces', patch: { small: '{bad}' } },
      { name: 'spend.append has invalid json', patch: { spend: { from: 0, len: 1, append: ['{bad'] } } },
      { name: 'up.generations is array', patch: { up: { generations: [] } } },
      { name: 'up.assets is string', patch: { up: { assets: 'bad' } } },
      { name: 'up.library has non-json string', patch: { up: { library: { k1: 'plain' } } } },
      { name: 'del.generations is string', patch: { del: { generations: 'g1' } } },
      { name: 'del.assets has number', patch: { del: { assets: [42] } } },
      { name: 'del.sessions has unsafe path', patch: { del: { sessions: ['../evil'] } } },
      { name: 'del.sessions has space', patch: { del: { sessions: ['bad id'] } } },
      { name: 'order.generations is string', patch: { order: { generations: 'bad' } } },
      { name: 'order.assets has null move', patch: { order: { assets: [null] } } },
      { name: 'order.library has empty id', patch: { order: { library: [{ ids: [''] }] } } },
      { name: 'order.generations has empty after', patch: { order: { generations: [{ ids: ['g1'], after: '' }] } } },
      { name: 'order.sessions has unsafe id', patch: { order: { sessions: [{ ids: ['../x'] }] } } },
    ];

    for (const c of cases) {
      const body = baseFullDelta(c.patch);
      expect(validateDelta(body.delta)?.status, `validateDelta: ${c.name}`).toBe(400);

      const dV2 = makeTmp('v2-');
      const v2 = createStoreV2(dV2);
      expect((await v2.commit(body as never)).status, `v2: ${c.name}`).toBe(400);

      const dSq = makeTmp('sq-');
      const sq = createSqliteStore(dSq);
      try {
        expect(sq.commit(body).status, `sqlite: ${c.name}`).toBe(400);
        expect(validateSqliteCommit(body, true)?.status, `validateSqliteCommit: ${c.name}`).toBe(400);
      } finally {
        sq.close();
      }
    }
  });

  it('checks parity on broken JSON inside braces and invalid delta.spend', async () => {
    const brokenJsonBody = baseFullDelta({ up: { generations: { g1: '{broken json' } } });
    const v2 = createStoreV2(makeTmp('v2-brk-'));
    const sq = createSqliteStore(makeTmp('sq-brk-'));
    try {
      const rV2 = await v2.commit(brokenJsonBody as never);
      const rSq = sq.commit(brokenJsonBody);
      expect(rV2.status).toBe(400);
      // Document parity: if sqlite accepts '{broken json' without JSON.parse, rSq.status would be 204 instead of 400.
      expect(rSq.status).toBe(rV2.status);
    } finally {
      sq.close();
    }
  });

  it('checks parity on malformed delta.spend', async () => {
    const badSpendBody = baseFullDelta({ spend: 'not-an-object' });
    const v2 = createStoreV2(makeTmp('v2-sp-'));
    const sq = createSqliteStore(makeTmp('sq-sp-'));
    try {
      const rV2 = await v2.commit(badSpendBody as never);
      const rSq = sq.commit(badSpendBody);
      expect(rV2.status).toBe(400);
      expect(rSq.status).toBe(rV2.status);
    } finally {
      sq.close();
    }
  });

  it('allows empty del/order arrays and rejects __proto__ pollution', async () => {
    const payload = JSON.parse(
      `{"savedAt":100,"baseAt":0,"version":1,"sessions":{"ses_1":"{\\"id\\":\\"ses_1\\"}"},"delta":{"full":true,"small":"{}","up":{"generations":{"__proto__":"{\\"id\\":\\"p\\"}"},"assets":{},"library":{}},"del":{"generations":[],"assets":[],"library":[],"sessions":[]},"order":{"generations":[{"ids":[]}],"assets":[],"library":[],"sessions":[]}}}`,
    );
    const v2 = createStoreV2(makeTmp('v2-proto-'));
    const rV2 = await v2.commit(payload);
    expect(rV2.status).toBe(204);
    expect(({} as Record<string, unknown>).id).toBeUndefined();

    const sq = createSqliteStore(makeTmp('sq-proto-'));
    try {
      const rSq = sq.commit(payload);
      expect(rSq.status).toBe(204);
      expect(({} as Record<string, unknown>).id).toBeUndefined();
    } finally {
      sq.close();
    }
  });
});

// ---
// 2. media-join.js, store-admin.js, local-store.js
// ---
describe('2. media-join + store-admin + local-store', () => {
  function callMw(
    mw: (req: unknown, res: unknown, next: () => void) => void,
    method: string,
    url: string,
    body = '',
    headers: Record<string, string> = { 'x-ogs': '1', host: 'localhost:5173', origin: 'http://localhost:5173' },
  ): Promise<{ status: number; bodyText: string; headers: Record<string, string> }> {
    return new Promise((resolve) => {
      const chunks: string[] = [];
      const dec = new TextDecoder();
      const req = {
        method,
        url,
        headers,
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (body) yield new TextEncoder().encode(body);
        },
      };
      const res = {
        statusCode: 0,
        headers: {} as Record<string, string>,
        setHeader: (k: string, v: string) => { res.headers[k.toLowerCase()] = v; },
        end: (chunk?: Uint8Array | string) => {
          if (chunk) chunks.push(typeof chunk === 'string' ? chunk : dec.decode(chunk));
          resolve({ status: res.statusCode, bodyText: chunks.join(''), headers: res.headers });
        },
      };
      mw(req, res, () => resolve({ status: 404, bodyText: '', headers: {} }));
    });
  }

  function setupServer(withState = true) {
    const root = makeTmp('ls-');
    mkdirSync(join(root, 'data'), { recursive: true });
    if (withState) {
      writeFileSync(
        join(root, 'data', 'state.json'),
        JSON.stringify({ savedAt: 100, version: 1, state: { settings: { keys: { openai: 'sk-secret-123' } }, sessions: {} } }),
      );
    }
    let mw: (req: unknown, res: unknown, next: () => void) => void = () => undefined;
    (localStore(root).configureServer as unknown as (s: unknown) => void)({
      middlewares: { use: (fn: typeof mw) => (mw = fn) },
    });
    return { root, mw };
  }

  it('joinArgs rounds odd dimensions to even, clamps 0 duration, and switches sidechain/loudnorm', () => {
    const argsNoSpeech = joinArgs(
      [
        { path: '/a.mp4', audio: false, duration: 0 },
        { path: '/b.mp4', audio: false, duration: 2.5 },
      ],
      { width: 101, height: 203 },
      '/out.mp4',
      '/music.mp3',
      { loudnorm: true },
    );
    const fc1 = argsNoSpeech[argsNoSpeech.indexOf('-filter_complex') + 1];
    expect(fc1).toContain('scale=102:204');
    expect(fc1).toContain('atrim=0:0.100');
    expect(fc1).toContain('volume=0.8');
    expect(fc1).not.toContain('sidechaincompress');
    expect(fc1).toContain('loudnorm=I=-14:TP=-1.5:LRA=11');

    const argsSpeech = joinArgs(
      [
        { path: '/a.mp4', audio: true, duration: 3 },
        { path: '/b.mp4', audio: false, duration: 2 },
      ],
      { width: 1920, height: 1080 },
      '/out.mp4',
      '/music.mp3',
    );
    const fc2 = argsSpeech[argsSpeech.indexOf('-filter_complex') + 1];
    expect(fc2).toContain('volume=0.35');
    expect(fc2).toContain('sidechaincompress=');
    expect(fc2).not.toContain('loudnorm');
  });

  it('handleJoin rejects <2 clips, >20 clips, and traversal keys', async () => {
    const { mw } = setupServer();
    expect((await callMw(mw, 'POST', '/x/store/join', JSON.stringify({ keys: [] }))).status).toBe(400);
    expect((await callMw(mw, 'POST', '/x/store/join', JSON.stringify({ keys: ['a/1'] }))).status).toBe(400);
    const tooMany = Array.from({ length: 21 }, (_, i) => `a/${i}`);
    expect((await callMw(mw, 'POST', '/x/store/join', JSON.stringify({ keys: tooMany }))).status).toBe(400);
    expect((await callMw(mw, 'POST', '/x/store/join', JSON.stringify({ keys: ['../etc/passwd', 'a/2'] }))).status).toBe(404);
  });

  it('/info excludes tmp and /wipe is idempotent without crashing on missing data dir', async () => {
    const { root, mw } = setupServer();
    mkdirSync(join(root, 'data', 'tmp'), { recursive: true });
    writeFileSync(join(root, 'data', 'tmp', 'junk.bin'), '12345');
    mkdirSync(join(root, 'data', 'assets'), { recursive: true });
    writeFileSync(join(root, 'data', 'assets', 'a.png'), 'abc');

    const info = await callMw(mw, 'GET', '/x/store/info');
    expect(info.status).toBe(200);
    const parsed = JSON.parse(info.bodyText);
    expect(parsed.parts.tmp).toBeUndefined();
    expect(parsed.parts.assets).toEqual({ files: 1, bytes: 3 });

    const wipe1 = await callMw(mw, 'POST', '/x/store/wipe');
    expect(wipe1.status).toBe(204);
    expect(readdirSync(root).some((f) => f.startsWith('data.bak-'))).toBe(true);

    // Second wipe when data/ no longer exists must still return 204 cleanly
    const wipe2 = await callMw(mw, 'POST', '/x/store/wipe');
    expect(wipe2.status).toBe(204);
  });

  it('/export returns 200 zip (or 501 if zip missing) and strips keys from state.json', async () => {
    const { mw } = setupServer();
    const exp = await callMw(mw, 'GET', '/x/store/export');
    expect([200, 501]).toContain(exp.status);
    if (exp.status === 200) {
      expect(exp.headers['content-type']).toBe('application/zip');
      expect(exp.bodyText).not.toContain('sk-secret-123');
    }
  });
});

// ---
// 3. persistDriver.ts & store.ts
// ---
describe('3. persistDriver races, lock checks, and beginWipe', () => {
  it('ignores writes without writer lock, serializes debounce vs saveNow, handles failure, and cancels on beginWipe', async () => {
    vi.resetModules();
    let lockHeld = false;
    let shouldFail = false;
    const dbWrites: string[] = [];
    let flushRasterCalls = 0;

    vi.doMock('../src/lib/writerLock', () => ({
      holdsWriterLock: () => lockHeld,
      onWriterLockGranted: () => () => undefined,
    }));
    vi.doMock('../src/lib/idb', () => ({
      stateDb: {
        get: async () => undefined,
        set: async (_k: string, v: string) => {
          dbWrites.push(v);
          if (shouldFail) throw new Error('disk full');
        },
        del: async () => undefined,
      },
      cacheDb: { get: async () => undefined, set: async () => undefined },
      getAssetBlob: async () => undefined,
      putAssetBlob: async (id: string) => id,
      wipeLocalDatabases: async () => undefined,
    }));
    vi.doMock('../src/engine/storeBindings', async (orig) => {
      const actual = (await orig()) as Record<string, unknown>;
      return {
        ...actual,
        storeHooks: {
          ...(actual.storeHooks as Record<string, unknown>),
          loadRaster: async () => ({
            flushRaster: async () => {
              flushRasterCalls++;
            },
          }),
        },
      };
    });

    const drv = await import('../src/store/persistDriver');
    const val = { state: { sessions: {}, activeSessionId: 's1' } as never, version: 1 };

    // 1. No writer lock -> setItem is ignored
    drv.idbStorage.setItem('ogs-app', val);
    expect(drv.hasPendingWrite()).toBe(false);

    // 2. Lock held -> pendingWrite set; if lock lost before saveNow, saveNow drops it without writing
    lockHeld = true;
    drv.idbStorage.setItem('ogs-app', val);
    expect(drv.hasPendingWrite()).toBe(true);
    lockHeld = false;
    await drv.saveNow();
    expect(drv.hasPendingWrite()).toBe(false);
    expect(dbWrites.length).toBe(0);

    // 3. Lock held + saveNow flushes immediately and clears pendingWrite
    lockHeld = true;
    drv.idbStorage.setItem('ogs-app', val);
    await drv.saveNow();
    expect(dbWrites.length).toBe(1);
    expect(flushRasterCalls).toBe(2);
    expect(drv.hasPendingWrite()).toBe(false);

    // 4. Failure sets localFailed and saveNow throws; subsequent success clears it
    shouldFail = true;
    drv.idbStorage.setItem('ogs-app', val);
    await expect(drv.saveNow()).rejects.toThrow('Could not save to browser storage');
    shouldFail = false;
    await drv.saveNow();
    expect(dbWrites.length).toBe(3);

    // 5. beginWipe cancels pending writes and blocks further writes
    drv.idbStorage.setItem('ogs-app', val);
    expect(drv.hasPendingWrite()).toBe(true);
    drv.beginWipe();
    expect(drv.hasPendingWrite()).toBe(false);
    drv.idbStorage.setItem('ogs-app', val);
    expect(drv.hasPendingWrite()).toBe(false);
    await drv.saveNow();
    expect(dbWrites.length).toBe(3);
  });
});

// ---
// 4. transform.ts (distributeBoxes / distributeDeltas)
// ---
describe('4. transform.ts distributeBoxes & distributeDeltas', () => {
  it('returns empty map for 0, 1, or 2 items', () => {
    expect(distributeBoxes([], 'h').size).toBe(0);
    expect(distributeBoxes([{ id: 'a', box: { x: 0, y: 0, w: 10, h: 10 } }], 'h').size).toBe(0);
    expect(
      distributeBoxes(
        [
          { id: 'a', box: { x: 0, y: 0, w: 10, h: 10 } },
          { id: 'b', box: { x: 50, y: 0, w: 10, h: 10 } },
        ],
        'v',
      ).size,
    ).toBe(0);
  });

  it('handles unsorted order, negative coords, and zero-width boxes without NaN', () => {
    const res = distributeBoxes(
      [
        { id: 'c', box: { x: 100, y: 0, w: 0, h: 10 } },
        { id: 'a', box: { x: -100, y: 0, w: 20, h: 10 } },
        { id: 'b', box: { x: -10, y: 0, w: 0, h: 10 } },
      ],
      'h',
    );
    // span = 100 - (-100) = 200; used = 20; gap = 90; a stays -100, b -> -100+20+90 = 10 (dx=20), c stays 100
    expect(res.get('a')).toBeUndefined();
    expect(res.get('b')).toEqual({ dx: 20, dy: 0 });
    expect(res.get('c')).toBeUndefined();
  });

  it('handles overlapping boxes and a first box wider than all neighbors', () => {
    // A: [0..100], B: [10..30], C: [20..40] -> span = 100, used = 140, gap = -20
    // A stays at 0..100, B -> 80..100 (dx=70), C -> 80..100 (dx=60)
    const res = distributeBoxes(
      [
        { id: 'c', box: { x: 20, y: 0, w: 20, h: 10 } },
        { id: 'a', box: { x: 0, y: 0, w: 100, h: 10 } },
        { id: 'b', box: { x: 10, y: 0, w: 20, h: 10 } },
      ],
      'h',
    );
    expect(res.get('a')).toBeUndefined();
    expect(res.get('b')).toEqual({ dx: 70, dy: 0 });
    expect(res.get('c')).toEqual({ dx: 60, dy: 0 });
  });

  it('distributeDeltas distributes vertical layers and ignores layers without box', () => {
    const mkVec = (id: string, y: number, h: number): Layer =>
      ({
        id,
        name: id,
        type: 'vector',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        shapes: [{ id: `${id}-s`, type: 'rect', x: 0, y, w: 20, h, fill: '#000' }],
      }) as unknown as Layer;
    const emptyVec = { id: 'empty', name: 'empty', type: 'vector', visible: true, locked: false, opacity: 1, shapes: [] } as unknown as Layer;
    const deltas = distributeDeltas([mkVec('l3', 100, 20), emptyVec, mkVec('l1', 0, 20), mkVec('l2', 10, 20)], 'v');
    expect(deltas.get('empty')).toBeUndefined();
    expect(deltas.get('l2')).toEqual({ dx: 0, dy: 40 });
  });
});

// ---
// 5. rasterLive.ts + raster.ts + docActions.ts + credit.ts
// ---
describe('5. rasterLive + raster re-exports + docActions + credit', () => {
  it('raster.ts re-exports live and draw stroke helpers', () => {
    expect(typeof rasterMod.drawRasterStroke).toBe('function');
    expect(typeof rasterMod.strokeSegment).toBe('function');
    expect(typeof rasterMod.beginLiveStroke).toBe('function');
    expect(typeof rasterMod.endLiveStroke).toBe('function');
    expect(typeof rasterMod.paintingLive).toBe('function');
  });

  it('rasterLive handles erasingLive toggle and null/empty guards', () => {
    expect(erasingLive('l-x')).toBe(false);
    expect(markErasing('l-x', true)).toBe(false);
    expect(erasingLive('l-x')).toBe(true);
    expect(markErasing('l-x', false)).toBe(true);
    expect(erasingLive('l-x')).toBe(false);

    const fakeBuf = { width: 10, height: 10 } as HTMLCanvasElement;
    const env = {
      ownerOf: () => undefined,
      replaceBuffer: () => undefined,
      touchBuffer: () => undefined,
      markDirty: () => undefined,
      markHistoryDirty: () => undefined,
      extendStrokeSpan: () => undefined,
    };
    expect(paintingLive()).toBe(false);
    const live = beginLiveStroke(fakeBuf, '#000', 1, false, null, undefined);
    expect(paintingLive()).toBe(true);
    expect(live.tip).toBeUndefined();
    expect(repaintLiveStroke(env, fakeBuf, live, [], [])).toBe(fakeBuf);
    endLiveStroke();
    expect(paintingLive()).toBe(false);
  });

  it('docActions handles missing docs, blank renames, and deleteDoc activeDocId fallback', () => {
    const sid = useStore.getState().activeSessionId;
    const d1 = newBlankDoc(sid, { label: 'A', width: 100, height: 100 });
    const d2 = newBlankDoc(sid, { label: 'B', width: 200, height: 200 });
    selectDoc(sid, d2.id);

    renameDoc(sid, d2.id, '   ');
    expect(getDoc(sid, d2.id)?.name).toBe(d2.name);
    renameDoc(sid, d2.id, 'Renamed B');
    expect(getDoc(sid, d2.id)?.name).toBe('Renamed B');

    expect(() => mutateDoc(sid, 'missing-doc', (d) => d)).not.toThrow();
    deleteDoc(sid, d2.id);
    expect(getDoc(sid, d2.id)).toBeUndefined();
    expect(useStore.getState().sessions[sid].activeDocId).toBe(d1.id);
    deleteDoc(sid, d1.id);
  });

  it('credit.ts askAutoSwitchAlert & offerCreditChoicesAlert wire actions and dismiss cleanly', async () => {
    const net = vi.fn(async () => { throw new Error('no net'); });
    vi.stubGlobal('fetch', net);
    const m = (provider: 'nanogpt' | 'atlas', id: string, usd: number): ModelSummary =>
      ({ ref: `${provider}::${id}`, provider, id, name: id, kind: 'video', acceptsText: true, acceptsImage: true, tags: [], price: { skus: [{ unit: 'second', usd }] } }) as unknown as ModelSummary;
    const nano = m('nanogpt', 'bytedance-seedance-2-0-fast', 0.1);
    const atlas = m('atlas', 'bytedance/seedance-2.0-fast/image-to-video', 0.1);
    const st = useStore.getState();
    useStore.setState({
      settings: { ...st.settings, autoSwitchProvider: 'ask', keys: { ...st.settings.keys, nanogpt: 'k', atlas: 'k' } },
      catalog: { ...st.catalog, models: { [nano.ref]: nano, [atlas.ref]: atlas } },
      generations: {
        g1: { id: 'g1', sessionId: st.activeSessionId, kind: 'video', modelRef: nano.ref, modelName: nano.name, status: 'error', inputs: { refs: [] }, settings: { count: 1 }, assetIds: [] } as never,
      },
    });
    vi.spyOn(ADAPTERS.atlas, 'balance').mockResolvedValue(10);
    useAlerts.setState({ alerts: [] });
    forgetBalances();

    const rerun = vi.fn(async () => undefined);
    const ok = await onGenerationCredit('g1', rerun);
    expect(ok).toBe(false);
    const alerts = useAlerts.getState().alerts;
    expect(alerts.length).toBe(1);
    expect(alerts[0].actions?.length).toBe(2);
    // Trigger "Don't ask again"
    alerts[0].actions![1].run();
    expect(useAlerts.getState().alerts.length).toBe(0);
    expect(useStore.getState().settings.autoSwitchProvider).toBe('always');

    // Agent credit ask flow
    useStore.setState((s) => ({ settings: { ...s.settings, autoSwitchProvider: 'ask' } }));
    const agentOk = await onAgentCredit(st.activeSessionId);
    expect(typeof agentOk).toBe('boolean');
  });
});
