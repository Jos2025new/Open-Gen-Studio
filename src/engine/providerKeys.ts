import { isKeyMarker, KEY_MARKER } from '../lib/providerFetch';
import { LOCAL_WRITE } from '../lib/disk';
import { hostFetch } from '../lib/hostFetch';
import { setSettings, useStore } from '../store/store';
import type { KeyProviderId } from './types';
import { useSyncExternalStore } from 'react';

/**
 * API keys live outside the page (server/keys.js: system keyring, or data/keys.json with a warning). The store keeps a
 * marker (`ogs:****1234`) per provider: enough to know a key exists and show its last 4 characters.
 */
const PROVIDERS: KeyProviderId[] = ['openrouter', 'fal', 'nanogpt', 'atlas', 'nvidia'];
let warning = '';
let keyOpGen = 0;
const listeners = new Set<() => void>();
const setWarning = (w: string) => { if (w !== warning) { warning = w; listeners.forEach((l) => l()); } };
/** The notice to show in Settings (empty when the keys are in the system keyring). */
export function useKeyWarning(): string {
  return useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => warning);
}

const setKey = (p: KeyProviderId, v: string, source?: 'env' | 'keyring' | 'oauth') =>
  setSettings((s) => ({
    keys: { ...s.keys, [p]: v },
    keySources: { ...s.keySources, [p]: v ? (source ?? 'keyring') : undefined },
  }));

/** Saves (or, empty, removes) a key. Without the local server the key stays in the page as before, with a warning. */
export async function saveKey(p: KeyProviderId, value: string, opts?: { source?: 'keyring' | 'oauth' }): Promise<void> {
  const v = value.trim();
  const source = opts?.source ?? 'keyring';
  try {
    if (!v) {
      const r = await hostFetch(`/x/store/keys/${p}`, { method: 'DELETE', headers: LOCAL_WRITE });
      if (!r.ok) throw new Error('delete');
      return setKey(p, '');
    }
    const r = await hostFetch(`/x/store/keys/${p}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE }, body: JSON.stringify({ key: v }) });
    if (!r.ok) throw new Error('put');
    const j = (await r.json()) as { mask: string; warning?: string };
    setKey(p, j.mask, source);
    setWarning(j.warning ?? '');
  } catch {
    setKey(p, v, source);
    if (v) setWarning('The local server did not take the key: it stays in this browser (not in the system keyring).');
  }
}

/** At start: real keys still in the page go to the server, and the page shows the server's truth (marker or nothing). */
export async function syncKeys(): Promise<void> {
  const startGen = keyOpGen;
  let server: { providers: Record<string, { set: boolean; last4?: string }>; warning?: string };
  try {
    const r = await hostFetch('/x/store/keys', { cache: 'no-store' });
    if (!r.ok) return;
    server = await r.json();
  } catch { return; }
  if (startGen !== keyOpGen) return;
  setWarning(server.warning ?? '');
  const next = { ...useStore.getState().settings.keys };
  for (const p of PROVIDERS) {
    const v = next[p];
    if (v && !isKeyMarker(v)) {
      const r = await hostFetch(`/x/store/keys/${p}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE }, body: JSON.stringify({ key: v }) }).catch(() => null);
      if (r?.ok) next[p] = ((await r.json()) as { mask: string }).mask;
    } else if (server.providers[p]?.set) next[p] = `${KEY_MARKER}****${server.providers[p].last4 ?? ''}`;
    else if (isKeyMarker(v)) next[p] = '';
  }
  const cur = useStore.getState().settings.keys;
  if (PROVIDERS.some((p) => next[p] !== cur[p])) setSettings((s) => ({ keys: { ...s.keys, ...Object.fromEntries(PROVIDERS.filter((p) => next[p] !== cur[p]).map((p) => [p, next[p]])) } }));
}

let started = false;
/** Runs the sync once the saved state is loaded (the store flag `hydrated`). */
export function startKeySync(): void {
  if (started) return;
  started = true;
  if (useStore.getState().hydrated) return void syncKeys();
  const off = useStore.subscribe((s) => { if (s.hydrated) { off(); void syncKeys(); } });
}

export interface EnvKeyCandidate {
  provider: KeyProviderId;
  envVar: string;
  last4: string;
  alreadySaved: boolean;
  sameAsSaved: boolean;
}

/** Probes allow-listed local environment variables without ever receiving secret values. */
export async function probeEnvKeys(): Promise<{ ok: boolean; detected: EnvKeyCandidate[] }> {
  try {
    const r = await hostFetch('/x/store/keys/env/probe', { method: 'POST', headers: LOCAL_WRITE, cache: 'no-store' });
    if (!r.ok) return { ok: false, detected: [] };
    const data = (await r.json()) as { detected?: EnvKeyCandidate[] };
    const detected = Array.isArray(data.detected)
      ? data.detected.filter((d) => PROVIDERS.includes(d.provider))
      : [];
    return { ok: true, detected };
  } catch {
    return { ok: false, detected: [] };
  }
}

/** Imports selected (or all new) environment keys into the server keyring and updates local masked markers. */
export async function importEnvKeys(providers?: KeyProviderId[]): Promise<{
  ok: boolean;
  imported: Array<{ provider: KeyProviderId; envVar: string; mask: string; where?: 'keyring' | 'file' }>;
}> {
  keyOpGen++;
  try {
    const r = await hostFetch('/x/store/keys/env/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
      body: JSON.stringify(providers ? { providers } : {}),
    });
    if (!r.ok) return { ok: false, imported: [] };
    const data = (await r.json()) as {
      imported?: Array<{ provider: KeyProviderId; envVar: string; mask: string; where?: 'keyring' | 'file' }>;
      warning?: string;
    };
    setWarning(data.warning ?? '');
    const imported = Array.isArray(data.imported)
      ? data.imported.filter((item) => PROVIDERS.includes(item.provider))
      : [];
    if (imported.length > 0) {
      keyOpGen++;
      setSettings((s) => ({
        keys: {
          ...s.keys,
          ...Object.fromEntries(imported.map((item) => [item.provider, item.mask])),
        },
        keySources: {
          ...s.keySources,
          ...Object.fromEntries(imported.map((item) => [item.provider, 'env' as const])),
        },
      }));
    }
    return { ok: true, imported };
  } catch {
    return { ok: false, imported: [] };
  }
}
