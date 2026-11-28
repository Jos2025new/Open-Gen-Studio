import { createArtifactStore } from './external-cli-artifacts.mjs';

export const UPLOAD_ID_RE = /^upl_[A-Za-z0-9_-]{8,64}$/;
export const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;

export function createUploadStore({ maxUploadBytes = MAX_UPLOAD_BYTES, maxTotalUploadBytes = 512 * 1024 * 1024, uploadTtlMs = 15 * 60 * 1000 } = {}) {
  return createArtifactStore({ namespace: 'uploads', prefix: 'upl', clearOnStart: true,
    maxArtifactBytes: Math.min(maxUploadBytes, maxTotalUploadBytes), maxTotalBytes: maxTotalUploadBytes, ttlMs: uploadTtlMs,
    reapIntervalMs: Math.max(1, Math.min(uploadTtlMs, 60_000)) });
}
