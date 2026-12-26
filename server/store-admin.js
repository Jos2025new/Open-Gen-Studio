import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { sanitizeKeysInText } from './keys.js';
import { handleImport } from './store-import.js';
import { sqliteHead, stripSqliteKeys } from './store-sqlite.js';

export { handleImport };

const EXCLUDED_DIRS = new Set(['tmp', 'backups', 'store-v2']);

/** Recursively collects non-symlink, non-.tmp files under `folder` into `entries` with POSIX paths. */
async function collectFolder(baseDir, relPrefix, entries) {
  for (const name of await readdir(join(baseDir, relPrefix)).catch(() => [])) {
    if (name.endsWith('.tmp')) continue;
    const rel = `${relPrefix}/${name}`;
    const full = join(baseDir, rel);
    const st = await lstat(full).catch(() => null);
    if (!st || st.isSymbolicLink()) continue;
    if (st.isDirectory()) await collectFolder(baseDir, rel, entries);
    else if (st.isFile()) entries[rel] = [new Uint8Array(await readFile(full)), { level: 0 }];
  }
}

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

/** Everything as a ZIP (media folders + state.json without the API keys, built in-memory with fflate). */
export async function handleExport({ dir, res, send, serialState, sqliteStore, v2, SAFE }) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const work = join(dir, 'tmp', `export-${stamp}-${randomUUID().slice(0, 8)}`);
  try {
    const entries = {};
    const sqlite = sqliteHead(dir);
    let raw = '';
    if (sqlite) {
      await mkdir(work, { recursive: true });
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
      entries['ogs.sqlite'] = [new Uint8Array(await readFile(join(work, 'ogs.sqlite'))), { level: 0 }];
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
      const gws = saved?.state?.settings?.localGateways;
      if (Array.isArray(gws)) for (const g of gws) if (g && typeof g === 'object' && 'apiKey' in g) g.apiKey = '';
      const mcps = saved?.state?.settings?.mcpServers;
      if (Array.isArray(mcps)) {
        for (const m of mcps) {
          if (!m || typeof m !== 'object') continue;
          if ('authHeader' in m) m.authHeader = '';
          if (typeof m.url === 'string' && (m.url.includes('?') || m.url.includes('#'))) {
            m.url = m.url.split(/[?#]/)[0];
          }
        }
      }
      entries['state.json'] = [strToU8(JSON.stringify(saved, null, 1)), { level: 0 }];
    }
    for (const ns of await readdir(dir).catch(() => [])) {
      if (EXCLUDED_DIRS.has(ns) || !SAFE.test(ns)) continue;
      const st = await lstat(join(dir, ns)).catch(() => null);
      if (st?.isDirectory() && !st.isSymbolicLink()) await collectFolder(dir, ns, entries);
    }
    const zipBytes = zipSync(entries);
    res.setHeader('Content-Disposition', `attachment; filename="open-gen-studio-${stamp.slice(0, 10)}.zip"`);
    return send(200, zipBytes, 'application/zip');
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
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
