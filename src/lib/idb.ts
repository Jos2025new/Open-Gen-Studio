import { clear, createStore, del, get, getMany, set, delMany, keys } from 'idb-keyval';
import { assembleText, splitText, type V2Parts } from '../store/formatV2';
import { disk, diskAvailable, type DiskWriteResult, type KeepVersion } from './disk';
import { guard, setProblem, sha256Hex, type Pending } from './saveGuard';
import { holdsWriterLock } from './writerLock';
import { askSaveWorker, forgetHeld, pageUnloading, resetSaveWorker, saveWorkerBusy, SYNC_LIMIT } from './saveWorker';
import { applyWrite, V2_DB, V2_STORE } from './saveWorkerCore';
import { forgetAssetUrl, loadAssetUrl as loadObjectUrl, replaceAssetUrl } from './assetUrls';
import { clearCatalogCache } from './cacheDb';
import type { StateJson } from '../store/persistJson';
import { recordIndex } from '../../server/sqlite/delta-client.mjs';

/**
 * IndexedDB stores:
 *  - `state`: the persisted app state (one JSON document)
 *  - `blobs`: media bytes for assets and designer raster layers
 * State and blobs are mirrored to disk by the local server when it runs (see ./disk.ts).
 */
const stateStore = createStore('ogs-state', 'kv');
const blobStore = createStore('ogs-blobs', 'kv');

// The saved state is one JSON document; a leading `savedAt` stamp tells which copy (browser or disk) is newer.
const savedAt = (value: string | null | undefined) => Number(/^\{"savedAt":(\d+)/.exec(value ?? '')?.[1] ?? 0);

const COLL_KEYS = new Set(['generations', 'assets', 'library', 'spendLog']);
function canonicalGlobals(text: string): string {
  try {
    const g = JSON.parse(text) as Record<string, unknown>;
    const small = Object.entries(g).filter(([k]) => !COLL_KEYS.has(k));
    return JSON.stringify({
      ...Object.fromEntries(small),
      generations: g.generations ?? {},
      assets: g.assets ?? {},
      library: g.library ?? [],
      spendLog: g.spendLog ?? [],
    });
  } catch {
    return text;
  }
}

/** The same state in two copies: the same globals, order and session texts (the savedAt stamp is not part of it). */
function sameContent(a: V2Parts, b: V2Parts): boolean {
  return (a.globals === b.globals || canonicalGlobals(a.globals) === canonicalGlobals(b.globals))
    && a.order.length === b.order.length
    && a.order.every((id, i) => b.order[i] === id && a.sessions.get(id) === b.sessions.get(id));
}

// Format 2 (ADR 0014): one record per session in its own database. The format-1 keys (`ogs-app` and `ogs-app:b`) are
// never written or deleted; the first load that finds only format 1 copies it whole to `ogs-app:format1-backup-<savedAt>`.
const v2Store = createStore(V2_DB, V2_STORE);
// The session texts this tab last committed to v2Store: a commit writes only the ones that differ.
const committed = new Map<string, string>();

async function readV2(): Promise<V2Parts | null> {
  const manifest = await get<{ savedAt: number; version: number; order: string[] }>('manifest', v2Store);
  if (!manifest) return null;
  const globals = (await get<string>('globals', v2Store)) ?? '{}';
  const texts = await getMany(manifest.order.map((id) => `session:${id}`), v2Store);
  const sessions = new Map<string, string>();
  manifest.order.forEach((id, i) => {
    if (typeof texts[i] === 'string') sessions.set(id, texts[i] as string);
  });
  if (sessions.size !== manifest.order.length) return null; // a missing session: the manifest is not complete
  return { savedAt: manifest.savedAt, version: manifest.version, globals, order: manifest.order, sessions };
}

// Writes to the format-2 database run one at a time, in call order, wherever they run (history 088).
let v2Chain: Promise<unknown> = Promise.resolve();
// Bumped by a commit written at once while the page is leaving: queued older writes are then skipped (it holds them).
let v2Epoch = 0;
// That commit: a skipped write waits for it and fails with it (its content is only safe once that one is written).
let supersedingWrite: Promise<void> = Promise.resolve();
/**
 * The page is hiding or closing, and the browser may end it with its worker: a write still in the worker is taken
 * back (the worker is ended, which aborts it or it was done) and redone here at once, as its queue entry does on null.
 * The order against persistDriver's own listener does not matter: its final commit ends the worker too (writeV2).
 */
export function pageLeaving(): void {
  if (saveWorkerBusy()) resetSaveWorker(false);
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', pageLeaving);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pageLeaving(); });
}
/** Hidden or closing: the browser may end the page, and its worker, at any moment. Writes are done here then. */
const leaving = () => pageUnloading() || (typeof document !== 'undefined' && document.visibilityState === 'hidden');

function writeHere(puts: Array<[string, unknown]>, dels: string[], hold: Array<[string, string]>, drop: string[]): Promise<void> {
  forgetHeld([...hold.map(([sid]) => sid), ...drop]);
  return v2Store('readwrite', (store) => applyWrite(store, puts, dels));
}

/**
 * One atomic write to the format-2 database. A large one (session texts past SYNC_LIMIT) runs in the save worker, so
 * cloning tens of MB for IndexedDB does not block the page; `hold`/`drop` tell the worker which session texts it now
 * has for the disk commit body. No worker, one that crashed, did not answer or could not write: the same write here.
 *
 * `full`: a commit with its pending record, which holds everything older writes would have written (commitV2 diffs
 * against the last COMPLETED commit). While the page is leaving it is written here at once, ahead of the queue; the
 * worker is ended (an older write there is aborted or already done) and the older queued writes are skipped.
 * Resolves true when this write was done, false when a later commit holds it (and was written).
 */
function writeV2(puts: Array<[string, unknown]>, dels: string[] = [], hold: Array<[string, string]> = [], drop: string[] = [], full = false): Promise<boolean> {
  if (full && leaving()) {
    v2Epoch++;
    resetSaveWorker(false);
    const now = writeHere(puts, dels, hold, drop);
    supersedingWrite = now;
    v2Chain = now.catch(() => undefined);
    return now.then(() => true);
  }
  const epoch = v2Epoch;
  const skipped = async () => { await supersedingWrite; return false; };
  const run = v2Chain.then(async () => {
    if (epoch !== v2Epoch) return skipped();
    let size = 0;
    for (const [, value] of puts) if (typeof value === 'string') size += value.length;
    if (size > SYNC_LIMIT && !leaving()) {
      const reply = await askSaveWorker({ kind: 'v2', puts, dels, hold, drop });
      if (reply?.ok) return true;
      // It cannot write there (no IndexedDB in workers, an open or quota error): here, and from now on.
      if (reply?.error) resetSaveWorker(true);
      if (epoch !== v2Epoch) return skipped();
    }
    await writeHere(puts, dels, hold, drop);
    return true;
  });
  v2Chain = run.catch(() => undefined);
  return run;
}
/** The unsent-work record (`pending`, see saveGuard.ts) as one write; undefined removes it. */
const writePending = (p: Pending | undefined) => (p ? writeV2([['pending', p]]) : writeV2([], ['pending']));

/**
 * Publishes a format-2 state atomically: changed and removed sessions, globals and manifest in one transaction.
 * `pend` (the unsent-work record) goes in the SAME transaction: a copy on disk-less storage is never without its record.
 */
async function commitV2(p: V2Parts, pend?: Pending | null): Promise<boolean> {
  const changed: Array<[string, string]> = [];
  for (const [id, text] of p.sessions) if (committed.get(id) !== text) changed.push([`session:${id}`, text]);
  const removed = [...committed.keys()].filter((id) => !p.sessions.has(id)).map((id) => `session:${id}`);
  // One readwrite transaction: a reader sees the old revision or the new one, never a manifest without its sessions.
  const puts: Array<[string, unknown]> = [...changed, ['globals', p.globals], ['manifest', { savedAt: p.savedAt, version: p.version, order: p.order }]];
  const dels = [...removed];
  if (pend) puts.push(['pending', pend]);
  else if (pend === null) dels.push('pending');
  const hold = changed.map(([key]): [string, string] => [key.slice('session:'.length), key]);
  // Skipped (a later commit written at page hide holds it): `committed` already describes that later one.
  if (!(await writeV2(puts, dels, hold, removed.map((key) => key.slice('session:'.length)), !!pend))) return false;
  committed.clear();
  for (const [id, text] of p.sessions) committed.set(id, text);
  return true;
}

/** The disk confirmed (`ok`) or has no server (`browser-only`) revision `rev`, saved at `at`: pending and acked move on. */
async function settle(rev: number, at: number, parts: V2Parts, ok: boolean): Promise<void> {
  if (ok && rev > guard.ackedRev) { guard.acked = new Map(parts.sessions); guard.ackedRev = rev; guard.diskAt = at; }
  const p = guard.pending;
  if (!p) return;
  // A newer local revision written while this one was in flight stays pending, rebased on what the disk now holds.
  const next = p.rev <= rev ? undefined : ok ? { rev: p.rev, baseAt: at } : p;
  if (next === p) return;
  guard.pending = next;
  await writePending(next).catch(() => undefined);
}

/** Format 1 as the browser had it: the text of `ogs-app` or its newer copy `ogs-app:b`, and the disk copy. */
async function readLegacy(key: string): Promise<string | undefined> {
  const [legacy, current] = await Promise.all([get<string>(key, stateStore), get<Blob | string>(`${key}:b`, stateStore)]);
  const text = current instanceof Blob ? await current.text() : current;
  return savedAt(text) >= savedAt(legacy) ? text ?? legacy : legacy;
}

/** Copies format 1 whole before its first format-2 write (once; the original keys stay as they are). */
async function backupLegacy(key: string, legacy: string | undefined): Promise<void> {
  if (!legacy) return;
  const backupKey = `${key}:format1-backup-${savedAt(legacy)}`;
  if (!(await get(backupKey, stateStore))) await set(backupKey, legacy, stateStore);
}

/** Every IndexedDB database the app owns (format 1 state, media, caches, format 2 state). */
export const ALL_DB_NAMES = ['ogs-state', 'ogs-blobs', 'ogs-cache', V2_DB, 'ogs-prompts'] as const;

/**
 * Deletes databases and waits for each request. A blocked delete (another connection is still open, e.g. this page's own
 * idb-keyval handle) stays queued in the browser and runs when the connection closes, before the reloaded page can open it.
 */
export function deleteDatabases(names: readonly string[]): Promise<void> {
  if (!holdsWriterLock()) return Promise.resolve(); // only the tab that holds the writer lock changes storage (writerLock.ts)
  return Promise.all(names.map((name) => new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve(); // best effort: a failed delete must not stop the others or the reload
    req.onblocked = () => resolve();
  }))).then(() => undefined);
}

/**
 * Wipes every local database. The stores are emptied first (deterministic: idb-keyval keeps its connection open, so the
 * delete itself may stay blocked until the page reloads), then the databases are deleted.
 */
export async function wipeLocalDatabases(): Promise<void> {
  if (!holdsWriterLock()) return;
  await v2Chain; // a write still running (here or in the save worker) lands before the stores are emptied
  resetSaveWorker(false);
  await Promise.all([
    clear(stateStore).catch(() => undefined),
    clear(blobStore).catch(() => undefined),
    clearCatalogCache().catch(() => undefined),
    clear(v2Store).catch(() => undefined),
  ]);
  await deleteDatabases(ALL_DB_NAMES);
}

/** Sends the local copy built on disk state `base` (the preserved one, never a new base); a refusal keeps the local copy active. */
async function resend(key: string, local: string, base: number, parts: V2Parts | null): Promise<void> {
  const result = await disk.putState(local, base);
  if (result === 'ok') {
    if (parts) { guard.acked = new Map(parts.sessions); guard.diskAt = savedAt(local); }
    guard.pending = undefined;
    await writePending(undefined).catch(() => undefined);
  } else if (result === 'conflict') await hold(key, local);
  else if (result === 'rejected') setProblem({ reason: 'possible-loss', ...disk.rejection() });
}
/** The disk moved on since the unsent work began: keep both. Nothing is sent and nothing is replaced until the user decides. */
async function hold(key: string, local: string): Promise<void> {
  guard.held = true;
  await set(`${key}:conflict-${Date.now()}`, local, stateStore);
  setProblem({ reason: 'conflict' });
}


// Disk sends of the state, one at a time: each computes its diff and settles its ack before the next one starts.
let sendChain: Promise<void> = Promise.resolve();
// The outcome of the latest disk send, reported for a save that a later commit held (see commitV2).
// Sessions sent (or removed) in failed commits whose server outcome is uncertain until the next 204.
const unconfirmedSessions = new Map<string, string>();

async function sendCommit(key: string, rev: number, at: number, parts: V2Parts, keep: boolean, bypassDiscarding = false): Promise<DiskWriteResult> {
  // The lock is asked again at send time: a tab that lost it while this send waited sends nothing (pending stays, so
  // the next holder resends it from IndexedDB).
  if (!holdsWriterLock()) return 'browser-only';
  // The disk version is being adopted: a send queued before that must not reach the disk.
  if (guard.discarding && !bypassDiscarding) return 'fail';
  if (guard.held) return 'conflict';
  const differs = (id: string) => guard.acked.get(id) !== parts.sessions.get(id)
    || (unconfirmedSessions.has(id) && unconfirmedSessions.get(id) !== parts.sessions.get(id));
  const changed = parts.order.filter(differs).map((id) => [id, parts.sessions.get(id)!] as [string, string]);
  const all = parts.order.map((id) => [id, parts.sessions.get(id)!] as [string, string]);
  const approval = keep ? await approvalFor(parts) : undefined;
  const result = await disk.setCommit({ savedAt: at, version: parts.version, globals: parts.globals, globalsObj: parts.globalsObj, order: parts.order, changed, all, keep: approval });
  if (result === 'ok') {
    unconfirmedSessions.clear();
    await settle(rev, at, parts, true);
    setProblem(null);
  } else if (result === 'browser-only' && holdsWriterLock()) await settle(rev, at, parts, false);
  else if (result === 'rejected') setProblem({ reason: 'possible-loss', ...disk.rejection() });
  else if (result === 'conflict') {
    // The first refusal keeps a dated copy of this tab's state; later saves of the same episode do not pile up copies.
    if (guard.problem?.reason !== 'conflict') {
      await set(`${key}:conflict-${at}`, assembleText(parts), stateStore);
      setProblem({ reason: 'conflict' });
    }
  } else if (result === 'fail') {
    for (const [id, text] of changed) unconfirmedSessions.set(id, text);
    for (const id of guard.acked.keys()) if (!parts.sessions.has(id)) unconfirmedSessions.set(id, '');
  }
  return result;
}

/**
 * "Keep this version": approves EVERY loss the server listed for this exact candidate (each shrinking session by the
 * hashes of the disk text and of the text sent, a large removal of sessions by the hashes of both orders, and a large
 * removal of Library records by the hashes of both lists of ids).
 */
async function approvalFor(parts: V2Parts): Promise<KeepVersion | undefined> {
  const p = guard.problem;
  if (p?.reason !== 'possible-loss') return undefined;
  const losses = p.losses ?? (p.sessionId ? [{ sessionId: p.sessionId, diskHash: p.diskHash }] : []);
  const sessions = [];
  for (const l of losses) {
    const text = parts.sessions.get(l.sessionId);
    if (text == null) continue;
    sessions.push({ sessionId: l.sessionId, diskHash: l.diskHash ?? await sha256Hex(guard.acked.get(l.sessionId) ?? ''), candidateHash: await sha256Hex(text) });
  }
  const total = p.total ? { diskOrderHash: p.total.diskOrderHash, candidateOrderHash: await sha256Hex(JSON.stringify(parts.order)) } : undefined;
  const records: NonNullable<KeepVersion['records']> = [];
  if (p.records?.length) {
    const index = recordIndex(parts.globalsObj ?? JSON.parse(parts.globals));
    for (const { coll, diskHash } of p.records) records.push({ coll, diskHash, candidateHash: await sha256Hex(JSON.stringify([...index[coll].keys()].sort())) });
  }
  return sessions.length || total || records.length ? { sessions, ...(total ? { total } : {}), ...(records.length ? { records } : {}) } : undefined;
}

export const stateDb = {
  /**
   * The state text: format 2 when it exists, else format 1, which is migrated on this load. A disk copy that is newer
   * is adopted (it becomes format 2 too); a newer local copy is pushed to the disk.
   */
  async get(key: string): Promise<string | undefined> {
    if (!holdsWriterLock()) return undefined; // a tab without the lock loads nothing and adopts or pushes nothing
    // Each load (the first one, or taking the lock back) starts clean: nothing of an earlier holding period is kept.
    disk.reset();
    unconfirmedSessions.clear();
    Object.assign(guard, { acked: new Map(), ackedRev: 0, held: false, discarding: false });
    setProblem(null);
    committed.clear();
    const v2 = await readV2();
    const legacy = v2 ? undefined : await readLegacy(key);
    const onDisk = await disk.getState();
    if (v2) for (const [id, text] of v2.sessions) committed.set(id, text);
    const local = v2 ? assembleText(v2) : legacy;
    const pending = await get<Pending>('pending', v2Store).catch(() => undefined);
    guard.pending = pending;
    guard.rev = pending?.rev ?? 0;
    guard.diskAt = savedAt(onDisk);
    const diskParts = (() => { try { return onDisk ? splitText(onDisk) : null; } catch { return null; } })();
    if (diskParts) guard.acked = new Map(diskParts.sessions);
    const localParts = (() => { try { return local ? splitText(local) : null; } catch { return null; } })();
    // The disk is newer and this tab has nothing unsent: adopt it (it becomes format 2 too). Never with unsent work.
    if (onDisk && savedAt(onDisk) > savedAt(local) && !pending) {
      await backupLegacy(key, legacy);
      await commitV2(splitText(onDisk));
      return onDisk;
    }
    if (pending && local && onDisk) {
      if (localParts && diskParts && sameContent(localParts, diskParts)) {
        // The disk already holds this work (the acknowledgement was lost): nothing to resend.
        guard.pending = undefined;
        await writePending(undefined).catch(() => undefined);
      } else if (savedAt(onDisk) === pending.baseAt) await resend(key, local, pending.baseAt, localParts);
      else await hold(key, local);
    } else if (local && onDisk && savedAt(local) > savedAt(onDisk)) {
      await resend(key, local, savedAt(onDisk), localParts);
    } else if (local && !onDisk) await disk.setState(local);
    if (legacy) {
      await backupLegacy(key, legacy);
      await commitV2(splitText(legacy));
    }
    return local ?? undefined;
  },
  /**
   * Saves a state: format 2 locally FIRST and always (even when the disk is stale or refusing), then the disk commit of
   * what the disk has not confirmed. A refusal keeps this copy; nothing is adopted from the disk. `opts.keep` is
   * "Keep this version" for one session (single use: the server also binds it to the disk and candidate hashes).
   */
  async set(key: string, value: string | StateJson, opts: { keep?: boolean } = {}): Promise<DiskWriteResult> {
    // Never 'ok' for a write that went nowhere: while the disk version is adopted, late writes are dropped on purpose.
    if (guard.discarding) return 'fail';
    if (!holdsWriterLock()) return 'browser-only'; // no state of its own to save: the guard of every write path
    const at = Date.now();
    const parts: V2Parts = typeof value === 'string'
      ? { ...splitText(value), savedAt: at }
      : value.v2
        ? { savedAt: at, version: value.v2.version, globals: value.v2.globals, globalsObj: value.v2.globalsObj, order: value.v2.order, sessions: value.v2.sessions }
        : { ...splitText(value.text()), savedAt: at };
    const rev = ++guard.rev;
    // The disk state the unsent work was built on: the oldest one still unsent, else what the disk holds now.
    const pend: Pending = { rev, baseAt: guard.pending?.baseAt ?? guard.diskAt };
    guard.pending = pend;
    // Held by a later commit written at page hide: that one goes to the disk, not this older state after it. All
    // that is true of this one is that the browser holds newer work (the later save reports the disk itself).
    if (!(await commitV2(parts, pend))) return 'browser-only';
    // The disk send waits its turn; what to send is decided THEN, against what the disk confirmed by that time (an
    // earlier send may have been acked meanwhile: going back to an older text must still be sent).
    const turn = sendChain.then(() => sendCommit(key, rev, at, parts, opts.keep === true));
    sendChain = turn.then(() => undefined, () => undefined);
    return turn;
  },
  /**
   * "Revert to the disk version": this tab's state goes to a `:conflict-<at>` copy, then the disk's replaces it as the
   * active copy. The page must reload afterwards (late writes of the old memory state are discarded meanwhile).
   */
  async revertToDisk(key: string, current?: string): Promise<void> {
    if (!holdsWriterLock()) return;
    // The copy of this tab's version comes first (`current`: the memory state, with edits not saved yet): if it cannot be
    // written, nothing is adopted and saving goes on.
    const v2 = current ? null : await readV2();
    const mine = current ?? (v2 ? assembleText(v2) : undefined);
    if (mine) await set(`${key}:conflict-${Date.now()}`, mine, stateStore);
    // From here no send starts (queued ones answer 'fail'); the one in flight ends first, and only then is the disk
    // read, so what is adopted is what the disk holds after it.
    guard.discarding = true;
    try {
      await sendChain;
      const onDisk = await disk.getState();
      if (!onDisk) throw new Error('The disk copy is not available');
      await commitV2(splitText(onDisk), null);
    } catch (err) {
      guard.discarding = false;
      throw err;
    }
    guard.pending = undefined;
  },
  /**
   * "Use this tab (overwrite disk)": serialized on `sendChain` while blocking concurrent `set()` writes (`discarding`)
   * so no autosave can slip in between `disk.reset()` and `disk.getState()`. Captures a fresh snapshot AFTER reading
   * the disk, backs up the overwritten disk state locally, advances `savedAt` monotonically, and syncs blobs on `'ok'`.
   * If the disk server is unreachable (network/5xx), aborts without corrupting `guard` or `pending.baseAt`.
   */
  async forceUseLocal(key: string, getCurrent: () => string | StateJson): Promise<DiskWriteResult> {
    if (!holdsWriterLock()) return 'browser-only';
    guard.discarding = true;
    const turn = sendChain.then(async (): Promise<DiskWriteResult> => {
      try {
        const prevDiskAt = guard.diskAt;
        const prevAcked = new Map(guard.acked);
        const prevPending = guard.pending;
        const prevHeld = guard.held;
        const prevProblem = guard.problem;
        const prevDisk = disk.snapshot();
        const rollback = () => {
          disk.restore(prevDisk);
          Object.assign(guard, { acked: prevAcked, held: prevHeld, pending: prevPending, diskAt: prevDiskAt });
          setProblem(prevProblem);
        };

        disk.reset();
        const fetched = await disk.fetchStateStrict();
        if (!fetched.ok) {
          // Server unreachable or returned 5xx: abort cleanly without mutating guard, disk stale flag, or pending.baseAt.
          rollback();
          return 'fail';
        }
        const onDisk = fetched.text;

        const diskParts = (() => { try { return onDisk ? splitText(onDisk) : null; } catch { return null; } })();
        const diskAtNow = savedAt(onDisk);
        const at = Math.max(Date.now(), diskAtNow + 1);
        if (onDisk) {
          // Persistence contract: never overwrite disk state if its safety backup copy fails to write.
          const backupPrefix = `${key}:overwritten-disk-`;
          try {
            await set(`${backupPrefix}${at}`, onDisk, stateStore);
          } catch {
            rollback();
            return 'fail';
          }
          void keys(stateStore).then((all) => {
            const old = all.filter((k): k is string => typeof k === 'string' && k.startsWith(backupPrefix)).sort().slice(0, -3);
            if (old.length) return delMany(old, stateStore);
          }).catch(() => undefined);
        }

        unconfirmedSessions.clear();
        Object.assign(guard, {
          acked: diskParts ? new Map(diskParts.sessions) : new Map(),
          ackedRev: 0,
          held: false,
          pending: undefined,
          diskAt: diskAtNow,
        });
        setProblem(null);

        const current = getCurrent();
        const parts: V2Parts = typeof current === 'string'
          ? { ...splitText(current), savedAt: at }
          : current.v2
            ? { savedAt: at, version: current.v2.version, globals: current.v2.globals, globalsObj: current.v2.globalsObj, order: current.v2.order, sessions: current.v2.sessions }
            : { ...splitText(current.text()), savedAt: at };
        const rev = ++guard.rev;
        const pend: Pending = { rev, baseAt: diskAtNow };
        guard.pending = pend;
        // Do NOT clear `committed` or pre-clear `pending`: `commitV2` updates IDB atomically in one transaction.
        if (!(await commitV2(parts, pend))) {
          rollback();
          return 'fail';
        }
        const res = await sendCommit(key, rev, at, parts, false, true);
        if (res === 'ok') {
          void syncBlobsToDisk().catch(() => undefined);
        } else if (res === 'fail' || res === 'rejected') {
          rollback();
          await writePending(prevPending).catch(() => undefined);
        }
        return res;
      } finally {
        guard.discarding = false;
      }
    });
    sendChain = turn.then(() => undefined, () => undefined);
    return turn;
  },
  del: async (key: string) => { if (holdsWriterLock()) await del(`${key}:b`, stateStore); },
};

/** The browser copy was written; only the disk copy is missing (a handover may go on: IndexedDB holds the bytes). */
export class DiskPendingError extends Error { readonly diskOnly = true; }

export const blobDb = {
  async hasLocal(key: string): Promise<boolean> {
    return Boolean(await get<Blob>(key, blobStore));
  },
  /** Browser copy first; a blob only on disk (cleared browser) is read from there and cached again. */
  async get(key: string): Promise<Blob | undefined> {
    const local = await get<Blob>(key, blobStore);
    if (local) return local;
    const onDisk = await disk.getBlob(key);
    if (onDisk && holdsWriterLock()) await set(key, onDisk, blobStore).catch(() => undefined);
    return onDisk;
  },
  async set(key: string, value: Blob): Promise<void> {
    if (!holdsWriterLock()) return;
    const receipt = disk.setBlob(key, value);
    await set(key, value, blobStore);
    const result = await receipt;
    if (result === 'fail' || result === 'conflict') throw new DiskPendingError(result === 'conflict' ? 'Another tab saved newer work' : 'Disk copy pending');
  },
  async del(key: string): Promise<void> {
    if (!holdsWriterLock()) return;
    disk.delBlobs([key]);
    await del(key, blobStore);
  },
  async delMany(list: string[]): Promise<void> {
    if (!holdsWriterLock()) return;
    disk.delBlobs(list);
    await delMany(list, blobStore);
  },
};

/** Copy to disk the blobs saved before the disk copy existed (or while the server was down). Best effort. */
export async function syncBlobsToDisk(): Promise<void> {
  if (!holdsWriterLock()) return;
  if (!(await diskAvailable())) return;
  const onDisk = new Set(await disk.listBlobs());
  for (const key of await keys(blobStore).catch(() => [])) {
    if (typeof key !== 'string' || onDisk.has(key)) continue;
    const blob = await get<Blob>(key, blobStore);
    // One at a time: a first sync can be hundreds of images and videos.
    if (blob) await disk.setBlob(key, blob);
  }
}

export function assetBlobKey(assetId: string): string {
  return `asset:${assetId}`;
}

export async function putAssetBlob(assetId: string, blob: Blob): Promise<string> {
  await blobDb.set(assetBlobKey(assetId), blob);
  return replaceAssetUrl(assetId, blob);
}

export async function getAssetBlob(assetId: string): Promise<Blob | undefined> {
  return blobDb.get(assetBlobKey(assetId));
}

export { peekAssetUrl } from './assetUrls';

export function loadAssetUrl(assetId: string): Promise<string | null> {
  return loadObjectUrl(assetId, () => blobDb.get(assetBlobKey(assetId)));
}

export async function deleteAssetBlobs(assetIds: string[]): Promise<void> {
  for (const id of assetIds) forgetAssetUrl(id);
  if (assetIds.length) await blobDb.delMany(assetIds.map(assetBlobKey));
}
