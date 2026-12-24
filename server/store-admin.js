import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { sanitizeKeysInText } from './keys.js';
import { handleImport } from './store-import.js';
import { sqliteHead, stripSqliteKeys } from './store-sqlite.js';

export { handleImport };

const run = promisify(execFile);

/** What is on disk: the folder and the size of each part (Settings → Data). */
export async function handleInfo({ dir, send }) {
  const parts = {};
  for (const ns of await readdir(dir).catch(() => [])) {
    if (ns === 'tmp') continue;
    const full = join(dir, ns);
    const st = await stat(full).catch(() => null);
    if (!st) continue;
    if (st.isFile()) { parts[ns] = { files: 1, bytes: st.size }; continue; }
    let files = 0, bytes = 0;
    for (const f of await readdir(full).catch(() => [])) {
      const fs = await stat(join(full, f)).catch(() => null);
      if (fs?.isFile()) { files++; bytes += fs.size; }
    }
    parts[ns] = { files, bytes };
  }
  return send(200, JSON.stringify({ path: dir, parts }), 'application/json');
}

/** Everything as a ZIP (media folders + state.json without the API keys). Built in data/tmp and removed after. */
export async function handleExport({ dir, res, send, serialState, sqliteStore, v2, SAFE }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const id = `${stamp}-${randomUUID().slice(0, 8)}`;
  const work = join(dir, 'tmp', `export-${id}`);
  const out = join(dir, 'tmp', `export-${id}.zip`);
  await mkdir(work, { recursive: true });
  try {
    const sqlite = sqliteHead(dir);
    let raw = '';
    if (sqlite) {
      raw = await serialState(async () => {
        const store = sqliteStore();
        store.recordEvent('export', stamp, { at: stamp });
        store.idle();
        const state = store.read() ?? '';
        const exportedSqlite = join(work, 'ogs.sqlite');
        await copyFile(join(dir, 'ogs.sqlite'), exportedSqlite);
        stripSqliteKeys(exportedSqlite);
        return state;
      });
    } else {
      raw = await serialState(async () => {
        if (await v2.readHead()) return (await v2.read()) ?? '';
        return readFile(join(dir, 'state.json'), 'utf8').catch(() => '');
      });
    }
    if (raw) {
      const clean = sanitizeKeysInText(raw, true);
      const saved = JSON.parse(clean);
      const keys = saved?.state?.settings?.keys;
      if (keys) for (const k of Object.keys(keys)) keys[k] = '';
      await writeFile(join(work, 'state.json'), JSON.stringify(saved, null, 1), { mode: 0o600 });
    }
    const folders = [];
    for (const ns of await readdir(dir).catch(() => [])) {
      if (ns !== 'tmp' && ns !== 'backups' && ns !== 'store-v2' && SAFE.test(ns) && (await stat(join(dir, ns))).isDirectory()) folders.push(ns);
    }
    if (folders.length) await run('zip', ['-rq', out, ...folders, '-x', '*.tmp'], { cwd: dir, maxBuffer: 1 << 24 });
    if (raw) await run('zip', ['-0', '-jq', out, join(work, 'state.json')]);
    if (sqlite) await run('zip', ['-0', '-jq', out, join(work, 'ogs.sqlite')]);
    res.setHeader('Content-Disposition', `attachment; filename="open-gen-studio-${stamp.slice(0, 10)}.zip"`);
    return send(200, await readFile(out), 'application/zip');
  } catch (err) {
    if (err?.code === 'ENOENT') return send(501, 'zip is not installed on this computer');
    throw err;
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(out, { force: true });
  }
}

/** "Wipe all data": keep a dated backup instead of deleting, so nothing is lost for good. */
export async function handleWipe({ dir, send, serialState, resetSqlite }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const wipe = async () => {
    resetSqlite?.();
    await rename(dir, join(dirname(dir), `data.bak-${stamp}`)).catch(() => undefined);
  };
  await (serialState ? serialState(wipe) : wipe());
  return send(204);
}
