#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { uploadFile } from './ogs-cli-upload.mjs';

const EXPORT_ID_RE = /^exp_[A-Za-z0-9_-]{8,64}$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

const HELP = `ogs — Open Gen Studio sandbox CLI
Start npm run dev:sandbox and open http://127.0.0.1:5183.
Click "Link CLI to this tab" when the sandbox is ready.

  ogs find [--area <area>] [--text <words>] [--schema <id>]
  ogs run [<json> | --file <path>]  (otherwise reads stdin)
  ogs fetch <export_id> --out <path>
  ogs upload <path>  (maximum 256 MiB; temporary)
  ogs status
  ogs --help

  ogs find --area designer --text document
  ogs find --schema designer.doc.new
  ogs run '{"cmd":"sessions.list"}'
  ogs run '{"cmd":"designer.doc.new","args":{"width":320,"height":240,"name":"CLI pilot"}}'
  ogs fetch exp_abc12345 --out ./sheet.png

Find returns signatures and active context. Run uses that session by
default and accepts {cmd,args?,on?} or {seq:[...],on?}.
Approve changes, spending and deletions in the linked tab.
Use --url, --token or --timeout <ms> to override the local session
(or OGS_CLI_URL, OGS_CLI_TOKEN, OGS_CLI_TIMEOUT). Exit 0 on ok, 1 on error.
`;

function output(value) {
  process.stdout.write(JSON.stringify(value) + '\n');
  process.exitCode = value.ok ? 0 : 1;
}

const fail = (code, message) => output({ ok: false, error: { code, message } });

async function fetchArtifact(base, token, exportId, outPath, signal) {
  const url = new URL(`/x/ext/artifact/${encodeURIComponent(exportId)}`, base);
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal,
  });
  if (!response.ok) {
    const value = await response.json().catch(() => null);
    if (typeof value?.ok === 'boolean') return output(value);
    return fail('protocol', `Bridge returned HTTP ${response.status}.`);
  }
  const expectedSha = response.headers.get('x-ogs-sha256')?.toLowerCase();
  if (!expectedSha || !SHA256_RE.test(expectedSha)) return fail('protocol', 'Missing or invalid X-OGS-Sha256 header.');
  const expectedLength = response.headers.get('content-length');
  const mime = response.headers.get('content-type') || 'application/octet-stream';
  let filename = response.headers.get('x-ogs-filename') || '';
  try { filename = decodeURIComponent(filename); } catch { /* keep raw */ }

  const target = resolve(outPath);
  await mkdir(dirname(target), { recursive: true });
  const tempPath = `${target}.part.${randomUUID()}`;
  const writer = createWriteStream(tempPath, { mode: 0o600, flags: 'wx' });
  const hash = createHash('sha256');
  let bytes = 0;

  try {
    if (!response.body) throw new Error('Empty response body.');
    for await (const chunk of response.body) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buf.length;
      hash.update(buf);
      if (!writer.write(buf)) {
        await new Promise((done, reject) => {
          writer.once('drain', done);
          writer.once('error', reject);
        });
      }
    }
    await new Promise((done, reject) => {
      writer.end((err) => (err ? reject(err) : done()));
    });
    const sha256 = hash.digest('hex');
    if (expectedLength !== null && Number(expectedLength) !== bytes) {
      await rm(tempPath, { force: true });
      return fail('interrupted', 'Downloaded byte count did not match Content-Length.');
    }
    if (sha256 !== expectedSha) {
      await rm(tempPath, { force: true });
      return fail('checksum_mismatch', 'Downloaded artifact SHA-256 did not match server header.');
    }
    await rename(tempPath, target);
    return output({ ok: true, export_id: exportId, out: target, bytes, sha256, mime, ...(filename ? { filename } : {}) });
  } catch (error) {
    writer.destroy();
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      area: { type: 'string' }, text: { type: 'string' }, schema: { type: 'string' },
      file: { type: 'string' }, out: { type: 'string' },
      url: { type: 'string' }, token: { type: 'string' }, timeout: { type: 'string' },
    },
  });
  const [operation, inline, ...rest] = positionals;
  if (values.help) return process.stdout.write(HELP);
  if (!['find', 'run', 'fetch', 'upload', 'status'].includes(operation)) return fail('usage', 'Use ogs --help.');
  const { area, text, schema, file, out } = values;
  if (rest.length ||
      ((operation === 'find' || operation === 'status') && (inline !== undefined || file !== undefined)) ||
      (operation === 'run' && inline !== undefined && file !== undefined) ||
      (operation !== 'find' && [area, text, schema].some((value) => value !== undefined)) ||
      (operation !== 'fetch' && out !== undefined) ||
      (operation === 'fetch' && (file !== undefined || !inline || !out)) ||
      (operation === 'upload' && (file !== undefined || !inline))) {
    return fail('usage', 'Invalid arguments. Use ogs --help.');
  }
  if (operation === 'fetch' && !EXPORT_ID_RE.test(inline)) {
    return fail('usage', 'Invalid export_id. Expected exp_<id>.');
  }

  let payload;
  if (operation === 'run') {
    if (inline === undefined && file === undefined && process.stdin.isTTY) return fail('usage', 'Supply JSON inline, through --file, or on stdin.');
    const chunks = [];
    if (inline === undefined && file === undefined) {
      for await (const chunk of process.stdin) chunks.push(chunk);
    }
    const json = inline ?? (file === undefined ? Buffer.concat(chunks).toString('utf8') : await readFile(file, 'utf8'));
    try { payload = JSON.parse(json); }
    catch { return fail('invalid', 'Run input must be valid JSON.'); }
  }

  let address = values.url ?? process.env.OGS_CLI_URL;
  let token = values.token ?? process.env.OGS_CLI_TOKEN;
  if (!address || !token) {
    let session;
    try { session = JSON.parse(await readFile(new URL('../.sandbox/external-cli.json', import.meta.url), 'utf8')); }
    catch { return fail('disconnected', 'No sandbox session file. Start npm run dev:sandbox first.'); }
    address ??= session?.url;
    token ??= session?.token;
  }
  const base = URL.parse(address ?? '');
  if (!base || base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash || typeof token !== 'string' || !token) {
    return fail('invalid', 'Expected an HTTP origin on 127.0.0.1 and a sandbox token.');
  }

  const timeout = Number(values.timeout ?? process.env.OGS_CLI_TIMEOUT ?? 65_000);
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 2_147_483_647) {
    return fail('invalid', 'Timeout must be a positive integer in milliseconds.');
  }
  const signal = AbortSignal.timeout(timeout);
  try {
    if (operation === 'fetch') {
      return await fetchArtifact(base, token, inline, out, signal);
    }
    if (operation === 'upload') return output(await uploadFile(base, token, inline, signal));
    const url = new URL(`/x/ext/${operation}`, base);
    for (const [key, value] of Object.entries({ area, text, schema })) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    const response = await fetch(url, {
      method: operation === 'run' ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(operation === 'run' ? { body: JSON.stringify(payload) } : {}),
      redirect: 'error',
      signal,
    });
    const value = await response.json();
    if (typeof value?.ok !== 'boolean') return fail('protocol', 'Invalid bridge response.');
    output(value);
  } catch {
    fail(signal.aborted ? 'timeout' : 'disconnected',
      signal.aborted ? 'Timed out waiting for the sandbox bridge.' : 'Could not reach the sandbox bridge.');
  }
}

main().catch((error) => fail('invalid', error.code === 'ENOENT' ? 'Input file was not found.' : 'Invalid CLI arguments or input. Use ogs --help.'));
