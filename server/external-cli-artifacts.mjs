import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';

export const EXPORT_ID_RE = /^exp_[A-Za-z0-9_-]{8,64}$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;
const DEFAULT_MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const DEFAULT_TTL_MS = 15 * 60 * 1000;

export function sanitizeFilename(raw) {
  let decoded = typeof raw === 'string' ? raw : '';
  try { decoded = decodeURIComponent(decoded); } catch { /* keep raw */ }
  const clean = basename(decoded).replace(/[\r\n\0/\\]+/g, '_').trim();
  return clean.slice(0, 120) || 'export.bin';
}

export function sanitizeMime(raw) {
  const clean = typeof raw === 'string' ? raw.split(';')[0].trim().toLowerCase() : '';
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean) ? clean : 'application/octet-stream';
}

class ArtifactError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createArtifactStore({
  maxArtifactBytes = DEFAULT_MAX_ARTIFACT_BYTES,
  maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
  ttlMs = DEFAULT_TTL_MS,
  namespace = 'exports',
  prefix = 'exp',
  clearOnStart = false,
  reapIntervalMs,
} = {}) {
  let dir;
  let generation = 0;
  let reaper;
  let totalBytes = 0;
  const entries = new Map();
  const activeUploads = new Set();

  function setRoot(root) {
    dir = resolve(root, '.sandbox', namespace);
    if (clearOnStart) rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (reapIntervalMs && !reaper) {
      reaper = setInterval(prune, reapIntervalMs);
      reaper.unref();
    }
  }

  function removeEntry(id) {
    const entry = entries.get(id);
    if (!entry) return;
    entries.delete(id);
    totalBytes = Math.max(0, totalBytes - entry.bytes);
    rmSync(entry.path, { force: true });
  }

  function prune(now = Date.now()) {
    for (const [id, entry] of entries) {
      if (now >= entry.expiresAt) removeEntry(id);
    }
  }

  function evictFor(neededBytes) {
    prune();
    for (const id of [...entries.keys()]) {
      if (totalBytes + neededBytes <= maxTotalBytes) break;
      removeEntry(id);
    }
  }

  async function putStream(req, { filename, mime, expectedSha256 } = {}) {
    if (!dir) throw new ArtifactError(503, 'disconnected', 'Artifact store is not initialized.');
    if (expectedSha256 !== undefined && !SHA256_RE.test(expectedSha256)) {
      req.resume();
      throw new ArtifactError(400, 'invalid', 'Expected a 64-character hex SHA-256 digest.');
    }
    const activeGeneration = generation;
    const id = `${prefix}_${randomBytes(12).toString('base64url')}`;
    const tempPath = resolve(dir, `${id}.tmp.${randomUUID()}`);
    const finalPath = resolve(dir, `${id}.bin`);
    const hash = createHash('sha256');
    const out = createWriteStream(tempPath, { mode: 0o600, flags: 'wx' });
    let bytes = 0;
    let failed = false;
    let writeErr = null;
    let rejectAbort;
    const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
    abortPromise.catch(() => {});
    const triggerAbort = (err) => {
      writeErr ??= err;
      rejectAbort(err);
    };
    const cancelOnClose = () => {
      if (!out.destroyed) out.destroy();
      triggerAbort(new ArtifactError(503, 'disconnected', 'Artifact store closed.'));
    };
    activeUploads.add(cancelOnClose);
    out.on('error', (err) => { triggerAbort(err); });

    const cleanupTemp = async () => {
      if (!out.destroyed) out.destroy();
      if (!out.closed) {
        await new Promise((done) => {
          out.once('close', done);
        });
      }
      rmSync(tempPath, { force: true });
    };

    const iter = req.iterator({ destroyOnReturn: false });
    try {
      while (true) {
        if (writeErr) throw writeErr;
        const step = await Promise.race([iter.next(), abortPromise]);
        if (step.done) break;
        const chunk = step.value;
        if (writeErr) throw writeErr;
        bytes += chunk.length;
        if (bytes > maxArtifactBytes) {
          failed = true;
          await cleanupTemp();
          req.resume();
          throw new ArtifactError(413, 'too_large', `Export artifact exceeds ${maxArtifactBytes} bytes.`);
        }
        hash.update(chunk);
        if (!out.write(chunk)) {
          if (writeErr) throw writeErr;
          await new Promise((done, reject) => {
            const cleanup = () => {
              out.off('drain', onDrain);
              out.off('error', onErr);
              out.off('close', onClose);
            };
            const onDrain = () => { cleanup(); done(); };
            const onErr = (err) => { cleanup(); reject(err); };
            const onClose = () => { cleanup(); reject(writeErr ?? new ArtifactError(503, 'disconnected', 'Artifact stream closed.')); };
            out.once('drain', onDrain);
            out.once('error', onErr);
            out.once('close', onClose);
          });
        }
      }
      if (writeErr) throw writeErr;
      await new Promise((done, reject) => {
        out.end((err) => (err ? reject(err) : done()));
      });
      if (writeErr) throw writeErr;
      if (bytes === 0) {
        failed = true;
        await cleanupTemp();
        throw new ArtifactError(400, 'invalid', 'Export artifact cannot be empty.');
      }
      const sha256 = hash.digest('hex');
      if (generation !== activeGeneration || !dir) throw new ArtifactError(503, 'disconnected', 'Artifact store closed.');
      if (expectedSha256 && sha256 !== expectedSha256.toLowerCase()) {
        failed = true;
        await cleanupTemp();
        throw new ArtifactError(400, 'checksum_mismatch', 'Export artifact SHA-256 did not match.');
      }
      evictFor(bytes);
      renameSync(tempPath, finalPath);
      const expiresAt = Date.now() + ttlMs;
      const entry = {
        id,
        path: finalPath,
        filename: sanitizeFilename(filename),
        mime: sanitizeMime(mime),
        bytes,
        sha256,
        expiresAt,
      };
      entries.set(id, entry);
      totalBytes += bytes;
      return {
        export_id: entry.id,
        filename: entry.filename,
        mime: entry.mime,
        bytes: entry.bytes,
        sha256: entry.sha256,
        expires_at: new Date(entry.expiresAt).toISOString(),
      };
    } catch (error) {
      iter.return?.().catch(() => {});
      if (!failed) await cleanupTemp();
      throw error;
    } finally {
      activeUploads.delete(cancelOnClose);
    }
  }

  function get(id) {
    if (!new RegExp(`^${prefix}_[A-Za-z0-9_-]{8,64}$`).test(id)) return null;
    prune();
    const entry = entries.get(id);
    if (!entry) return null;
    if (!existsSync(entry.path)) {
      removeEntry(id);
      return null;
    }
    // Refresh LRU order.
    entries.delete(id);
    entries.set(id, entry);
    return entry;
  }

  function close() {
    generation++;
    for (const cancel of [...activeUploads]) cancel();
    clearInterval(reaper);
    reaper = undefined;
    for (const id of [...entries.keys()]) removeEntry(id);
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    }
    totalBytes = 0;
  }

  return { setRoot, putStream, get, close };
}

export const UPLOAD_ID_RE = /^upl_[A-Za-z0-9_-]{8,64}$/;
export const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;

export function createUploadStore({ maxUploadBytes = MAX_UPLOAD_BYTES, maxTotalUploadBytes = 512 * 1024 * 1024, uploadTtlMs = 15 * 60 * 1000 } = {}) {
  return createArtifactStore({
    namespace: 'uploads',
    prefix: 'upl',
    clearOnStart: true,
    maxArtifactBytes: Math.min(maxUploadBytes, maxTotalUploadBytes),
    maxTotalBytes: maxTotalUploadBytes,
    ttlMs: uploadTtlMs,
    reapIntervalMs: Math.max(1, Math.min(uploadTtlMs, 60_000)),
  });
}
