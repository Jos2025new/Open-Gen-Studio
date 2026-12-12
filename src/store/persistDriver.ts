import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { storeHooks } from '../engine/storeBindings';
import { stateDb } from '../lib/idb';
import { holdsWriterLock } from '../lib/writerLock';
import type { Persisted } from './mergePersistedState';
import { fullPassOnHide, persistState } from './persistJson';
import { beginStateSave, failSave, hasPendingSave, markStateDirty, reportSave, saveStatus } from './saveStatus';

// ------------------
// Persistence (IndexedDB, debounced)

let writeTimer: ReturnType<typeof setTimeout> | undefined;
// The debounce restarts with every change; this one does not: a long stream of changes (an agent turn, a job's
// progress) still starts a save every MAX_WRITE_WAIT_MS.
let maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
const MAX_WRITE_WAIT_MS = 2000;
// The latest state to save, held as the (immutable) object and turned into JSON only when the debounced write runs:
// serializing the whole state on every change cost a full pass per update and piled up at the end of an agent turn.
type PendingWrite = { name: string; value: StorageValue<Persisted>; version: number };
let pendingWrite: PendingWrite | null = null;
let lastWrite: PendingWrite | null = null;
let writesRunning: Promise<void> = Promise.resolve();
let wiping = false;

// The write runs when the browser is idle (not mid-stroke), within IDLE_TIMEOUT_MS at the latest. Closing or hiding
// the page still writes at once (flushWrite).
const IDLE_TIMEOUT_MS = 1000;
let idleHandle: number | undefined;
function flushWhenIdle(): void {
  const ric = typeof window !== 'undefined' ? window.requestIdleCallback : undefined;
  if (!ric) { void flushWrite(); return; }
  if (idleHandle === undefined) idleHandle = ric(() => { idleHandle = undefined; writeUnlessPressed(); }, { timeout: IDLE_TIMEOUT_MS });
}

// Idle time also comes between stroke frames and a save cannot be interrupted: while a pointer is pressed the write
// waits for its release, MAX_GESTURE_WAIT_MS at most (a lost pointerup must not stop saving).
export const MAX_GESTURE_WAIT_MS = 10_000;
const pressed = new Set<number>();
let pressedSince = 0;
let gestureTimer: ReturnType<typeof setTimeout> | undefined;
function writeUnlessPressed(): void {
  const waited = Date.now() - pressedSince;
  if (!pressed.size || waited >= MAX_GESTURE_WAIT_MS) { void flushWrite(); return; }
  gestureTimer ??= setTimeout(flushWrite, MAX_GESTURE_WAIT_MS - waited);
}
function released(e: { pointerId?: number; type: string }): void {
  if (e.type === 'blur') pressed.clear();
  else pressed.delete(e.pointerId ?? 0);
  if (pressed.size || gestureTimer === undefined) return;
  clearTimeout(gestureTimer);
  gestureTimer = undefined;
  flushWhenIdle();
}

/**
 * The newest state version whose browser write failed (IndexedDB full or broken): that memory state is not safe
 * anywhere. Only a later version written successfully clears it.
 */
let localFailed: number | null = null;

function flushWrite(): Promise<void> {
  clearTimeout(writeTimer);
  clearTimeout(maxWaitTimer);
  clearTimeout(gestureTimer);
  if (idleHandle !== undefined && typeof window !== 'undefined') window.cancelIdleCallback?.(idleHandle);
  writeTimer = maxWaitTimer = idleHandle = gestureTimer = undefined;
  if (!holdsWriterLock()) pendingWrite = null;
  if (!pendingWrite || wiping) return writesRunning;
  const next = pendingWrite;
  pendingWrite = null;
  lastWrite = next;
  beginStateSave(next.version);
  // Serialize the latest snapshots in the same order as their acknowledgements.
  const operation = (async () => {
    try {
      const result = await stateDb.set(next.name, persistState(next.value));
      // An older revision confirmed late never clears the failure of a newer one.
      if (localFailed != null && next.version >= localFailed) localFailed = null;
      reportSave(next.version, result);
    } catch (err) {
      localFailed = Math.max(localFailed ?? 0, next.version);
      console.error('Could not save state', err);
      failSave('Could not save to browser storage', false, next.version);
    }
  })();
  writesRunning = Promise.all([writesRunning, operation]).then(() => undefined);
  return writesRunning;
}

/**
 * The page hides or closes: what is waiting is saved with a full pass, and with nothing waiting the state saved last
 * is checked against kept texts and saved again if one was stale (persistJson.ts).
 */
export function flushOnHide(): Promise<void> {
  if (fullPassOnHide(pendingWrite ? undefined : lastWrite?.value) && !pendingWrite && lastWrite && holdsWriterLock()) pendingWrite = lastWrite;
  return flushWrite();
}

/**
 * Explicit save: the latest state and every pending raster write must both finish. Throws when the BROWSER copy could
 * not be written (the handover of the writer lock stops on it); a disk that is down does not throw.
 */
export async function saveNow(): Promise<void> {
  if (!pendingWrite && lastWrite && saveStatus.getState().phase === 'error') pendingWrite = lastWrite;
  const state = flushWrite();
  const { flushRaster } = await storeHooks.loadRaster();
  await Promise.all([state, flushRaster()]);
  if (localFailed != null) throw new Error('Could not save to browser storage');
}

export function beginWipe(): void {
  wiping = true;
  pendingWrite = null;
  clearTimeout(writeTimer);
  clearTimeout(maxWaitTimer);
}

export function hasPendingWrite(): boolean {
  return Boolean(pendingWrite);
}

export const idbStorage: PersistStorage<Persisted> = {
  getItem: async (name) => {
    const raw = await stateDb.get(name);
    return raw ? (JSON.parse(raw) as StorageValue<Persisted>) : null;
  },
  setItem: (name, value) => {
    if (wiping || !holdsWriterLock()) return; // no lock: no state of its own to save
    pendingWrite = { name, value, version: markStateDirty() };
    // The global timers, not window's: tests (Node) write state too.
    clearTimeout(writeTimer);
    writeTimer = setTimeout(flushWhenIdle, 350);
    maxWaitTimer ??= setTimeout(flushWhenIdle, MAX_WRITE_WAIT_MS);
  },
  removeItem: (name) => stateDb.del(name),
};

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => {
    if (!pressed.size) pressedSince = Date.now();
    pressed.add(e.pointerId);
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, released as EventListener, true);
  window.addEventListener('pagehide', () => void flushOnHide());
  window.addEventListener('beforeunload', (e) => {
    if (!hasPendingSave()) return;
    void saveNow();
    e.preventDefault();
    e.returnValue = '';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushOnHide();
  });
}
