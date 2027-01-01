// Client diagnostic test point (TP3: window.__OGS_DIAG__() + 1-click snapshot copy).
// Zero secrets, near-zero idle cost, works on Desktop and Android without USB/DevTools.
import { fetchCapabilities, getCapabilities, type RuntimeCapabilities } from './capabilities';
import { getHostBaseUrl, hostFetch } from './hostFetch';

export interface ClientDiagSnapshot {
  capturedAt: string;
  hostBaseUrl: string;
  firstRenderMs: number | null;
  storagePersisted: boolean | null;
  storageEstimate: { usage?: number; quota?: number } | null;
  wasmLoaded: string[];
  userAgent: string;
  capabilities: RuntimeCapabilities;
  hostDiag: Record<string, unknown> | null;
}

declare global {
  interface Window {
    __OGS_DIAG__?: () => Promise<ClientDiagSnapshot>;
  }
}

const loadedWasm = new Set<string>();
let firstRenderMs: number | null = null;
let storagePersisted: boolean | null = null;

export function markWasmLoaded(name: string): void {
  if (name) loadedWasm.add(name);
}

export function markFirstRender(): void {
  if (firstRenderMs === null && typeof performance !== 'undefined') {
    firstRenderMs = Math.round(performance.now());
  }
}

export async function collectDiagnosticsSnapshot(): Promise<ClientDiagSnapshot> {
  const capabilities = await fetchCapabilities().catch(() => getCapabilities());
  const hostDiag = await hostFetch('/x/diag', { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, unknown>>) : null))
    .catch(() => null);

  let storageEstimate: { usage?: number; quota?: number } | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      storageEstimate = { usage: est.usage, quota: est.quota };
    } catch { /* ignore */ }
    if (storagePersisted === null && typeof navigator.storage.persisted === 'function') {
      storagePersisted = await navigator.storage.persisted().catch(() => null);
    }
  }

  return {
    capturedAt: new Date().toISOString(),
    hostBaseUrl: getHostBaseUrl() || '(same-origin)',
    firstRenderMs,
    storagePersisted,
    storageEstimate,
    wasmLoaded: [...loadedWasm].sort(),
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
    capabilities,
    hostDiag,
  };
}

export async function copyDiagnosticsSnapshot(): Promise<boolean> {
  const snap = await collectDiagnosticsSnapshot();
  const text = JSON.stringify(snap, null, 2);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

export function installDiagnostics(): void {
  if (typeof window === 'undefined') return;
  window.__OGS_DIAG__ = collectDiagnosticsSnapshot;
  // Probe capabilities and request persistent IndexedDB storage when no disk SQLite host is present.
  void fetchCapabilities().then((caps) => {
    if (!caps.flags.sqlite && typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().then((ok) => { storagePersisted = ok; }).catch(() => undefined);
    }
  });
}
