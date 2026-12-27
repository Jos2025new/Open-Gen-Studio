// @ts-nocheck -- drives server middleware with fake streams
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { createKeyStore, importEnvKeys, probeEnvKeys } from '../server/keys.js';
import { localStore } from '../server/local-store.js';

type Mw = (req: unknown, res: unknown, next: () => void) => void;

function setupMiddleware() {
  const root = mkdtempSync(join(tmpdir(), 'ogs-envkeys-'));
  mkdirSync(join(root, 'data'));
  let mw: Mw = () => undefined;
  (localStore(root).configureServer as unknown as (s: unknown) => void)({
    middlewares: { use: (fn: Mw) => (mw = fn) },
  });
  return { mw: () => mw, root };
}

function callMw(
  mw: Mw,
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: string,
  remoteAddress = '127.0.0.1',
): Promise<{ status: number; text: string }> {
  return new Promise((resolve) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      method,
      url,
      headers: { host: 'localhost:5173', ...headers },
      socket: { remoteAddress },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, {
      statusCode: 0,
      setHeader() { /* noop */ },
    });
    out.on('finish', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }));
    mw(req, res, () => resolve({ status: 404, text: '' }));
  });
}

describe('server env keys probe & import (zero secret leak)', () => {
  const origEnv = { ...process.env };
  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in origEnv)) delete process.env[k];
    }
    Object.assign(process.env, origEnv);
  });

  it('probes allow-listed vars without ever returning raw secret values', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogs-ks-'));
    const ks = createKeyStore(dir, { tool: '__nonexistent_secret_tool__' });
    const env = {
      NVIDIA_API_KEY: 'nvapi-super-secret-value-9a2f',
      OPENROUTER_API_KEY: 'sk-or-v1-another-secret-4411',
      AWS_SECRET_ACCESS_KEY: 'aws-must-never-be-seen',
      FAL_KEY: 'ogs:****1234', // marker must be ignored
    };
    const res = await probeEnvKeys(env, ks);
    const json = JSON.stringify(res);
    expect(json).not.toContain('nvapi-super-secret');
    expect(json).not.toContain('sk-or-v1-another');
    expect(json).not.toContain('aws-must-never-be-seen');
    expect(res.detected).toEqual([
      { provider: 'openrouter', envVar: 'OPENROUTER_API_KEY', last4: '4411', alreadySaved: false, sameAsSaved: false },
      { provider: 'nvidia', envVar: 'NVIDIA_API_KEY', last4: '9a2f', alreadySaved: false, sameAsSaved: false },
    ]);

    const imported = await importEnvKeys(env, ks, ['nvidia', 'unknown_provider']);
    const importJson = JSON.stringify(imported);
    expect(importJson).not.toContain('nvapi-super-secret');
    expect(imported.imported).toEqual([
      { provider: 'nvidia', envVar: 'NVIDIA_API_KEY', mask: 'ogs:****9a2f', where: 'file' },
    ]);
    expect(await ks.get('nvidia')).toBe('nvapi-super-secret-value-9a2f');

    // Short (< 12 char) env keys must never echo their value in mask
    const shortImport = await importEnvKeys({ FAL_KEY: 'abcd' }, ks, ['fal']);
    expect(shortImport.imported).toEqual([
      { provider: 'fal', envVar: 'FAL_KEY', mask: 'ogs:****', where: 'file' },
    ]);
    expect(JSON.stringify(shortImport)).not.toContain('abcd');

    const after = await probeEnvKeys(env, ks);
    expect(after.detected.find((d) => d.provider === 'nvidia')).toEqual({
      provider: 'nvidia',
      envVar: 'NVIDIA_API_KEY',
      last4: '9a2f',
      alreadySaved: true,
      sameAsSaved: true,
    });
  });

  it('enforces POST-only, loopback, and X-OGS on /x/store/keys/env/* routes', async () => {
    process.env.OGS_SECRET_TOOL = '__nonexistent_secret_tool__';
    process.env.NVIDIA_API_KEY = 'nvapi-route-test-secret-7788';
    const { mw } = setupMiddleware();

    const getProbe = await callMw(mw(), 'GET', '/x/store/keys/env/probe', { 'x-ogs': '1' });
    expect(getProbe.status).toBe(405);

    const noHeader = await callMw(mw(), 'POST', '/x/store/keys/env/probe');
    expect(noHeader.status).toBe(403);

    const remote = await callMw(mw(), 'POST', '/x/store/keys/env/probe', { 'x-ogs': '1' }, undefined, '192.168.1.50');
    expect(remote.status).toBe(403);

    const okProbe = await callMw(mw(), 'POST', '/x/store/keys/env/probe', { 'x-ogs': '1' });
    expect(okProbe.status).toBe(200);
    expect(okProbe.text).not.toContain('nvapi-route-test-secret');
    const probeJson = JSON.parse(okProbe.text);
    expect(probeJson.detected.some((d: { provider: string; last4: string }) => d.provider === 'nvidia' && d.last4 === '7788')).toBe(true);

    const okImport = await callMw(
      mw(),
      'POST',
      '/x/store/keys/env/import',
      { 'x-ogs': '1', 'content-type': 'application/json' },
      JSON.stringify({ providers: ['nvidia'] }),
    );
    expect(okImport.status).toBe(200);
    expect(okImport.text).not.toContain('nvapi-route-test-secret');
    const importJson = JSON.parse(okImport.text);
    expect(importJson.imported).toEqual([
      { provider: 'nvidia', envVar: 'NVIDIA_API_KEY', mask: 'ogs:****7788', where: 'file' },
    ]);

    // Malformed body types must return 400 and never fall back to importing all providers
    for (const badBody of ['{"providers":"not-an-array"}', 'null', '42', '{"provider":"unknown"}', '{"extra":1}']) {
      const bad = await callMw(mw(), 'POST', '/x/store/keys/env/import', { 'x-ogs': '1', 'content-type': 'application/json' }, badBody);
      expect(bad.status, badBody).toBe(400);
    }
  });

  it('serializes concurrent keys.json writes without lost updates and omits last4 for short values', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ogs-ks-race-'));
    const ks = createKeyStore(dir, { tool: '__nonexistent_secret_tool__' });
    await Promise.all([
      ks.set('openrouter', 'sk-or-concurrent-key-1111'),
      ks.set('nvidia', 'nvapi-concurrent-key-2222'),
    ]);
    expect(await ks.get('openrouter')).toBe('sk-or-concurrent-key-1111');
    expect(await ks.get('nvidia')).toBe('nvapi-concurrent-key-2222');

    const shortProbe = await probeEnvKeys({ FAL_KEY: 'abcd' }, ks);
    expect(shortProbe.detected).toEqual([
      { provider: 'fal', envVar: 'FAL_KEY', last4: '', alreadySaved: false, sameAsSaved: false },
    ]);
  });
});
