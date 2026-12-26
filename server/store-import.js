// Secure ZIP backup import for /x/store/import: Central Directory + CRC32 validation, anti zip-slip/zip-bomb/symlink,
// staging extraction, pre-swap backup of data/, and automatic rollback on failure.
import { randomUUID } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, inflateRawSync } from 'node:zlib';
import { isMarker, PROVIDERS, sanitizeKeysInText, sanitizeMcpServers } from './keys.js';
import { createSqliteStore, sqliteHead, stripSqliteKeys } from './store-sqlite.js';

export const IMPORT_MAX_ZIP_BYTES = 512 * 1024 * 1024;
export const IMPORT_MAX_ENTRIES = 10_000;
export const IMPORT_MAX_ENTRY_BYTES = 256 * 1024 * 1024;
export const IMPORT_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

const DEFAULT_SAFE = /^[A-Za-z0-9_-]+$/;
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const EXCLUDED_DIRS = new Set(['tmp', 'backups', 'store-v2']);
const ROOT_FILES = new Set(['state.json', 'ogs.sqlite']);
const SQLITE_MAGIC = 'SQLite format 3\0';

class ImportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hasRealKey = (keys) =>
  Boolean(keys && typeof keys === 'object' && Object.entries(keys).some(([p, v]) => PROVIDERS.includes(p) && typeof v === 'string' && v.trim() && !isMarker(v)));

/** Validates an entry name against the OGS backup whitelist (rejects traversal, absolute paths, backslashes, .tmp). */
function validateEntryName(name, isDirFlag, SAFE) {
  if (!name || typeof name !== 'string') throw new ImportError(400, 'Empty ZIP entry name');
  if (name.includes('\0') || name.includes('\\') || name.includes(':') || name.startsWith('/')) {
    throw new ImportError(400, `Unsafe ZIP path: ${name}`);
  }
  const hasTrailingSlash = name.endsWith('/');
  const clean = hasTrailingSlash ? name.slice(0, -1) : name;
  if (!clean) throw new ImportError(400, `Unsafe ZIP path: ${name}`);
  const parts = clean.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) {
    throw new ImportError(400, `Unsafe ZIP path: ${name}`);
  }
  if (hasTrailingSlash || isDirFlag) {
    if (parts.length !== 1 || !SAFE.test(parts[0]) || EXCLUDED_DIRS.has(parts[0])) {
      throw new ImportError(400, `Disallowed directory in backup ZIP: ${name}`);
    }
    return { kind: 'dir', clean };
  }
  if (parts.length === 1) {
    if (!ROOT_FILES.has(parts[0])) throw new ImportError(400, `Unexpected root file in backup ZIP: ${name}`);
    return { kind: 'file', clean, root: true };
  }
  if (parts.length === 2) {
    const [ns, file] = parts;
    if (!SAFE.test(ns) || EXCLUDED_DIRS.has(ns) || !SAFE_FILE.test(file) || file.endsWith('.tmp')) {
      throw new ImportError(400, `Disallowed entry in backup ZIP: ${name}`);
    }
    return { kind: 'file', clean, ns, file };
  }
  throw new ImportError(400, `Unexpected nested path in backup ZIP: ${name}`);
}

/** Finds and parses the End of Central Directory record, rejecting trailing garbage, multi-disk, or ZIP64 sentinels. */
function findEocd(buf) {
  if (buf.length < 22) throw new ImportError(400, 'Invalid or empty ZIP archive');
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) !== 0x06054b50) continue;
    const commentLen = buf.readUInt16LE(i + 20);
    if (i + 22 + commentLen !== buf.length) continue;
    const diskNumber = buf.readUInt16LE(i + 4);
    const cdStartDisk = buf.readUInt16LE(i + 6);
    const diskEntries = buf.readUInt16LE(i + 8);
    const totalEntries = buf.readUInt16LE(i + 10);
    const cdSize = buf.readUInt32LE(i + 12);
    const cdOffset = buf.readUInt32LE(i + 16);
    if (diskNumber !== 0 || cdStartDisk !== 0 || diskEntries !== totalEntries) {
      throw new ImportError(400, 'Multi-disk ZIP archives are not supported');
    }
    if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new ImportError(400, 'ZIP64 archives are not supported');
    }
    if (cdOffset + cdSize > i) throw new ImportError(400, 'Corrupt ZIP central directory');
    return { totalEntries, cdSize, cdOffset };
  }
  throw new ImportError(400, 'Not a valid ZIP archive');
}

/**
 * Inspects Central Directory + Local File Headers BEFORE decompressing any bytes.
 * Rejects zip-slip, symlinks, encryption, oversized entries, and non-OGS backups.
 */
export function parseAndValidateZip(buf, opts = {}) {
  const SAFE = opts.SAFE ?? DEFAULT_SAFE;
  const maxEntries = opts.maxEntries ?? IMPORT_MAX_ENTRIES;
  const maxEntryBytes = opts.maxEntryBytes ?? IMPORT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? IMPORT_MAX_TOTAL_BYTES;
  const { totalEntries, cdSize, cdOffset } = findEocd(buf);
  if (totalEntries === 0) throw new ImportError(400, 'ZIP archive is empty');
  if (totalEntries > maxEntries) throw new ImportError(413, `ZIP archive exceeds max entry limit (${maxEntries})`);

  const entries = [];
  const seenFiles = new Set();
  let cursor = cdOffset;
  let declaredTotal = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > cdOffset + cdSize || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new ImportError(400, 'Corrupt ZIP central directory entry');
    }
    const versionMadeBy = buf.readUInt16LE(cursor + 4);
    const flags = buf.readUInt16LE(cursor + 8);
    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const extAttr = buf.readUInt32LE(cursor + 38);
    const localOffset = buf.readUInt32LE(cursor + 42);

    const nextCursor = cursor + 46 + nameLen + extraLen + commentLen;
    if (nextCursor > cdOffset + cdSize) throw new ImportError(400, 'Truncated ZIP central directory entry');
    if (flags & 0x0041) throw new ImportError(400, 'Encrypted ZIP entries are not supported');
    if (method !== 0 && method !== 8) throw new ImportError(400, `Unsupported ZIP compression method: ${method}`);

    const hostOs = versionMadeBy >> 8;
    const unixMode = (extAttr >>> 16) & 0o170000;
    if ((hostOs === 3 || hostOs === 19) && unixMode !== 0) {
      if (unixMode === 0o120000) throw new ImportError(400, 'Symbolic links are forbidden in backup ZIP');
      if (unixMode !== 0o100000 && unixMode !== 0o040000) throw new ImportError(400, 'Unsupported file type in backup ZIP');
    }

    const nameBuf = buf.subarray(cursor + 46, cursor + 46 + nameLen);
    const name = nameBuf.toString('utf8');
    const info = validateEntryName(name, (hostOs === 3 || hostOs === 19) && unixMode === 0o040000, SAFE);

    if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new ImportError(400, `Corrupt ZIP local header for ${name}`);
    }
    const lfhNameLen = buf.readUInt16LE(localOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(localOffset + 28);
    const lfhNameStart = localOffset + 30;
    if (lfhNameStart + lfhNameLen + lfhExtraLen > cdOffset) {
      throw new ImportError(400, `Truncated ZIP local header for ${name}`);
    }
    const lfhName = buf.subarray(lfhNameStart, lfhNameStart + lfhNameLen);
    if (!lfhName.equals(nameBuf)) throw new ImportError(400, `Mismatched ZIP entry name: ${name}`);

    const dataStart = lfhNameStart + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) throw new ImportError(400, `Truncated ZIP data for ${name}`);

    if (info.kind === 'file') {
      if (seenFiles.has(info.clean)) throw new ImportError(400, `Duplicate ZIP entry: ${info.clean}`);
      seenFiles.add(info.clean);
      if (uncompSize > maxEntryBytes) throw new ImportError(413, `Entry ${info.clean} exceeds size limit`);
      declaredTotal += uncompSize;
      if (declaredTotal > maxTotalBytes) throw new ImportError(413, 'Backup ZIP exceeds total extracted size limit');
      if (method === 0 && compSize !== uncompSize) throw new ImportError(400, `Corrupt stored entry size: ${info.clean}`);
      entries.push({ ...info, method, expectedCrc, uncompSize, dataStart, dataEnd });
    }
    cursor = nextCursor;
  }
  if (cursor !== cdOffset + cdSize) throw new ImportError(400, 'Corrupt ZIP central directory size');
  if (!seenFiles.has('state.json')) throw new ImportError(400, 'Backup ZIP is missing state.json');
  return entries;
}

function decompressEntry(buf, entry, maxBytes) {
  const raw = buf.subarray(entry.dataStart, entry.dataEnd);
  let out;
  if (entry.method === 0) {
    if (raw.length > maxBytes) throw new ImportError(413, 'Backup ZIP exceeds total extracted size limit');
    out = raw;
  } else {
    try {
      out = inflateRawSync(raw, { maxOutputLength: maxBytes });
    } catch (err) {
      if (err?.code === 'ERR_BUFFER_TOO_LARGE') throw new ImportError(413, 'Backup ZIP exceeds extracted size limit');
      throw new ImportError(400, `Corrupt compressed entry: ${entry.clean}`);
    }
  }
  if (out.length !== entry.uncompSize) throw new ImportError(400, `Size mismatch for ZIP entry: ${entry.clean}`);
  if ((crc32(out) >>> 0) !== entry.expectedCrc) throw new ImportError(400, `CRC32 mismatch for ZIP entry: ${entry.clean}`);
  return out;
}

function validateStatePayload(stateBuf) {
  const text = stateBuf.toString('utf8');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new ImportError(400, 'Invalid JSON in state.json'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ImportError(400, 'state.json must be a JSON object');
  }
  if (!Number.isFinite(parsed.savedAt) || !parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
    throw new ImportError(400, 'state.json is missing required OGS state fields');
  }
  if (!parsed.state.sessions || typeof parsed.state.sessions !== 'object') {
    throw new ImportError(400, 'state.json is missing sessions');
  }
  let mutated = false;
  if (hasRealKey(parsed.state?.settings?.keys)) {
    parsed = JSON.parse(sanitizeKeysInText(text, true));
    mutated = true;
  }
  if (sanitizeMcpServers(parsed.state, { revokeConsent: true })) {
    mutated = true;
  }
  return mutated ? Buffer.from(JSON.stringify(parsed), 'utf8') : stateBuf;
}

function validateStagedSqlite(stageDir, sqlitePath) {
  let head;
  try { head = sqliteHead(stageDir); } catch { throw new ImportError(400, 'Corrupt ogs.sqlite in backup ZIP'); }
  if (!head) throw new ImportError(400, 'ogs.sqlite in backup ZIP has no valid state');
  let needsStrip = false;
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const check = db.prepare('PRAGMA quick_check').get();
    if (check?.quick_check !== 'ok') throw new ImportError(400, 'ogs.sqlite failed integrity check');
    const row = db.prepare('SELECT json FROM small WHERE id = 1').get();
    if (row?.json) {
      const small = JSON.parse(row.json);
      if (hasRealKey(small?.settings?.keys) || sanitizeMcpServers(small, { revokeConsent: true })) needsStrip = true;
    }
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw new ImportError(400, 'Corrupt ogs.sqlite contents in backup ZIP');
  } finally {
    db.close();
  }
  const store = createSqliteStore(stageDir);
  try {
    if (!store.read()) throw new ImportError(400, 'ogs.sqlite state could not be read');
  } finally {
    store.close();
  }
  if (needsStrip) stripSqliteKeys(sqlitePath, { revokeMcpConsent: true });
}

async function readZipBody(req, maxZipBytes) {
  const cl = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(cl) && cl > maxZipBytes) throw new ImportError(413, 'Backup ZIP exceeds upload size limit');
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
    total += chunk.length;
    if (total > maxZipBytes) throw new ImportError(413, 'Backup ZIP exceeds upload size limit');
    chunks.push(chunk);
  }
  if (total === 0) throw new ImportError(400, 'Empty request body');
  return Buffer.concat(chunks, total);
}

/**
 * POST /x/store/import: validates & extracts an OGS backup ZIP in a staging dir, backs up current data/,
 * swaps atomically, and rolls back to the backup if activation fails.
 */
export async function handleImport({ req, dir, send, serialState, resetSqlite, SAFE, opts = {} }) {
  const maxZipBytes = opts.maxZipBytes ?? IMPORT_MAX_ZIP_BYTES;
  const maxEntryBytes = opts.maxEntryBytes ?? IMPORT_MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? IMPORT_MAX_TOTAL_BYTES;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = randomUUID().slice(0, 8);
  const stageDir = join(dirname(dir), `.import-stage-${stamp}-${suffix}`);

  try {
    const zipBuf = await readZipBody(req, maxZipBytes);
    const entries = parseAndValidateZip(zipBuf, { ...opts, SAFE, maxEntryBytes, maxTotalBytes });

    await mkdir(stageDir, { recursive: true });
    const realStage = resolve(stageDir);
    const hasSqlite = entries.some((e) => e.clean === 'ogs.sqlite');
    let actualTotal = 0;
    let stateOut = null;
    const restoredFiles = [];

    for (const entry of entries) {
      const remaining = maxTotalBytes - actualTotal;
      const out = decompressEntry(zipBuf, entry, Math.min(maxEntryBytes, remaining));
      actualTotal += out.length;

      if (entry.clean === 'state.json') {
        stateOut = validateStatePayload(out);
        continue;
      }
      if (entry.clean === 'ogs.sqlite') {
        if (out.length < 16 || out.subarray(0, 16).toString('latin1') !== SQLITE_MAGIC) {
          throw new ImportError(400, 'Invalid ogs.sqlite header in backup ZIP');
        }
        const sqlitePath = join(stageDir, 'ogs.sqlite');
        await writeFile(sqlitePath, out, { mode: 0o600 });
        validateStagedSqlite(stageDir, sqlitePath);
        restoredFiles.push('ogs.sqlite');
        continue;
      }
      const dest = resolve(stageDir, entry.ns, entry.file);
      if (!dest.startsWith(`${realStage}${sep}`)) throw new ImportError(400, `Unsafe target path: ${entry.clean}`);
      await mkdir(join(stageDir, entry.ns), { recursive: true });
      await writeFile(dest, out);
      restoredFiles.push(entry.clean);
    }

    if (!stateOut) throw new ImportError(400, 'Backup ZIP is missing state.json');
    if (!hasSqlite) {
      await writeFile(join(stageDir, 'state.json'), stateOut, { mode: 0o600 });
      restoredFiles.push('state.json');
    }

    const backupName = await serialState(async () => {
      resetSqlite?.();
      const hadDir = await stat(dir).then(() => true, () => false);
      let backupDir = null;
      if (hadDir) {
        const keysPath = join(dir, 'keys.json');
        const keysStat = await lstat(keysPath).catch(() => null);
        if (keysStat?.isFile() && !keysStat.isSymbolicLink()) {
          const stagedKeys = join(stageDir, 'keys.json');
          await copyFile(keysPath, stagedKeys);
          await chmod(stagedKeys, 0o600);
        }
        backupDir = join(dirname(dir), `data.bak-${stamp}-${suffix}`);
        await rename(dir, backupDir);
      }
      try {
        if (opts.beforeActivate) await opts.beforeActivate({ dir, stageDir, backupDir });
        await rename(stageDir, dir);
      } catch (err) {
        if (backupDir && !(await stat(dir).then(() => true, () => false))) {
          await rename(backupDir, dir).catch(() => undefined);
        }
        throw err;
      }
      return backupDir ? basename(backupDir) : null;
    });

    return send(200, JSON.stringify({
      ok: true,
      backup: backupName,
      files: restoredFiles.sort(),
      format: hasSqlite ? 'sqlite' : 'state.json',
    }), 'application/json');
  } catch (err) {
    if (err instanceof ImportError) return send(err.status, err.message);
    throw err;
  } finally {
    await rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
