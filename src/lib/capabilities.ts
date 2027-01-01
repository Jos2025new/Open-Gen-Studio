// Runtime capability contract (TP1: GET /x/capabilities).
// UI checks granular flags rather than branching on platform names.
import { useSyncExternalStore } from 'react';
import { hostFetch } from './hostFetch';

export interface CapabilityFlags {
  proxy: boolean;
  keys: boolean;
  mediaRelay: boolean;
  sqlite: boolean;
  webResearch: boolean;
  mcpStdio: boolean;
  hostAccounts: boolean;
  colorIo: boolean;
  heavyWasm: boolean;
}

export interface RuntimeCapabilities {
  host: 'node' | 'rust' | 'none';
  platform: string;
  policyHash: string;
  hostReadyMs: number;
  flags: CapabilityFlags;
}

const DEFAULT_CAPABILITIES: RuntimeCapabilities = {
  host: 'none',
  platform: 'web',
  policyHash: '',
  hostReadyMs: 0,
  flags: {
    proxy: false,
    keys: false,
    mediaRelay: false,
    sqlite: false,
    webResearch: false,
    mcpStdio: false,
    hostAccounts: false,
    colorIo: false,
    heavyWasm: true,
  },
};

let current: RuntimeCapabilities = DEFAULT_CAPABILITIES;
let pending: Promise<RuntimeCapabilities> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function getCapabilities(): RuntimeCapabilities {
  return current;
}

export function fetchCapabilities(force = false): Promise<RuntimeCapabilities> {
  if (!force && pending) return pending;
  const req = hostFetch('/x/capabilities', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) {
        if (pending === req) pending = null;
        return DEFAULT_CAPABILITIES;
      }
      const data = (await res.json()) as Partial<RuntimeCapabilities>;
      const next: RuntimeCapabilities = {
        host: data.host === 'node' || data.host === 'rust' ? data.host : 'none',
        platform: typeof data.platform === 'string' ? data.platform : 'unknown',
        policyHash: typeof data.policyHash === 'string' ? data.policyHash : '',
        hostReadyMs: typeof data.hostReadyMs === 'number' ? data.hostReadyMs : 0,
        flags: { ...DEFAULT_CAPABILITIES.flags, ...(data.flags ?? {}) },
      };
      current = next;
      emit();
      return next;
    })
    .catch(() => {
      if (pending === req) pending = null;
      return DEFAULT_CAPABILITIES;
    });
  pending = req;
  return req;
}

export function useCapabilities(): RuntimeCapabilities {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    () => current,
  );
}
