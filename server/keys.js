// Provider API keys (docs/seguridad.md). The page never holds a key: it sends a key once (PUT /keys/<provider>) and
// afterwards only knows that one exists and its last 4 characters. Keys live in the system keyring (libsecret, through
// `secret-tool`, the key on stdin, never in an argument: arguments show in the process list). Without `secret-tool`
// (or if it fails) they stay in <data>/keys.json (mode 600) and the app says so: a key is never lost silently.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join, resolve } from 'node:path';

export const PROVIDERS = ['openrouter', 'fal', 'nanogpt', 'atlas', 'nvidia', 'langsearch', 'tavily', 'exa', 'consensus'];
/** Closed allow-list of environment variable names checked by `Detect from environment`. */
export const ENV_KEY_VARS = {
  openrouter: ['OPENROUTER_API_KEY'],
  nvidia: ['NVIDIA_API_KEY', 'NVIDIA_NIM_API_KEY'],
  fal: ['FAL_KEY', 'FAL_API_KEY'],
  nanogpt: ['NANOGPT_API_KEY'],
  atlas: ['ATLAS_API_KEY', 'ATLASCLOUD_API_KEY'],
  langsearch: ['LANGSEARCH_API_KEY'],
  tavily: ['TAVILY_API_KEY'],
  exa: ['EXA_API_KEY'],
  consensus: ['CONSENSUS_API_KEY'],
};
/** What the page keeps instead of a key: ASCII (it can travel in a header), never a secret. */
export const KEY_MARKER = 'ogs:';
export const maskOf = (key) => `${KEY_MARKER}****${String(key).slice(-4)}`;
export const isMarker = (v) => typeof v === 'string' && v.startsWith(KEY_MARKER);

function findEnvKey(env, provider) {
  const vars = ENV_KEY_VARS[provider] ?? [];
  for (const envVar of vars) {
    const raw = env?.[envVar];
    if (typeof raw !== 'string') continue;
    const val = raw.trim();
    if (val.length >= 4 && !isMarker(val)) return { envVar, value: val };
  }
  return null;
}

/**
 * Inspects allow-listed environment variables without ever returning secret values.
 * Returns only `{ provider, envVar, last4, alreadySaved, sameAsSaved }`.
 */
export async function probeEnvKeys(env = process.env, keyStore = null) {
  const detected = [];
  for (const provider of PROVIDERS) {
    const found = findEnvKey(env, provider);
    if (!found) continue;
    const saved = keyStore ? await keyStore.get(provider) : null;
    detected.push({
      provider,
      envVar: found.envVar,
      last4: found.value.length >= 12 ? found.value.slice(-4) : '',
      alreadySaved: Boolean(saved),
      sameAsSaved: Boolean(saved && saved === found.value),
    });
  }
  return { detected };
}

/**
 * Imports allow-listed environment keys directly into the server key store (keyring or keys.json).
 * Never returns raw secrets: only masked markers (`ogs:****1234`).
 */
export async function importEnvKeys(env = process.env, keyStore, requestedProviders = null) {
  const allow = Array.isArray(requestedProviders)
    ? requestedProviders.filter((p) => typeof p === 'string' && PROVIDERS.includes(p))
    : PROVIDERS;
  const imported = [];
  const skipped = [];
  for (const provider of allow) {
    const found = findEnvKey(env, provider);
    if (!found) {
      skipped.push(provider);
      continue;
    }
    const where = await keyStore.set(provider, found.value);
    if (!where) {
      skipped.push(provider);
      continue;
    }
    const mask = found.value.length >= 12 ? maskOf(found.value) : `${KEY_MARKER}****`;
    imported.push({ provider, envVar: found.envVar, mask, where });
  }
  const status = await keyStore.status();
  return { imported, skipped, ...status };
}

/** Strips secrets (authHeader, headers, env, URL credentials/query/hash) from `settings.mcpServers` in place. */
export function sanitizeMcpServers(obj, { revokeConsent = false } = {}) {
  const mcps = obj?.settings?.mcpServers;
  if (!Array.isArray(mcps)) return false;
  let changed = false;
  for (const m of mcps) {
    if (!m || typeof m !== 'object') continue;
    for (const secretField of ['authHeader', 'headers', 'env']) {
      if (secretField in m) {
        delete m[secretField];
        changed = true;
      }
    }
    if (typeof m.url === 'string' && m.url.trim()) {
      try {
        const u = new URL(m.url.trim());
        if (u.username || u.password || u.search || u.hash) {
          u.username = '';
          u.password = '';
          u.search = '';
          u.hash = '';
          m.url = u.href;
          changed = true;
        }
      } catch {
        m.url = '';
        changed = true;
      }
    }
    if (revokeConsent && m.consented !== false) {
      m.consented = false;
      changed = true;
    }
  }
  return changed;
}

/** Strips real (non-marker) API keys and MCP secrets from a parsed object's `settings` in place. */
export function sanitizeSettingsKeys(obj) {
  let changed = sanitizeMcpServers(obj);
  const keys = obj?.settings?.keys;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return changed;
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === 'string') {
      if (v.trim() && !isMarker(v)) { keys[k] = ''; changed = true; }
    } else if (v != null && v !== '') {
      keys[k] = ''; changed = true;
    }
  }
  return changed;
}

/** Strips real API keys and MCP secrets from JSON text (`nestedState: true` for format-1 `{ state: { settings } }`). */
export function sanitizeKeysInText(text, nestedState = false) {
  if (typeof text !== 'string' || (!text.includes('"keys"') && !text.includes('"mcpServers"') && !text.includes('\\u'))) return text;
  let obj;
  try { obj = JSON.parse(text); } catch { return text; }
  const changedTop = sanitizeSettingsKeys(obj);
  const changedNested = nestedState ? sanitizeSettingsKeys(obj?.state) : false;
  return changedTop || changedNested ? JSON.stringify(obj) : text;
}

/** Runs `secret-tool` with `args`; `input` goes to stdin. Resolves { ok, out }; never throws and never echoes the input. */
function secretTool(bin, args, input) {
  return new Promise((resolve) => {
    let child;
    try {
      child = execFile(bin, args, { timeout: 8000, maxBuffer: 1 << 16 }, (err, stdout) => resolve({ ok: !err, out: String(stdout ?? ''), missing: err?.code === 'ENOENT' }));
    } catch {
      return resolve({ ok: false, out: '', missing: true });
    }
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input ?? '');
  });
}

/**
 * @param {string} dir data folder (the sandbox and the real data get different keyring entries)
 * @param {{ tool?: string, serialState?: (fn: () => Promise<unknown>) => Promise<unknown> }} [opts] tool: the secret-tool binary
 */
export function createKeyStore(dir, opts = {}) {
  const tool = opts.tool ?? process.env.OGS_SECRET_TOOL ?? 'secret-tool';
  const scope = createHash('sha256').update(dir).digest('hex').slice(0, 16);
  const fileKeys = join(dir, 'keys.json');
  const cache = new Map();
  let cacheEpoch = 0;
  let fileQueue = Promise.resolve();
  const serialFile = (fn) => {
    const run = fileQueue.then(fn, fn);
    fileQueue = run.catch(() => undefined);
    return run;
  };
  /** Set when the keyring could not be used: the text the app shows. */
  let warning = '';
  const attrs = (p) => ['service', 'open-gen-studio', 'provider', p, 'store', scope];

  async function keyringPut(p, key) {
    const r = await secretTool(tool, ['store', '--label', `Open Gen Studio — ${p}`, ...attrs(p)], key);
    if (!r.ok) return false;
    return (await keyringGet(p)) === key;
  }
  async function keyringGet(p) {
    const r = await secretTool(tool, ['lookup', ...attrs(p)]);
    return r.ok && r.out ? r.out : null;
  }
  const keyringClear = (p) => secretTool(tool, ['clear', ...attrs(p)]);

  async function readFileKeys() {
    try { return JSON.parse(await readFile(fileKeys, 'utf8')); } catch { return {}; }
  }
  async function writeFileKeys(obj) {
    await mkdir(dir, { recursive: true });
    const tmp = `${fileKeys}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(obj), { mode: 0o600 });
    await rename(tmp, fileKeys);
    await chmod(fileKeys, 0o600);
  }

  /** Where a key is held, or null. Keyring first, then keys.json. */
  async function locate(p) {
    if (await keyringGet(p)) return 'keyring';
    return (await readFileKeys())[p] ? 'file' : null;
  }

  /** The key (server side only). */
  async function get(p) {
    if (!PROVIDERS.includes(p)) return null;
    if (cache.has(p)) return cache.get(p);
    const epoch = cacheEpoch;
    const key = (await keyringGet(p)) || (await readFileKeys())[p] || null;
    if (key && epoch === cacheEpoch) cache.set(p, key);
    return key;
  }

  /** Stores a key: keyring, else keys.json with a warning. Serialized to prevent concurrent lost updates. */
  function set(p, key) {
    if (!PROVIDERS.includes(p) || typeof key !== 'string') return Promise.resolve(null);
    const clean = key.trim();
    if (!clean || isMarker(clean)) return Promise.resolve(null);
    return serialFile(async () => {
      cacheEpoch++;
      cache.delete(p);
      try {
        let where = 'keyring';
        if (await keyringPut(p, clean)) {
          const f = await readFileKeys();
          if (f[p]) { delete f[p]; await writeFileKeys(f); }
        } else {
          where = 'file';
          warning = `The system keyring is not available (secret-tool): API keys are kept in ${fileKeys} (only your user can read it).`;
          await writeFileKeys({ ...(await readFileKeys()), [p]: clean });
        }
        cache.set(p, clean);
        return where;
      } finally {
        cacheEpoch++;
      }
    });
  }

  function remove(p) {
    return serialFile(async () => {
      cacheEpoch++;
      cache.delete(p);
      try {
        await keyringClear(p);
        const f = await readFileKeys();
        if (f[p]) { delete f[p]; await writeFileKeys(f); }
      } finally {
        cache.delete(p);
        cacheEpoch++;
      }
    });
  }

  /** { provider: { set, last4, where } } and the warning to show (non-empty when a key sits in a file). */
  async function status() {
    const providers = {};
    let inFile = false;
    for (const p of PROVIDERS) {
      const where = await locate(p);
      const key = where ? await get(p) : null;
      providers[p] = key ? { set: true, last4: key.length >= 12 ? key.slice(-4) : '', where } : { set: false };
      if (where === 'file') inFile = true;
    }
    return { providers, warning: inFile ? warning || `API keys are kept in ${fileKeys} (only your user can read it); the system keyring is not in use.` : '' };
  }

  /** Real (non-marker) keys found in a parsed state-like object's settings.keys. */
  const realKeys = (settingsKeys) => Object.entries(settingsKeys ?? {}).filter(([p, v]) => PROVIDERS.includes(p) && typeof v === 'string' && v.trim() && !isMarker(v));

  /**
   * One-time migration at start: keys still inside state.json / store-v2/globals.json go to the keyring (or keys.json),
   * and leave the file only after the copy is read back. Before touching a file, a dated copy (mode 600) is made next
   * to it. If a key cannot be stored anywhere, the file keeps it.
   * @returns {Promise<{ migrated: string[], backups: string[], failed: string[] }>}
   */
  async function migrate() {
    const out = { migrated: [], backups: [], failed: [] };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const file of [join(dir, 'state.json'), join(dir, 'store-v2', 'globals.json')]) {
      const text = await readFile(file, 'utf8').catch(() => null);
      if (!text) continue;
      let obj;
      try { obj = JSON.parse(text); } catch { continue; }
      const holder = file.endsWith('globals.json') ? obj : obj?.state;
      const found = realKeys(holder?.settings?.keys);
      if (!found.length) continue;
      const backup = `${file}.bak-keys-${stamp}`;
      await copyFile(file, backup);
      await chmod(backup, 0o600);
      out.backups.push(backup);
      for (const [p, v] of found) {
        const known = await get(p);
        if (known === v.trim()) { holder.settings.keys[p] = maskOf(v.trim()); out.migrated.push(p); continue; }
        if (known) { holder.settings.keys[p] = maskOf(known); out.migrated.push(p); continue; } // a newer key already stored: it wins
        const where = await set(p, v).catch(() => null);
        if (where && (await get(p)) === v.trim()) { holder.settings.keys[p] = maskOf(v.trim()); out.migrated.push(p); } else out.failed.push(p);
      }
      const tmp = `${file}.${randomUUID()}.tmp`;
      await writeFile(tmp, JSON.stringify(obj), { mode: 0o600 });
      await rename(tmp, file);
      await chmod(file, 0o600);
    }
    const sqliteFile = join(dir, 'ogs.sqlite');
    if (existsSync(sqliteFile)) {
      let holder = null;
      try {
        const db = new DatabaseSync(sqliteFile, { readOnly: true });
        try {
          const row = db.prepare('SELECT json FROM small WHERE id = 1').get();
          if (row?.json) holder = JSON.parse(row.json);
        } finally { db.close(); }
      } catch { holder = null; }
      const found = realKeys(holder?.settings?.keys);
      if (found.length) {
        const backup = `${sqliteFile}.bak-keys-${stamp}`;
        await copyFile(sqliteFile, backup);
        await chmod(backup, 0o600);
        out.backups.push(backup);
        for (const [p, v] of found) {
          const known = await get(p);
          if (known === v.trim()) { holder.settings.keys[p] = maskOf(v.trim()); out.migrated.push(p); continue; }
          if (known) { holder.settings.keys[p] = maskOf(known); out.migrated.push(p); continue; }
          const where = await set(p, v).catch(() => null);
          if (where && (await get(p)) === v.trim()) { holder.settings.keys[p] = maskOf(v.trim()); out.migrated.push(p); } else out.failed.push(p);
        }
        const db = new DatabaseSync(sqliteFile);
        try {
          db.prepare('UPDATE small SET json = ? WHERE id = 1').run(JSON.stringify(holder));
          db.exec('VACUUM');
        } finally { db.close(); }
        await chmod(sqliteFile, 0o600);
        await rm(join(dir, 'state-cache.txt'), { force: true }).catch(() => undefined);
      }
    }
    return out;
  }

  return { get, set, remove, status, migrate, realKeys, scope };
}

const sharedStores = new Map();

/**
 * Shared key store per resolved data directory so `/x/store/keys/*` and `/x/web-research`
 * always see the same in-memory key cache immediately without creating `dir` on read.
 */
export function sharedKeyStore(dir) {
  const key = resolve(dir);
  let store = sharedStores.get(key);
  if (!store) {
    store = createKeyStore(key);
    sharedStores.set(key, store);
  }
  return store;
}
