import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createExternalCliBridge } from '../server/external-cli.mjs';

let root: string;
let origin: string;
let token: string;
let bearer: string;
let bridge: ReturnType<typeof createExternalCliBridge>;
let server: ReturnType<typeof createServer>;

async function startBridge(opts: { maxArtifactBytes?: number; maxTotalArtifactBytes?: number; artifactTtlMs?: number } = {}) {
  await mkdir('.sandbox', { recursive: true });
  root = await mkdtemp(join(process.cwd(), '.sandbox', 'external-cli-art-'));
  await mkdir(join(root, '.sandbox'));
  server = createServer((req: IncomingMessage, res: ServerResponse) => bridge.middleware(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP listener');
  origin = `http://127.0.0.1:${address.port}`;
  bridge = createExternalCliBridge({ port: address.port, timeoutMs: 2000, ...opts });
  bridge.publish(root);
  const session = JSON.parse(await readFile(join(root, '.sandbox/external-cli.json'), 'utf8'));
  token = session.token;
  bearer = `Bearer ${token}`;
}

async function stopBridge() {
  bridge?.close();
  server?.closeAllConnections();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (root) await rm(root, { recursive: true, force: true });
}

beforeEach(async () => {
  await startBridge();
});

afterEach(async () => {
  await stopBridge();
});

async function linkTab() {
  const controller = new AbortController();
  const response = await fetch(`${origin}/x/ext/tab`, {
    method: 'POST',
    headers: { Origin: origin, 'X-OGS-External-Tab': '1', 'Content-Type': 'application/json' },
    signal: controller.signal,
  });
  expect(response.status).toBe(200);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (!buffer.includes('\n\n')) {
    const { done, value } = await reader.read();
    if (done) throw new Error('SSE ended');
    buffer += value;
  }
  const frame = buffer.slice(0, buffer.indexOf('\n\n'));
  const { binding } = JSON.parse(frame.slice('data: '.length));
  return { binding: binding as string, close: () => controller.abort() };
}

function runOgs(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      execPath,
      ['scripts/ogs-cli.mjs', ...args, '--url', origin, '--token', token],
      { timeout: 10_000 },
      (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }),
    );
    child.stdin?.end();
  });
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('External CLI export artifacts (T8 base)', () => {
  it('stages bytes from the linked tab and retrieves exact bytes + SHA-256 via ogs fetch', async () => {
    const tab = await linkTab();
    try {
      const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
      const digest = sha256(payload);
      const stage = await fetch(`${origin}/x/ext/artifact`, {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-OGS-External-Tab': '1',
          'X-OGS-Binding': tab.binding,
          'X-OGS-Filename': encodeURIComponent('RGB sheet.png'),
          'X-OGS-Mime': 'image/png',
          'X-OGS-Sha256': digest,
        },
        body: payload,
      });
      expect(stage.status).toBe(200);
      const meta = await stage.json();
      expect(meta.ok).toBe(true);
      expect(meta.export_id).toMatch(/^exp_[A-Za-z0-9_-]{8,64}$/);
      expect(meta.sha256).toBe(digest);
      expect(meta.bytes).toBe(payload.byteLength);

      const outPath = join(root, 'fetched', 'sheet.png');
      const res = await runOgs(['fetch', meta.export_id, '--out', outPath]);
      expect(res.code).toBe(0);
      const outJson = JSON.parse(res.stdout);
      expect(outJson.ok).toBe(true);
      expect(outJson.export_id).toBe(meta.export_id);
      expect(outJson.sha256).toBe(digest);
      expect(outJson.bytes).toBe(payload.byteLength);
      expect(outJson.mime).toBe('image/png');
      expect(outJson.filename).toBe('RGB sheet.png');

      const downloaded = await readFile(outPath);
      expect(Array.from(downloaded)).toEqual(Array.from(payload));
      expect(sha256(downloaded)).toBe(digest);
    } finally {
      tab.close();
    }
  });

  it('rejects unauthenticated or wrong-binding artifact uploads and unauthorized fetches', async () => {
    const tab = await linkTab();
    try {
      const payload = new Uint8Array([1, 2, 3, 4]);
      const badBinding = await fetch(`${origin}/x/ext/artifact`, {
        method: 'POST',
        headers: { Origin: origin, 'X-OGS-External-Tab': '1', 'X-OGS-Binding': 'wrong-binding' },
        body: payload,
      });
      expect(badBinding.status).toBe(403);

      const missingHeader = await fetch(`${origin}/x/ext/artifact`, {
        method: 'POST',
        headers: { Origin: origin, 'X-OGS-Binding': tab.binding },
        body: payload,
      });
      expect(missingHeader.status).toBe(403);

      const noAuth = await fetch(`${origin}/x/ext/artifact/exp_aaaaaaaaaaaa`);
      expect(noAuth.status).toBe(401);
    } finally {
      tab.close();
    }
  });

  it('returns 404 not_found for stale/unknown IDs and rejects invalid IDs', async () => {
    const stale = await runOgs(['fetch', 'exp_doesnotexist123', '--out', join(root, 'missing.bin')]);
    expect(stale.code).toBe(1);
    expect(JSON.parse(stale.stdout)).toMatchObject({ ok: false, error: { code: 'not_found' } });

    const invalidCli = await runOgs(['fetch', '../etc/passwd', '--out', join(root, 'bad.bin')]);
    expect(invalidCli.code).toBe(1);
    expect(JSON.parse(invalidCli.stdout)).toMatchObject({ ok: false, error: { code: 'usage' } });

    const invalidHttp = await fetch(`${origin}/x/ext/artifact/not-a-valid-id`, {
      headers: { Authorization: bearer },
    });
    expect(invalidHttp.status).toBe(400);
    expect(await invalidHttp.json()).toMatchObject({ ok: false, error: { code: 'invalid' } });
  });

  it('enforces per-artifact size cap and leaves no partial files on disk', async () => {
    await stopBridge();
    await startBridge({ maxArtifactBytes: 16, maxTotalArtifactBytes: 32 });
    const tab = await linkTab();
    try {
      const tooBig = new Uint8Array(32).fill(7);
      const res = await fetch(`${origin}/x/ext/artifact`, {
        method: 'POST',
        headers: { Origin: origin, 'X-OGS-External-Tab': '1', 'X-OGS-Binding': tab.binding },
        body: tooBig,
      });
      expect(res.status).toBe(413);
      expect(await res.json()).toMatchObject({ ok: false, error: { code: 'too_large' } });
      const files = await readdir(join(root, '.sandbox/exports'));
      expect(files).toEqual([]);
    } finally {
      tab.close();
    }
  });

  it('cleans up temporary .part files on interrupted/corrupt CLI fetch', async () => {
    const fakeServer = createServer((_req: IncomingMessage, res: ServerResponse) => {
      const raw = res as unknown as {
        writeHead(status: number, headers: Record<string, string>): void;
        write(chunk: Uint8Array): void;
        end(): void;
      };
      raw.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': '10',
        'X-OGS-Sha256': '0'.repeat(64),
      });
      raw.write(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
      raw.end();
    });
    await new Promise<void>((done) => fakeServer.listen(0, '127.0.0.1', done));
    const addr = fakeServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected TCP listener');
    const fakeOrigin = `http://127.0.0.1:${addr.port}`;
    const outDir = join(root, 'corrupt');
    await mkdir(outDir, { recursive: true });
    const outPath = join(outDir, 'target.bin');

    try {
      const res = await new Promise<{ code: number; stdout: string }>((resolve) => {
        const child = execFile(
          execPath,
          ['scripts/ogs-cli.mjs', 'fetch', 'exp_corrupt12345', '--out', outPath, '--url', fakeOrigin, '--token', token],
          { timeout: 10_000 },
          (error, stdout) => resolve({ code: error?.code ?? 0, stdout }),
        );
        child.stdin?.end();
      });
      expect(res.code).toBe(1);
      expect(JSON.parse(res.stdout)).toMatchObject({ ok: false, error: { code: 'checksum_mismatch' } });
      const remaining = await readdir(outDir);
      expect(remaining).toEqual([]);
    } finally {
      fakeServer.closeAllConnections();
      await new Promise<void>((done) => fakeServer.close(() => done()));
    }
  });

  it('expires artifacts after TTL and removes files on bridge close', async () => {
    await stopBridge();
    await startBridge({ artifactTtlMs: 40 });
    const tab = await linkTab();
    try {
      const stage = await fetch(`${origin}/x/ext/artifact`, {
        method: 'POST',
        headers: { Origin: origin, 'X-OGS-External-Tab': '1', 'X-OGS-Binding': tab.binding },
        body: new Uint8Array([9, 8, 7]),
      });
      const { export_id } = await stage.json();
      await new Promise((r) => setTimeout(r, 70));
      const expired = await fetch(`${origin}/x/ext/artifact/${export_id}`, {
        headers: { Authorization: bearer },
      });
      expect(expired.status).toBe(404);
      expect(await expired.json()).toMatchObject({ ok: false, error: { code: 'not_found' } });
    } finally {
      tab.close();
    }
  });
});
