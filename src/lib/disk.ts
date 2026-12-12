/*
 * Disk copy of saved state and media, kept by the local dev/preview server (`/x/store`, see server/local-store.js).
 * The app has no backend: when it is served without that server the copy is simply off and IndexedDB is the only store.
 */

import { holdsWriterLock } from './writerLock';
import { buildCommitBody, bytesBelow, type SessionText } from './commitBody';
import { createDeltaClient, type RecordColl } from '../../server/sqlite/delta-client.mjs';

// Every function here that writes (PUT, DELETE, POST) first asks holdsWriterLock(): only the active tab changes the disk.
let available: Promise<boolean> | null = null;
let unavailable = false;
/** 'conflict': another tab saved first (this tab goes stale). 'rejected': the server kept a shrinking save aside (possible-loss); not stale. */
export type DiskWriteResult = 'ok' | 'conflict' | 'rejected' | 'fail' | 'browser-only';
/** The body of a possible-loss 409 (see server/local-store.js `conflictBody`). */
export interface Loss { sessionId: string; diskHash?: string }
/** A Library collection that would lose most of its records (save-guard.js); diskHash covers the ids on disk. */
export interface RecordLoss { coll: RecordColl; lost?: number; diskHash: string }
/** `losses`: every shrinking session of the refused commit; `total`: the commit removes most sessions (hash of the disk order). */
export interface Rejection { sessionId?: string; rejectedFile?: string; diskHash?: string; savedAt?: number; losses?: Loss[]; total?: { diskOrderHash: string }; records?: RecordLoss[] }
/**
 * "Keep this version" (ADR 0022): approves every loss of one exact commit, each bound to the disk text and the text sent by
 * hash (sessions), and a large removal bound to both session orders by hash (total).
 */
export interface KeepVersion { sessions: Array<{ sessionId: string; diskHash: string; candidateHash: string }>; total?: { diskOrderHash: string; candidateOrderHash: string }; records?: Array<{ coll: RecordColl; diskHash: string; candidateHash: string }> }

/** True when the local store answers. A static host's SPA fallback returns HTML, not "ok", so it counts as absent. */
/**
 * Sent with every write to the local server. A page on another site cannot add it without the browser asking the
 * server first, and the dev server refuses that for other origins: a write from elsewhere never reaches the disk.
 */
export const LOCAL_WRITE = {
  'X-OGS': '1',
  // Evaluate at each write, including saves queued before webdriver was detected.
  get 'X-OGS-Automated'() {
    return typeof navigator !== 'undefined' && navigator.webdriver === true ? '1' : '0';
  },
} as const;

export function diskAvailable(): Promise<boolean> {
  available ??= fetch('/x/store/ping', { cache: 'no-store' })
    .then(async (r) => { unavailable = !r.ok && r.status !== 404; return r.ok && (await r.text()) === 'ok'; })
    .catch(() => { unavailable = true; return false; })
    .then((ok) => { if (unavailable) available = null; return ok; });
  return available;
}

/**
 * True from `pagehide` on: a reload or close aborts the requests still in flight (the browser rejects them with
 * "Failed to fetch"). Nothing is lost then: the browser copy is written first, and an aborted commit stays unconfirmed
 * and is sent again, with its `retryOf`, by the next load. Only that abort goes unreported; a real failure still warns.
 */
let unloading = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { unloading = true; });
  window.addEventListener('pageshow', () => { unloading = false; });
}
/** Only a request the network aborted (fetch's TypeError) is quiet while the page unloads; anything else always warns. */
const report = (what: string) => (err: unknown) => {
  if (unloading && err instanceof TypeError) return;
  console.warn(`Disk copy: could not ${what}`, err);
};
/** A response from the server that says no is a real failure, whether or not the page is unloading. */
const reportHttp = (what: string, res: Response) => console.warn(`Disk copy: could not ${what}`, `HTTP ${res.status}`);

// State writes are serialized and coalesced: only the newest pending value is sent, never out of order.
let stateChain: Promise<void> = Promise.resolve();
let commitChain: Promise<void> = Promise.resolve();
let latestState: string | StateBody | null = null;
let receipts: Array<(result: DiskWriteResult) => void> = [];
// The disk state this tab works from (its savedAt): each write says so, and the server refuses it when another tab
// saved in between, instead of letting an older copy overwrite newer work.
let baseAt = 0;
let stale = false;
let onStale: (() => void) | null = null;
let lastRejection: Rejection | null = null;
let deltaClient = createDeltaClient();
let unconfirmedCommits: string[] = [];
// The last commit whose outcome is unknown, by its parts: the same head, keep and session texts is the same commit.
type Attempt = { head: string; keep: string; list: SessionText[]; commitId: string };
let lastAttempt: (Attempt & { savedAt: number }) | null = null;
const sameList = (a: SessionText[], b: SessionText[]) => a.length === b.length && a.every(([id, text], i) => b[i][0] === id && b[i][1] === text);
const newCommitId = () => (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
function clearUnconfirmed(): void {
  unconfirmedCommits = [];
  lastAttempt = null;
}

function seedDeltaFromText(text: string): void {
  try {
    const obj = JSON.parse(text) as { state?: Record<string, unknown> };
    if (!obj?.state || typeof obj.state !== 'object') return;
    const { sessions, ...globals } = obj.state;
    const sessionOrder = sessions && typeof sessions === 'object' && !Array.isArray(sessions) ? Object.keys(sessions) : [];
    deltaClient = createDeltaClient();
    deltaClient.diff(globals, sessionOrder, sessionOrder);
    deltaClient.ack();
  } catch {
    /* ignore malformed text */
  }
}
/** Why a 409 was sent: 'rejected' for a possible-loss (kept in `lastRejection`), else 'conflict' (also a 409 with no reason). */
async function refusal(res: Response): Promise<'conflict' | 'rejected'> {
  const body = await (async () => JSON.parse(await res.text()) as Rejection & { reason?: string })().catch(() => null);
  if (body?.reason !== 'possible-loss') return 'conflict';
  lastRejection = { sessionId: body.sessionId, rejectedFile: body.rejectedFile, diskHash: body.diskHash, savedAt: body.savedAt, losses: body.losses, total: body.total, records: body.records };
  return 'rejected';
}
const savedAtOf = (v: string | null) => Number(/^\{"savedAt":(\d+)/.exec(v ?? '')?.[1] ?? 0);
/** `{"savedAt":N,…}` → `{"savedAt":N,"baseAt":B,…}` (any baseAt already there is replaced). */
/** A stamped state sent as a Blob: `open` replaces its opening `{` (see persistJson.ts). */
export interface StateBody { savedAt: number; blob(open: string): Blob }
const withBase = (v: string, base: number) => v.replace(/^\{"savedAt":(\d+),("baseAt":\d+,)?/, `{"savedAt":$1,"baseAt":${base},`);

export const disk = {
  async getState(): Promise<string | null> {
    if (!(await diskAvailable())) return null;
    const res = await fetch('/x/store/state', { cache: 'no-store' }).catch(() => null);
    const text = res?.ok ? await res.text() : '';
    baseAt = savedAtOf(text);
    clearUnconfirmed();
    if (text) seedDeltaFromText(text);
    else deltaClient = createDeltaClient();
    return text || null;
  },

  /**
   * One write that says it was built on the disk state `base`; 'conflict' when the disk holds another one.
   * Used at load time for a browser copy newer than the disk's.
   */
  async putState(value: string, base: number): Promise<'ok' | 'conflict' | 'rejected' | 'fail'> {
    if (!holdsWriterLock() || !(await diskAvailable())) return 'fail';
    const body = withBase(value, base);
    const res = await fetch('/x/store/state', { method: 'PUT', body, headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE } }).catch(() => null);
    if (res?.status === 409) return refusal(res);
    if (!res?.ok) return 'fail';
    baseAt = savedAtOf(body);
    clearUnconfirmed();
    seedDeltaFromText(value);
    return 'ok';
  },

  /**
   * A fresh start with the disk when this tab takes the lock again: the conflict of an earlier holding period is not
   * carried over (stateDb.get then rebuilds acked, revisions and base from the copies as they are now).
   */
  reset(): void {
    stale = false;
    lastRejection = null;
    available = null;
    deltaClient = createDeltaClient();
    clearUnconfirmed();
  },

  /** True once another tab saved newer work: this tab stops sending to the disk (it keeps saving in the browser). */
  isStale: () => stale,

  /** The details of the last possible-loss refusal (result 'rejected'). */
  rejection: (): Rejection | null => lastRejection,

  /** Called once when the disk refuses this tab's state because another tab saved after it loaded. */
  onStateConflict(cb: () => void): void {
    onStale = cb;
  },

  /**
   * Format-2 / SQLite delta commit (ADR 0014 + Phase 3): sends only changed records (`delta` with fractional index)
   * and changed sessions. A stale baseAt is refused (409) and stops further disk writes; a network abort leaves
   * `deltaClient` unacked so the next send resends idempotently.
   */
  setCommit(c: { savedAt: number; version: number; globals: string; globalsObj?: Record<string, unknown>; order: string[]; changed: Array<[string, string]>; all?: Array<[string, string]>; keep?: KeepVersion }): Promise<DiskWriteResult> {
    if (!holdsWriterLock()) return Promise.resolve('browser-only');
    if (stale) return Promise.resolve('conflict');
    const build = async (list: SessionText[], full = false): Promise<(Attempt & { body: string | Blob }) | null> => {
      if (full) deltaClient = createDeltaClient();
      const parsed = c.globalsObj ?? (JSON.parse(c.globals) as Record<string, unknown>);
      const upSessionKeys = Object.keys(Object.fromEntries(list.map(([id]) => [id, true])));
      const delta = deltaClient.diff(parsed, c.order, upSessionKeys);
      const head = `{"savedAt":${c.savedAt},"baseAt":${baseAt},"version":${c.version},"delta":${JSON.stringify(delta)}${full ? `,"order":${JSON.stringify(c.order)}` : ''},"sessions":{`;
      const keep = c.keep ? `,"keep":${JSON.stringify(c.keep)}` : '';
      const sameRetry = !full && lastAttempt && lastAttempt.savedAt === c.savedAt && lastAttempt.head === head && lastAttempt.keep === keep && sameList(lastAttempt.list, list);
      const commitId = sameRetry ? lastAttempt!.commitId : newCommitId();
      const retryOf = sameRetry ? unconfirmedCommits.filter((id) => id !== commitId) : unconfirmedCommits;
      const tail = `}${keep},"commitId":${JSON.stringify(commitId)}${retryOf.length ? `,"retryOf":${JSON.stringify(retryOf)}` : ''}}`;
      // Large sessions are escaped and encoded off the main thread (commitBody.ts); the bytes are the same.
      const body = await buildCommitBody(head, list, tail);
      // Building may have waited for the worker: the lock and a conflict are asked again right before sending (null).
      if (!holdsWriterLock() || stale) return null;
      return { head, keep, list, commitId, body };
    };
    const send = (built: { body: string | Blob }) => fetch('/x/store/v2/commit', {
      method: 'PUT', body: built.body, keepalive: bytesBelow(built.body, 60_000), headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE },
    });
    const receipt = new Promise<DiskWriteResult>((resolve) => { commitChain = commitChain.then(async () => {
      let result: DiskWriteResult = 'fail';
      let attempt: Attempt | null = null;
      try {
        if (stale) result = 'conflict';
        else if (!(await diskAvailable())) result = unavailable ? 'fail' : 'browser-only';
        // Asked again at send time: the lock may have been handed over while this commit waited in the chain.
        else if (!holdsWriterLock()) result = 'browser-only';
        else {
          let built = await build(c.changed);
          let res = built && await send(attempt = built);
          // The disk has no copy of an unchanged session yet (the state is still format 1): one retry with every session and full delta.
          if (res?.status === 400 && c.all) {
            const reason = await res.clone().text();
            if (reason.startsWith('missing session') || reason.includes('delta.full') || reason.includes('missing order anchor')) {
              built = await build(c.all, true);
              res = built && await send(attempt = built);
            }
          }
          if (!res || !attempt) result = stale ? 'conflict' : 'browser-only';
          else if (res.status === 409) {
            result = await refusal(res);
            if (result === 'conflict') { stale = true; onStale?.(); }
          } else if (res.ok) {
            baseAt = c.savedAt;
            deltaClient.ack();
            clearUnconfirmed();
            result = 'ok';
          } else if (res.status !== 400) {
            reportHttp('save state', res);
            if (!unconfirmedCommits.includes(attempt.commitId)) {
              unconfirmedCommits.push(attempt.commitId);
              if (unconfirmedCommits.length > 64) unconfirmedCommits.shift();
            }
            lastAttempt = { savedAt: c.savedAt, head: attempt.head, keep: attempt.keep, list: attempt.list, commitId: attempt.commitId };
            deltaClient.markUnconfirmed();
          }
        }
      } catch (err) {
        if (attempt) {
          if (!unconfirmedCommits.includes(attempt.commitId)) {
            unconfirmedCommits.push(attempt.commitId);
            if (unconfirmedCommits.length > 64) unconfirmedCommits.shift();
          }
          lastAttempt = { savedAt: c.savedAt, head: attempt.head, keep: attempt.keep, list: attempt.list, commitId: attempt.commitId };
          deltaClient.markUnconfirmed();
        }
        report('save state')(err);
      }
      resolve(result);
    }); });
    return receipt;
  },

  setState(value: string | StateBody): Promise<DiskWriteResult> {
    if (!holdsWriterLock()) return Promise.resolve('browser-only');
    if (stale) return Promise.resolve('conflict');
    latestState = value;
    const receipt = new Promise<DiskWriteResult>((resolve) => receipts.push(resolve));
    stateChain = stateChain.then(async () => {
      if (latestState == null) return;
      const next = latestState, waiters = receipts;
      latestState = null;
      receipts = [];
      let result: DiskWriteResult = 'fail';
      try {
        if (stale) result = 'conflict';
        else if (!(await diskAvailable())) result = unavailable ? 'fail' : 'browser-only';
        else if (!holdsWriterLock()) result = 'browser-only';
        else {
          const [body, at] = typeof next === 'string'
            ? [savedAtOf(next) ? withBase(next, baseAt) : next, savedAtOf(next)]
            : [next.blob(`{"savedAt":${next.savedAt},"baseAt":${baseAt},`), next.savedAt];
          const res = await fetch('/x/store/state', { method: 'PUT', body, keepalive: bytesBelow(body, 60_000), headers: { 'Content-Type': 'application/json', ...LOCAL_WRITE } });
          if (res.status === 409) {
            result = await refusal(res);
            if (result === 'conflict') { stale = true; onStale?.(); }
          } else if (res.ok) {
            baseAt = at;
            clearUnconfirmed();
            if (typeof next === 'string') seedDeltaFromText(next);
            result = 'ok';
          } else reportHttp('save state', res);
        }
      } catch (err) { report('save state')(err); }
      waiters.forEach((resolve) => resolve(result));
    });
    return receipt;
  },

  async getBlob(key: string): Promise<Blob | undefined> {
    if (!(await diskAvailable())) return undefined;
    const res = await fetch(`/x/store/blob/${encodeURIComponent(key)}`, { cache: 'no-store' }).catch(() => null);
    return res?.ok ? res.blob() : undefined;
  },

  /** Resolves when written (callers that do not need to wait use `void`). */
  async setBlob(key: string, blob: Blob): Promise<DiskWriteResult> {
    if (!holdsWriterLock()) return 'browser-only';
    if (stale) return 'conflict';
    if (!(await diskAvailable())) return unavailable ? 'fail' : 'browser-only';
    if (!holdsWriterLock()) return 'browser-only';
    try {
      const res = await fetch(`/x/store/blob/${encodeURIComponent(key)}`, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream', ...LOCAL_WRITE } });
      if (res.status === 409) { stale = true; onStale?.(); return 'conflict'; }
      return res.ok ? 'ok' : 'fail';
    } catch (err) { report(`save ${key}`)(err); return 'fail'; }
  },

  delBlobs(keys: string[]): void {
    if (!holdsWriterLock()) return;
    void diskAvailable().then((ok) => {
      if (ok) for (const k of keys) fetch(`/x/store/blob/${encodeURIComponent(k)}`, { method: 'DELETE', headers: LOCAL_WRITE }).catch(report(`delete ${k}`));
    });
  },

  async listBlobs(): Promise<string[]> {
    if (!(await diskAvailable())) return [];
    const res = await fetch('/x/store/blobs', { cache: 'no-store' }).catch(() => null);
    return res?.ok ? ((await res.json()) as string[]) : [];
  },

  /** Move the disk copy aside (data.bak-<date>) so a wipe does not come back on reload. */
  async wipe(): Promise<void> {
    if (holdsWriterLock() && (await diskAvailable())) await fetch('/x/store/wipe', { method: 'POST', headers: LOCAL_WRITE }).catch(report('wipe'));
  },
};
