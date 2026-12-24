import 'fake-indexeddb/auto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localStore } from '../server/local-store.js';
import { handleImport } from '../server/store-import.js';
import { importDataZip } from '../src/lib/importZip';
import { stateDb } from '../src/lib/idb';

const temps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

function makeRoot(prefix = 'ogs-import-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function sha256(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.byteLength; }
  return out;
}

function mount(root: string, dataDir = 'data') {
  let middleware: any;
  (localStore(root, dataDir).configureServer as unknown as (s: unknown) => void)({
    middlewares: { use: (fn: any) => { middleware = fn; } },
  });
  const callBody = (
    method: string,
    url: string,
    body: string | Uint8Array = '',
    headers: Record<string, string> = { 'x-ogs': '1', host: '127.0.0.1:5183', origin: 'http://127.0.0.1:5183' },
  ): Promise<{ status: number; body: string; raw: Uint8Array }> =>
    new Promise((resolve, reject) => {
      const req = {
        method,
        url,
        headers,
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          if (typeof body === 'string') { if (body) yield enc.encode(body); }
          else if (body.byteLength) yield body;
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

/** Build a custom ZIP byte array with full control over entry names, compression, Unix mode, and Local/Central headers. */
function buildZip(
  specs: Array<{
    name: string;
    lfhName?: string;
    data: Uint8Array | string;
    compress?: boolean;
    unixMode?: number;
    flags?: number;
    spoofUncompSize?: number;
    spoofCrc?: number;
  }>,
): Uint8Array {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const s of specs) {
    const raw = typeof s.data === 'string' ? enc.encode(s.data) : s.data;
    const nameBuf = enc.encode(s.name);
    const lfhNameBuf = enc.encode(s.lfhName ?? s.name);
    const method = s.compress ? 8 : 0;
    const payload = s.compress ? deflateSync(raw) : raw;
    const crc = s.spoofCrc ?? crc32(raw);
    const uncomp = s.spoofUncompSize ?? raw.length;
    const flags = s.flags ?? 0;

    const lfh = new Uint8Array(30);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(6, flags, true);
    lfhView.setUint16(8, method, true);
    lfhView.setUint32(14, crc, true);
    lfhView.setUint32(18, payload.length, true);
    lfhView.setUint32(22, uncomp, true);
    lfhView.setUint16(26, lfhNameBuf.length, true);

    localParts.push(lfh, lfhNameBuf, payload);

    const cd = new Uint8Array(46);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 0x031e, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(8, flags, true);
    cdView.setUint16(10, method, true);
    cdView.setUint32(16, crc, true);
    cdView.setUint32(20, payload.length, true);
    cdView.setUint32(24, uncomp, true);
    cdView.setUint16(28, nameBuf.length, true);
    cdView.setUint32(38, ((s.unixMode ?? 0o100644) << 16) >>> 0, true);
    cdView.setUint32(42, offset, true);

    cdParts.push(cd, nameBuf);
    offset += lfh.length + lfhNameBuf.length + payload.length;
  }

  const cdBuf = concatBytes(cdParts);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, specs.length, true);
  eocdView.setUint16(10, specs.length, true);
  eocdView.setUint32(12, cdBuf.length, true);
  eocdView.setUint32(16, offset, true);
  return concatBytes([...localParts, cdBuf, eocd]);
}

describe('F5: POST /x/store/import (ZIP backup restore)', () => {
  it('bit-for-bit round-trip (SQLite + docs + binary media): export -> sha256 -> wipe & mutate -> import -> sha256 match', async () => {
    const root = makeRoot('ogs-f5-sqlite-');
    const data = join(root, 'data');
    mkdirSync(data, { recursive: true });
    const { callBody } = mount(root);

    const pngBytes = Uint8Array.from({ length: 256 }, (_, i) => (i === 0 ? 0x89 : i === 1 ? 0x50 : i === 2 ? 0x4e : i === 3 ? 0x47 : (i * 31) & 0xff));
    const rasterBytes = Uint8Array.from({ length: 192 }, (_, i) => (i * 17 + 7) & 0xff);
    const svgBytes = enc.encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#123456"/></svg>');
    expect((await callBody('PUT', '/x/store/blob/asset:ast_png', pngBytes, { 'x-ogs': '1', host: '127.0.0.1:5183', 'content-type': 'image/png' })).status).toBe(204);
    expect((await callBody('PUT', '/x/store/blob/asset:ast_svg', svgBytes, { 'x-ogs': '1', host: '127.0.0.1:5183', 'content-type': 'image/svg+xml' })).status).toBe(204);
    expect((await callBody('PUT', '/x/store/blob/raster:doc1_lyr1', rasterBytes, { 'x-ogs': '1', host: '127.0.0.1:5183', 'content-type': 'image/png' })).status).toBe(204);

    const session1 = JSON.stringify({
      id: 'ses_alpha',
      title: 'Alpha Project',
      feed: [{ id: 'msg_1', type: 'user', text: 'Draw a poster' }],
      docs: [{ id: 'doc_1', title: 'Poster', width: 800, height: 600, layers: [{ id: 'lyr_1', type: 'paint', rasterKey: 'raster:doc1_lyr1' }] }],
      graph: { nodes: [], edges: [] },
    });
    const globals1 = JSON.stringify({
      settings: { theme: 'dark', keys: { openrouter: '', fal: '' } },
      spentUsd: 0.42,
      spendLog: [{ at: 1000, usd: 0.42 }],
      generations: { gen_1: { id: 'gen_1', status: 'done' } },
      assets: { ast_png: { id: 'ast_png', kind: 'image', blobKey: 'asset:ast_png' }, ast_svg: { id: 'ast_svg', kind: 'image', blobKey: 'asset:ast_svg' } },
      library: [{ id: 'lib_1', assetId: 'ast_png' }],
    });
    expect((await callBody('PUT', '/x/store/v2/commit', JSON.stringify({
      savedAt: 1000,
      baseAt: 0,
      version: 1,
      globals: globals1,
      order: ['ses_alpha'],
      sessions: { ses_alpha: session1 },
    }))).status).toBe(204);

    const exported = await callBody('GET', '/x/store/export');
    expect(exported.status).toBe(200);
    const zipMap = unzipSync(exported.raw);
    const exportedHashes = {
      sqlite: await sha256(zipMap['ogs.sqlite']),
      png: await sha256(zipMap['asset/ast_png.png']),
      svg: await sha256(zipMap['asset/ast_svg.svg']),
      raster: await sha256(zipMap['raster/doc1_lyr1.png']),
    };
    const exportedStateObj = JSON.parse(dec.decode(zipMap['state.json']));
    expect(exportedHashes.png).toBe(await sha256(pngBytes));
    expect(exportedHashes.svg).toBe(await sha256(svgBytes));
    expect(exportedHashes.raster).toBe(await sha256(rasterBytes));

    writeFileSync(join(data, 'keys.json'), JSON.stringify({ openrouter: 'sk-local-machine-key' }));

    expect((await callBody('POST', '/x/store/wipe')).status).toBe(204);
    mkdirSync(data, { recursive: true });
    writeFileSync(join(data, 'keys.json'), JSON.stringify({ openrouter: 'sk-local-machine-key' }));
    expect((await callBody('PUT', '/x/store/blob/asset:foreign', new Uint8Array([1, 2, 3, 4]), { 'x-ogs': '1', host: '127.0.0.1:5183', 'content-type': 'image/png' })).status).toBe(204);
    expect((await callBody('PUT', '/x/store/v2/commit', JSON.stringify({
      savedAt: 5000,
      baseAt: 0,
      version: 1,
      globals: JSON.stringify({ settings: { theme: 'light', keys: {} }, spentUsd: 0, spendLog: [], generations: {}, assets: {}, library: [] }),
      order: ['ses_other'],
      sessions: { ses_other: JSON.stringify({ id: 'ses_other', title: 'Other', feed: [], docs: [] }) },
    }))).status).toBe(204);

    const imported = await callBody('POST', '/x/store/import', exported.raw, {
      'x-ogs': '1',
      host: '127.0.0.1:5183',
      origin: 'http://127.0.0.1:5183',
      'content-type': 'application/zip',
    });
    expect(imported.status).toBe(200);
    const meta = JSON.parse(imported.body);
    expect(meta.ok).toBe(true);
    expect(meta.format).toBe('sqlite');
    expect(meta.backup).toMatch(/^data\.bak-/);
    expect(existsSync(join(root, meta.backup))).toBe(true);

    expect(await sha256(readFileSync(join(data, 'ogs.sqlite')))).toBe(exportedHashes.sqlite);
    expect(await sha256(readFileSync(join(data, 'asset', 'ast_png.png')))).toBe(exportedHashes.png);
    expect(await sha256(readFileSync(join(data, 'asset', 'ast_svg.svg')))).toBe(exportedHashes.svg);
    expect(await sha256(readFileSync(join(data, 'raster', 'doc1_lyr1.png')))).toBe(exportedHashes.raster);
    expect(existsSync(join(data, 'asset', 'foreign.png'))).toBe(false);

    expect(JSON.parse(readFileSync(join(data, 'keys.json'), 'utf8'))).toEqual({ openrouter: 'sk-local-machine-key' });
    expect((await stat(join(data, 'keys.json'))).mode & 0o777).toBe(0o600);

    const stateAfter = await callBody('GET', '/x/store/state');
    expect(stateAfter.status).toBe(200);
    expect(JSON.parse(stateAfter.body)).toEqual(exportedStateObj);
    expect(await sha256((await callBody('GET', '/x/store/blob/asset:ast_png')).raw)).toBe(exportedHashes.png);
    expect(await sha256((await callBody('GET', '/x/store/blob/raster:doc1_lyr1')).raw)).toBe(exportedHashes.raster);
  });

  it('bit-for-bit round-trip (format-1 state.json without ogs.sqlite): preserves state.json + media SHA-256 and normalizes GET /state', async () => {
    const root = makeRoot('ogs-f5-json-');
    const data = join(root, 'data');
    mkdirSync(join(data, 'asset'), { recursive: true });
    const imgBytes = Uint8Array.from({ length: 128 }, (_, i) => (i * 53) & 0xff);
    writeFileSync(join(data, 'asset', 'pic_1.png'), imgBytes);
    writeFileSync(
      join(data, 'state.json'),
      JSON.stringify({
        savedAt: 2024,
        version: 1,
        state: {
          settings: { theme: 'dark', keys: { openrouter: '' } },
          sessions: { ses_1: { id: 'ses_1', title: 'Legacy', feed: [], docs: [] } },
        },
      }),
    );

    const { callBody } = mount(root);
    const exported = await callBody('GET', '/x/store/export');
    expect(exported.status).toBe(200);
    const zipMap = unzipSync(exported.raw);
    expect(zipMap['ogs.sqlite']).toBeUndefined();
    const stateSha = await sha256(zipMap['state.json']);
    const imgSha = await sha256(zipMap['asset/pic_1.png']);

    rmSync(data, { recursive: true, force: true });
    mkdirSync(join(data, 'asset'), { recursive: true });
    writeFileSync(join(data, 'asset', 'other.png'), new Uint8Array([9, 9, 9]));
    writeFileSync(join(data, 'state.json'), JSON.stringify({ savedAt: 9999, version: 1, state: { sessions: {} } }));

    const imported = await callBody('POST', '/x/store/import', exported.raw);
    expect(imported.status).toBe(200);
    expect(JSON.parse(imported.body).format).toBe('state.json');

    expect(await sha256(readFileSync(join(data, 'state.json')))).toBe(stateSha);
    expect(await sha256(readFileSync(join(data, 'asset', 'pic_1.png')))).toBe(imgSha);
    expect(existsSync(join(data, 'asset', 'other.png'))).toBe(false);

    const stateRes = await callBody('GET', '/x/store/state');
    expect(stateRes.status).toBe(200);
    expect(stateRes.body.startsWith('{"savedAt":2024,')).toBe(true);
    expect(JSON.parse(stateRes.body).state.sessions.ses_1.title).toBe('Legacy');
  });

  it('rejects zip-slip, symlinks, mismatched local headers, and non-whitelisted paths without altering data/', async () => {
    const root = makeRoot('ogs-f5-sec-');
    const data = join(root, 'data');
    mkdirSync(data, { recursive: true });
    const origState = enc.encode('{"savedAt":77,"version":1,"state":{"sessions":{}}}');
    writeFileSync(join(data, 'state.json'), origState);
    const origSha = await sha256(origState);
    const { callBody } = mount(root);

    const validState = JSON.stringify({ savedAt: 10, version: 1, state: { sessions: {} } });
    const attacks: Array<[string, Uint8Array]> = [
      ['traversal ../evil.txt', buildZip([{ name: 'state.json', data: validState }, { name: '../evil.txt', data: 'pwn' }])],
      ['nested traversal a/../../evil.txt', buildZip([{ name: 'state.json', data: validState }, { name: 'asset/../../evil.txt', data: 'pwn' }])],
      ['absolute path /etc/passwd', buildZip([{ name: 'state.json', data: validState }, { name: '/etc/passwd', data: 'pwn' }])],
      ['backslash traversal', buildZip([{ name: 'state.json', data: validState }, { name: 'asset\\..\\evil.txt', data: 'pwn' }])],
      ['symlink entry', buildZip([{ name: 'state.json', data: validState }, { name: 'asset/link.png', data: '/etc/passwd', unixMode: 0o120777 }])],
      ['LFH/CD name mismatch', buildZip([{ name: 'state.json', data: validState }, { name: 'asset/ok.png', lfhName: '../evil.png', data: 'pwn' }])],
      ['non-whitelisted root keys.json', buildZip([{ name: 'state.json', data: validState }, { name: 'keys.json', data: '{"openrouter":"x"}' }])],
      ['non-whitelisted backups dir', buildZip([{ name: 'state.json', data: validState }, { name: 'backups/x.json', data: '{}' }])],
      ['non-whitelisted store-v2 dir', buildZip([{ name: 'state.json', data: validState }, { name: 'store-v2/HEAD.json', data: '{}' }])],
      ['nested depth > 2', buildZip([{ name: 'state.json', data: validState }, { name: 'asset/sub/x.png', data: '123' }])],
      ['temp file .tmp', buildZip([{ name: 'state.json', data: validState }, { name: 'asset/x.tmp', data: '123' }])],
    ];

    for (const [label, payload] of attacks) {
      const r = await callBody('POST', '/x/store/import', payload);
      expect(r.status, label).toBe(400);
      expect(await sha256(readFileSync(join(data, 'state.json'))), label).toBe(origSha);
      expect(existsSync(join(root, 'evil.txt')), label).toBe(false);
    }
    expect(readdirSync(root)).toEqual(['data']);
  });

  it('rejects empty, corrupt, CRC-tampered, missing-state, corrupt-sqlite, and zip-bomb payloads cleanly', async () => {
    const root = makeRoot('ogs-f5-bad-');
    const data = join(root, 'data');
    mkdirSync(data, { recursive: true });
    const orig = enc.encode('{"savedAt":88,"version":1,"state":{"sessions":{}}}');
    writeFileSync(join(data, 'state.json'), orig);
    const { callBody } = mount(root);

    expect((await callBody('POST', '/x/store/import', new Uint8Array(0))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', 'not a zip file at all')).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([]))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([{ name: 'asset/a.png', data: '123' }]))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([{ name: 'state.json', data: '{bad json' }]))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([{ name: 'state.json', data: '{"savedAt":1}' }]))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([{ name: 'state.json', data: '{"savedAt":1,"state":{"sessions":{}}}', spoofCrc: 0xdeadbeef }]))).status).toBe(400);
    expect((await callBody('POST', '/x/store/import', buildZip([
      { name: 'state.json', data: '{"savedAt":1,"state":{"sessions":{}}}' },
      { name: 'ogs.sqlite', data: 'SQLite format 3\0corrupt-body' },
    ]))).status).toBe(400);

    const bombPayload = buildZip([
      { name: 'state.json', data: '{"savedAt":1,"state":{"sessions":{}}}', compress: true },
      { name: 'asset/bomb.png', data: new Uint8Array(16_384).fill(0x41), compress: true, spoofUncompSize: 10 },
    ]);
    let status = 0;
    await handleImport({
      req: { headers: {}, async *[Symbol.asyncIterator]() { yield bombPayload; } },
      dir: data,
      send: (s) => { status = s; },
      serialState: (fn) => fn(),
      opts: { maxEntryBytes: 1024, maxTotalBytes: 2048 },
    });
    expect(status).toBe(413);
    expect(await sha256(readFileSync(join(data, 'state.json')))).toBe(await sha256(orig));
  });

  it('creates backup and rolls back data/ intact if activation fails mid-import, and enforces CSRF/automated guards', async () => {
    const root = makeRoot('ogs-f5-rollback-');
    const data = join(root, 'data');
    mkdirSync(join(data, 'asset'), { recursive: true });
    const stateBytes = enc.encode('{"savedAt":555,"version":1,"state":{"sessions":{"s1":{"id":"s1"}}}}');
    const mediaBytes = new Uint8Array([10, 20, 30, 40, 50]);
    writeFileSync(join(data, 'state.json'), stateBytes);
    writeFileSync(join(data, 'asset', 'keep.png'), mediaBytes);

    const zip = buildZip([
      { name: 'state.json', data: '{"savedAt":999,"version":1,"state":{"sessions":{},"settings":{"keys":{"openrouter":"sk-or-v1-shouldstrip123456"}}}}' },
    ]);

    let sawBackupDuringActivate = false;
    await expect(
      handleImport({
        req: { headers: {}, async *[Symbol.asyncIterator]() { yield zip; } },
        dir: data,
        send: () => undefined,
        serialState: (fn) => fn(),
        opts: {
          beforeActivate: ({ backupDir }) => {
            sawBackupDuringActivate = Boolean(backupDir && existsSync(backupDir));
            throw new Error('simulated rename failure');
          },
        },
      }),
    ).rejects.toThrow('simulated rename failure');

    expect(sawBackupDuringActivate).toBe(true);
    expect(await sha256(readFileSync(join(data, 'state.json')))).toBe(await sha256(stateBytes));
    expect(await sha256(readFileSync(join(data, 'asset', 'keep.png')))).toBe(await sha256(mediaBytes));

    const { callBody } = mount(root);
    expect((await callBody('POST', '/x/store/import', zip, { host: '127.0.0.1:5183' })).status).toBe(403);
    expect((await callBody('POST', '/x/store/import', zip, { 'x-ogs': '1', 'x-ogs-automated': '1', host: '127.0.0.1:5183' })).status).toBe(403);

    const okRes = await callBody('POST', '/x/store/import', zip);
    expect(okRes.status).toBe(200);
    const savedAfter = readFileSync(join(data, 'state.json'), 'utf8');
    expect(savedAfter).not.toContain('sk-or-v1-shouldstrip123456');
    expect(JSON.parse(savedAfter).state.settings.keys.openrouter).toBe('');
  });

  it('client importDataZip wipes local browser stores and reloads only after server import succeeds', async () => {
    const reload = vi.fn();
    const delSpy = vi.spyOn(stateDb, 'del').mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/x/store/ping') return new Response('ok', { status: 200 });
      if (url === '/x/store/import') return new Response('Corrupt ZIP', { status: 400 });
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const bad = await importDataZip(new Blob(['bad']), reload);
    expect(bad).toEqual({ ok: false, error: 'Corrupt ZIP' });
    expect(reload).not.toHaveBeenCalled();
    expect(delSpy).not.toHaveBeenCalled();

    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/x/store/ping') return new Response('ok', { status: 200 });
      if (url === '/x/store/import') return new Response(JSON.stringify({ ok: true, backup: 'data.bak-1', files: ['state.json'], format: 'state.json' }), { status: 200 });
      return new Response('', { status: 404 });
    });

    const good = await importDataZip(new Blob(['zipbytes']), reload);
    expect(good).toEqual({ ok: true, backup: 'data.bak-1', files: ['state.json'], format: 'state.json' });
    expect(delSpy).toHaveBeenCalledWith('ogs-app');
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
