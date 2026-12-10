import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localStore } from '../server/local-store.js';

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

function mount(root: string) {
  let middleware: any;
  (localStore(root).configureServer as unknown as (s: unknown) => void)({
    middlewares: { use: (fn: any) => { middleware = fn; } },
  });
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const callBody = (method: string, url: string, body = ''): Promise<{ status: number; body: string; raw: Uint8Array }> =>
    new Promise((resolve, reject) => {
      const req = {
        method,
        url,
        headers: { 'x-ogs': '1', host: '127.0.0.1:5183' },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (body) yield enc.encode(body);
        },
      };
      const chunks: Uint8Array[] = [];
      const res: any = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        setHeader: (k: string, v: string) => { res.headers[k.toLowerCase()] = v; },
        end: (chunk?: any) => {
          if (chunk) chunks.push(chunk instanceof Uint8Array ? chunk : enc.encode(String(chunk)));
          const raw = concatBytes(chunks);
          resolve({ status: res.statusCode, body: dec.decode(raw), raw });
        },
      };
      try { middleware(req, res, () => resolve({ status: 404, body: '', raw: new Uint8Array(0) })); } catch (err) { reject(err); }
    });
  return { callBody };
}

function listZip(zipPath: string): string[] {
  return execFileSync('unzip', ['-Z1', zipPath]).toString().trim().split('\n').filter(Boolean);
}

function readZipEntry(zipPath: string, entry: string): string {
  return execFileSync('unzip', ['-p', zipPath, entry]).toString();
}

describe('GET /x/store/export on format 2 (store-v2/)', () => {
  it('exports the assembled store-v2 state instead of frozen state.json, strips API keys, and excludes internal folders', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ogs-exp-v2-'));
    try {
    const data = join(root, 'data');
    mkdirSync(join(data, 'images'), { recursive: true });
    mkdirSync(join(data, 'backups'), { recursive: true });

    const oldState = JSON.stringify({
      savedAt: 100,
      version: 1,
      state: {
        settings: { theme: 'dark', keys: { openai: 'sk-old-secret-111' } },
        sessions: [{ id: 'ses_old', title: 'FROZEN_OLD_STATE', feed: [], docs: [] }],
      },
    });
    writeFileSync(join(data, 'state.json'), oldState);
    writeFileSync(join(data, 'images', 'pic.png'), new Uint8Array([137, 80, 78, 71]));
    writeFileSync(join(data, 'images', 'scratch.tmp'), 'ignore-me');
    writeFileSync(join(data, 'backups', 'old.json'), 'backup-only');

    const { callBody } = mount(root);
    const v2Globals = JSON.stringify({
      settings: { theme: 'dark', keys: { openai: 'sk-live-secret-999', nanogpt: 'ng-secret-888' } },
      spentUsd: 1.5,
      spendLog: [],
      generations: {},
      assets: {},
      library: [],
      composer: { text: '' },
      ui: { zoom: 1.25 },
    });
    const sesNew = JSON.stringify({ id: 'ses_v2', title: 'LIVE_V2_STATE', feed: [{ id: 'm1', text: 'hello v2' }], docs: [] });
    const commitRes = await callBody('PUT', '/x/store/v2/commit', JSON.stringify({
      savedAt: 2000,
      baseAt: 100,
      version: 1,
      globals: v2Globals,
      order: ['ses_v2'],
      sessions: { ses_v2: sesNew },
    }));
    expect(commitRes.status).toBe(204);

    // Inject a legacy secret directly into store-v2/globals.json to ensure export sanitizes even pre-existing keys.
    writeFileSync(join(data, 'store-v2', 'globals.json'), v2Globals);

    const got = await callBody('GET', '/x/store/export');
    expect(got.status).toBe(200);
    const zipPath = join(root, 'out.zip');
    writeFileSync(zipPath, got.raw);

    const entries = listZip(zipPath);
    expect(entries).toContain('state.json');
    expect(entries).toContain('images/pic.png');
    expect(entries.some((e) => e.startsWith('store-v2/'))).toBe(false);
    expect(entries.some((e) => e.startsWith('backups/'))).toBe(false);
    expect(entries.some((e) => e.endsWith('.tmp'))).toBe(false);

    const exportedRaw = readZipEntry(zipPath, 'state.json');
    expect(exportedRaw).not.toContain('sk-live-secret-999');
    expect(exportedRaw).not.toContain('ng-secret-888');
    expect(exportedRaw).not.toContain('sk-old-secret-111');
    expect(exportedRaw).not.toContain('FROZEN_OLD_STATE');

    const exported = JSON.parse(exportedRaw);
    expect(exported.savedAt).toBe(2000);
    expect(Object.keys(exported.state.sessions)).toEqual(['ses_v2']);
    expect(exported.state.sessions.ses_v2.title).toBe('LIVE_V2_STATE');
    expect(exported.state.settings.keys.openai).toBe('');
    expect(exported.state.settings.keys.nanogpt).toBe('');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('handles 3 concurrent exports and a concurrent v2 commit without ENOENT or ZIP collision', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ogs-exp-v2-conc-'));
    try {
    const data = join(root, 'data');
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, 'state.json'), JSON.stringify({ savedAt: 10, version: 1, state: { sessions: [] } }));

    const { callBody } = mount(root);
    const makeGlobals = (n: number) => JSON.stringify({
      settings: { theme: 'dark' }, spentUsd: 0, spendLog: [], generations: {}, assets: {}, library: [], composer: { text: '' }, ui: { zoom: n },
    });
    const s1 = JSON.stringify({ id: 'ses_1', feed: [], docs: [] });
    const s2 = JSON.stringify({ id: 'ses_2', feed: [], docs: [] });
    const s3 = JSON.stringify({ id: 'ses_3', feed: [], docs: [] });

    expect((await callBody('PUT', '/x/store/v2/commit', JSON.stringify({
      savedAt: 1000, baseAt: 10, version: 1, globals: makeGlobals(1), order: ['ses_1', 'ses_2'], sessions: { ses_1: s1, ses_2: s2 },
    }))).status).toBe(204);

    const [e1, commit2, e2, e3] = await Promise.all([
      callBody('GET', '/x/store/export'),
      callBody('PUT', '/x/store/v2/commit', JSON.stringify({
        savedAt: 2000, baseAt: 1000, version: 1, globals: makeGlobals(2), order: ['ses_1', 'ses_3'], sessions: { ses_3: s3 },
      })),
      callBody('GET', '/x/store/export'),
      callBody('GET', '/x/store/export'),
    ]);

    expect(commit2.status).toBe(204);
    for (const [i, res] of [e1, e2, e3].entries()) {
      expect(res.status).toBe(200);
      const zipPath = join(root, `c${i}.zip`);
      writeFileSync(zipPath, res.raw);
      const parsed = JSON.parse(readZipEntry(zipPath, 'state.json'));
      if (parsed.savedAt === 1000) {
        expect(parsed.state.ui.zoom).toBe(1);
        expect(Object.keys(parsed.state.sessions)).toEqual(['ses_1', 'ses_2']);
      } else {
        expect(parsed.savedAt).toBe(2000);
        expect(parsed.state.ui.zoom).toBe(2);
        expect(Object.keys(parsed.state.sessions)).toEqual(['ses_1', 'ses_3']);
      }
    }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
