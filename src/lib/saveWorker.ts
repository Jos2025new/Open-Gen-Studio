/*
 * The main-thread side of the save worker (history 088). Every caller has its own way to do the same work here:
 * `null` means the worker is not there (no Worker in tests, construction failed) or is gone (crashed, did not answer
 * in time), and the caller then does the work on this thread, as before 088.
 */
import type { SaveReply, SaveRequest, SessionText } from './saveWorkerCore';

/** Session text (characters) up to which saves stay on this thread: copying them to a worker costs more than it saves. */
export const SYNC_LIMIT = 200_000;
/** A worker that does not answer in time is dropped (terminate aborts its transaction); the caller redoes the work. */
const TIMEOUT_MS = 15_000;

type Waiting = { resolve: (reply: SaveReply | null) => void; timer: ReturnType<typeof setTimeout> };
type Ask = SaveRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, Waiting>();
/** The session texts the worker holds (sent in its v2 writes): a commit body names them instead of sending them. */
export const heldTexts = new Map<string, string>();

function finish(id: number, reply: SaveReply | null): void {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  clearTimeout(w.timer);
  w.resolve(reply);
}

/**
 * Ends the worker: what it was doing is aborted (or already done), callers waiting on it get null. `forGood`: it
 * cannot do its job (an IndexedDB error, a timeout) and saves stay on this thread until the page reloads.
 */
export function resetSaveWorker(forGood: boolean): void {
  if (forGood) broken = true;
  worker?.terminate();
  worker = null;
  heldTexts.clear();
  for (const id of [...waiting.keys()]) finish(id, null);
}

function getWorker(): Worker | null {
  if (worker || broken || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./save.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    broken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<SaveReply>) => finish(data.id, data);
  worker.onerror = worker.onmessageerror = () => resetSaveWorker(true);
  return worker;
}

/** Sends one request; resolves with the reply, or null when there is no worker or it is gone. */
export function askSaveWorker(msg: Ask): Promise<SaveReply | null> {
  const target = getWorker();
  if (!target) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, { resolve, timer: setTimeout(() => resetSaveWorker(true), TIMEOUT_MS) });
    try {
      target.postMessage({ ...msg, id });
    } catch {
      finish(id, null);
      return;
    }
    if (msg.kind === 'v2') {
      const byKey = new Map(msg.puts);
      for (const [sid, key] of msg.hold) {
        const text = byKey.get(key);
        if (typeof text === 'string') heldTexts.set(sid, text);
      }
      for (const sid of msg.drop) heldTexts.delete(sid);
    }
  });
}

/** The worker is working on something (a write or a body). */
export const saveWorkerBusy = (): boolean => waiting.size > 0;

/** Session texts written here, or removed: the worker's copies are stale and are let go (they can be tens of MB). */
export function forgetHeld(ids: string[]): void {
  const gone = ids.filter((id) => heldTexts.delete(id));
  if (!gone.length || !worker) return;
  try { worker.postMessage({ id: 0, kind: 'forget', drop: gone }); } catch { /* the worker's copy only costs memory */ }
}

export type { SessionText };
