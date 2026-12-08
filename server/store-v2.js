// Format 2 of the local store (ADR 0014): one global record plus one record per session, written file by file.
// Layout under the data folder:
//   store-v2/HEAD.json          manifest: savedAt, version, session order; replaced atomically = the publication point
//   store-v2/globals.json       the state without sessions (settings, spend, assets, library, UI, ...)
//   store-v2/sessions/<id>.json one session each; only changed sessions are written
// state.json (format 1) is never written again once format 2 exists: it is copied to backups/ first and stays readable.
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { looksLost, recordLosses, recordsBody, sha256, unapprovedRecords } from './save-guard.js';
import { recordIndex } from './sqlite/delta-client.mjs';
import { validateOrderMoves } from './sqlite/store-b-helpers.js';

export const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const SMALL_SKIP = new Set(['generations', 'assets', 'library', 'spendLog']);
const SNAPSHOT_EVERY_MS = 10 * 60_000;
const KEPT = 20;

const json = (v) => JSON.stringify(v);

function libraryIds(list) {
  const ids = [], seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const baseId = String(list[i]?.id ?? `#${i}`);
    let id = baseId;
    for (let dup = 2; seen.has(id); dup++) id = `${baseId}#${dup}`;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function applyOrderStrict(current, moves, label) {
  if (!Array.isArray(moves)) return { ids: current };
  const cur = [...current];
  const present = new Set(cur);
  for (const m of moves) {
    const seen = new Set();
    const ordered = [];
    for (const id of m.ids) {
      if (present.has(id) && !seen.has(id)) { seen.add(id); ordered.push(id); }
    }
    if (!ordered.length) continue;
    for (let i = cur.length - 1; i >= 0; i--) if (seen.has(cur[i])) cur.splice(i, 1);
    let bi = -1, ai = -1;
    if (m.before != null) {
      bi = cur.indexOf(m.before);
      if (bi === -1) return { error: { status: 400, reason: `missing order anchor ${label}/${m.before}` } };
    }
    if (m.after != null) {
      ai = cur.indexOf(m.after);
      if (ai === -1) return { error: { status: 400, reason: `missing order anchor ${label}/${m.after}` } };
    }
    const idx = bi !== -1 ? bi : ai !== -1 ? ai + 1 : cur.length;
    cur.splice(idx, 0, ...ordered);
  }
  return { ids: cur };
}

function resolveDeltaBody(body, prevGlobalsObj, prevOrder, retriedHead = false) {
  const { delta, sessions = {}, order: bodyOrder } = body;
  if (delta.small != null && (typeof delta.small !== 'string' || !delta.small.startsWith('{') || !delta.small.endsWith('}'))) {
    return { error: { status: 400, reason: 'delta.small must be a JSON text' } };
  }
  if (!delta.full && !prevGlobalsObj) {
    return { error: { status: 400, reason: 'the first commit must carry the whole state (delta.full)' } };
  }
  for (const coll of ['generations', 'assets', 'library', 'sessions']) {
    const ordErr = validateOrderMoves(delta.order?.[coll], coll);
    if (ordErr) return { error: { status: 400, reason: ordErr } };
  }
  if (delta.del?.sessions != null && (!Array.isArray(delta.del.sessions) || !delta.del.sessions.every((id) => typeof id === 'string' && SAFE_ID.test(id)))) {
    return { error: { status: 400, reason: 'invalid del.sessions' } };
  }
  for (const coll of ['generations', 'assets', 'library']) {
    const del = delta.del?.[coll];
    if (del != null && (!Array.isArray(del) || !del.every((id) => typeof id === 'string'))) {
      return { error: { status: 400, reason: `invalid del.${coll}` } };
    }
    const upColl = delta.up?.[coll];
    if (upColl != null && (typeof upColl !== 'object' || Array.isArray(upColl))) {
      return { error: { status: 400, reason: 'invalid record' } };
    }
    for (const text of Object.values(upColl ?? {})) {
      if (typeof text !== 'string' || !(text.startsWith('{') || text.startsWith('['))) {
        return { error: { status: 400, reason: 'invalid record' } };
      }
    }
  }
  if (delta.spend != null) {
    if (typeof delta.spend !== 'object' || Array.isArray(delta.spend)) {
      return { error: { status: 400, reason: 'invalid delta.spend' } };
    }
    if (delta.spend.from != null && (!Number.isInteger(delta.spend.from) || delta.spend.from < 0)) {
      return { error: { status: 400, reason: 'invalid delta.spend' } };
    }
    if (delta.spend.append != null && (!Array.isArray(delta.spend.append) || !delta.spend.append.every((t) => typeof t === 'string'))) {
      return { error: { status: 400, reason: 'invalid delta.spend' } };
    }
  }
  let order = bodyOrder;
  if (!Array.isArray(order)) {
    const delSet = new Set(delta.del?.sessions ?? []);
    const base = delta.full ? [] : prevOrder.filter((id) => !delSet.has(id));
    const baseSet = new Set(base);
    for (const id of Object.keys(sessions)) if (!delSet.has(id) && !baseSet.has(id)) { base.push(id); baseSet.add(id); }
    const moved = applyOrderStrict(base, delta.order?.sessions, 'sessions');
    if (moved.error) return moved;
    order = moved.ids;
  }
  const next = Object.create(null);
  if (prevGlobalsObj) {
    for (const [k, v] of Object.entries(prevGlobalsObj)) {
      if (!delta.full || !SMALL_SKIP.has(k)) next[k] = v;
    }
  }
  try {
    if (delta.small != null) {
      const smallObj = JSON.parse(delta.small);
      if (!smallObj || typeof smallObj !== 'object' || Array.isArray(smallObj)) {
        return { error: { status: 400, reason: 'delta.small must be a JSON text' } };
      }
      for (const k of Object.keys(next)) if (!SMALL_SKIP.has(k)) delete next[k];
      for (const [k, v] of Object.entries(smallObj)) if (!SMALL_SKIP.has(k)) next[k] = v;
    }
    for (const coll of ['generations', 'assets']) {
      const entries = new Map(delta.full ? [] : Object.entries(next[coll] ?? {}));
      for (const id of delta.del?.[coll] ?? []) entries.delete(id);
      for (const [id, text] of Object.entries(delta.up?.[coll] ?? {})) entries.set(id, JSON.parse(text));
      const moved = applyOrderStrict([...entries.keys()], delta.order?.[coll], coll);
      if (moved.error) return moved;
      const out = Object.create(null);
      for (const id of moved.ids) out[id] = entries.get(id);
      next[coll] = out;
    }
    const prevLib = delta.full ? [] : (Array.isArray(next.library) ? next.library : []);
    const libIds = libraryIds(prevLib);
    const libMap = new Map(libIds.map((id, i) => [id, prevLib[i]]));
    for (const id of delta.del?.library ?? []) libMap.delete(id);
    for (const [id, text] of Object.entries(delta.up?.library ?? {})) libMap.set(id, JSON.parse(text));
    const movedLib = applyOrderStrict([...libMap.keys()], delta.order?.library, 'library');
    if (movedLib.error) return movedLib;
    next.library = movedLib.ids.map((id) => libMap.get(id));
    const prevSpend = delta.full ? [] : (Array.isArray(next.spendLog) ? next.spendLog : []);
    if (delta.spend) {
      const appTexts = delta.spend.append ?? [];
      const app = appTexts.map((t) => JSON.parse(t));
      if (retriedHead && Number.isInteger(delta.spend.from) && delta.spend.from > 0 && prevSpend.length > delta.spend.from) {
        const extra = prevSpend.length - delta.spend.from;
        const tail = prevSpend.slice(-extra).map((e) => json(e));
        const skip = extra <= appTexts.length && tail.every((m, i) => m === appTexts[i]) ? extra : 0;
        next.spendLog = skip ? [...prevSpend, ...app.slice(skip)] : [...prevSpend.slice(-delta.spend.from), ...app];
      } else if (retriedHead && prevSpend.length === delta.spend.len && appTexts.length > 0 && prevSpend.slice(-appTexts.length).every((e, i) => json(e) === appTexts[i])) {
        next.spendLog = prevSpend;
      } else {
        const keepLen = delta.spend.from ?? prevSpend.length;
        const kept = keepLen === 0 ? [] : prevSpend.slice(-keepLen);
        next.spendLog = [...kept, ...app];
      }
    } else if (delta.full) {
      next.spendLog = [];
    }
  } catch {
    return { error: { status: 400, reason: 'invalid record' } };
  }
  return { globals: json(next), order };
}

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, text, { mode: 0o600 });
  await rename(tmp, file);
}

/** The format-1 text of a state built from its parts (same shape as the app writes). */
export function assembleText({ savedAt, version, globals, order, sessions }) {
  const inner = globals.slice(1, -1);
  const body = order.map((id) => `${json(id)}:${sessions[id]}`).join(',');
  return `{"savedAt":${savedAt},"state":{${inner}${inner ? ',' : ''}"sessions":{${body}}},"version":${version}}`;
}

/** Splits a format-1 state text into parts (legacy PUT and migration). The text must be a whole saved state. */
export function splitText(text) {
  const obj = JSON.parse(text);
  const { savedAt = 0, baseAt, state = {}, version = 1 } = obj;
  const { sessions = {}, ...rest } = state;
  const order = Object.keys(sessions);
  const texts = Object.fromEntries(order.map((id) => [id, json(sessions[id])]));
  return { savedAt, baseAt, version, globals: json(rest), order, sessions: texts };
}

export function createStoreV2(dir) {
  const root = join(dir, 'store-v2');
  const sessionsDir = join(root, 'sessions');
  const headFile = join(root, 'HEAD.json');
  const globalsFile = join(root, 'globals.json');
  const stateFile = join(dir, 'state.json');
  const backups = join(dir, 'backups');
  let lastSnapshot = 0;
  let lastIndex = null; // the records and sessions of the last accepted commit, so a save does not parse the previous globals again

  const readHead = () => readFile(headFile, 'utf8').then((t) => JSON.parse(t), () => null);

  /** The whole state as format-1 text, or null when format 2 does not exist yet. */
  async function read() {
    const head = await readHead();
    if (!head) return null;
    const globals = await readFile(globalsFile, 'utf8');
    const sessions = {};
    for (const id of head.order) sessions[id] = await readFile(join(sessionsDir, `${id}.json`), 'utf8');
    return assembleText({ savedAt: head.savedAt, version: head.version, globals, order: head.order, sessions });
  }

  // A refused session is resent by every autosave until the user decides; one copy per kind and minute keeps the newest
  // attempt without filling backups/ (each attempt is also in the browser's IndexedDB).
  const lastRejected = new Map();
  const REJECTED_EVERY_MS = 60_000;

  /** Keeps a refused payload aside; returns the file name (the 409 body names it). */
  async function keepRejected(kind, payload) {
    await mkdir(backups, { recursive: true });
    const recent = kind.startsWith('rejected') ? lastRejected.get(kind) : undefined;
    const file = recent && Date.now() - recent.at < REJECTED_EVERY_MS ? recent.file : `${kind}-${Date.now()}.json`;
    if (recent?.file === file) await writeAtomic(join(backups, file), payload);
    else await writeFile(join(backups, file), payload, { mode: 0o600 });
    if (kind.startsWith('rejected') && recent?.file !== file) lastRejected.set(kind, { file, at: Date.now() });
    return file;
  }

  /** Copies the format-1 file once, before the first format-2 write. Never deletes state.json. */
  async function migrate() {
    if (await readHead()) return;
    if (!(await stat(stateFile).catch(() => null))) return;
    await mkdir(backups, { recursive: true });
    await copyFile(stateFile, join(backups, `format1-${Date.now()}.json`));
  }

  async function snapshot(head) {
    if (Date.now() - lastSnapshot < SNAPSHOT_EVERY_MS) return;
    lastSnapshot = Date.now();
    const to = join(backups, `v2-${Date.now()}`);
    await mkdir(to, { recursive: true });
    await copyFile(headFile, join(to, 'HEAD.json'));
    await copyFile(globalsFile, join(to, 'globals.json'));
    for (const id of head.order) await copyFile(join(sessionsDir, `${id}.json`), join(to, `${id}.json`)).catch(() => undefined);
    const kept = (await readdir(backups)).filter((f) => f.startsWith('v2-')).sort();
    for (const f of kept.slice(0, -KEPT)) await rm(join(backups, f), { recursive: true, force: true });
  }

  /** The records and sessions on disk before this commit. Globals that cannot be read have nothing to compare, as before the guard. */
  async function previousState(head, legacy) {
    try {
      if (head) return { index: recordIndex(JSON.parse(await readFile(globalsFile, 'utf8'))), sessions: head.order };
      const { state } = JSON.parse(legacy);
      return { index: recordIndex(state), sessions: Object.keys(state?.sessions ?? {}) };
    } catch { return null; }
  }

  /**
   * Commit of changed parts. `body`: { savedAt, baseAt, version, globals (JSON object text), order (ids), sessions:
   * { id: JSON text } for the changed sessions only }. Returns { status, savedAt } (409 carries the current savedAt).
   */
  async function commit(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, reason: 'not a commit' };
    const { savedAt, baseAt, version, sessions = {}, keep, delta, commitId, retryOf } = body;
    if (commitId != null && (typeof commitId !== 'string' || commitId.length > 128)) return { status: 400, reason: 'invalid commitId' };
    if (retryOf != null && (!Array.isArray(retryOf) || retryOf.some((x) => typeof x !== 'string' || x.length > 128))) return { status: 400, reason: 'invalid retryOf' };
    let { globals, order } = body;
    const head = await readHead();
    const legacy = head ? null : await readFile(stateFile, 'utf8').catch(() => null);
    const current = head ? head.savedAt : Number(/^\{"savedAt":(\d+)/.exec(legacy ?? '')?.[1] ?? 0);
    if (commitId && head?.commitId && head.commitId === commitId) {
      if (head.savedAt === savedAt) return { status: 204, savedAt: current };
      return { status: 409, reason: 'conflict', savedAt: current };
    }
    const retriedHead = Boolean(current && current !== baseAt && head?.commitId && Array.isArray(retryOf) && retryOf.includes(head.commitId));
    if (delta != null && typeof delta === 'object' && !Array.isArray(delta)) {
      if (!Number.isFinite(savedAt)) return { status: 400, reason: 'savedAt and order are required' };
      if (!Number.isInteger(version) || version < 1) return { status: 400, reason: 'version is required (a positive integer)' };
      if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return { status: 400, reason: 'invalid sessions' };
      if (current && current !== baseAt && !retriedHead) return { status: 409, reason: 'conflict', savedAt: current };
      let prevGlobalsObj = null;
      let prevOrderList = head ? head.order : [];
      if (head) {
        try { prevGlobalsObj = JSON.parse(await readFile(globalsFile, 'utf8')); } catch { prevGlobalsObj = null; }
      } else if (legacy) {
        try {
          const parsedLegacy = JSON.parse(legacy);
          const { sessions: legSessions = {}, ...legGlobals } = parsedLegacy?.state ?? {};
          prevGlobalsObj = legGlobals;
          prevOrderList = Object.keys(legSessions);
        } catch { prevGlobalsObj = null; }
      }
      const resolved = resolveDeltaBody(body, prevGlobalsObj, prevOrderList, retriedHead);
      if (resolved.error) return resolved.error;
      globals = resolved.globals;
      order = resolved.order;
    }
    // Every 400 says why (the body), so a refused save is never a silent 400.
    if (!Number.isFinite(savedAt) || !Array.isArray(order)) return { status: 400, reason: 'savedAt and order are required' };
    if (!Number.isInteger(version) || version < 1) return { status: 400, reason: 'version is required (a positive integer)' };
    if (typeof globals !== 'string' || !globals.startsWith('{') || !globals.endsWith('}')) return { status: 400, reason: 'globals must be a JSON text (a string), not an object' };
    if (new Set(order).size !== order.length || !order.every((id) => typeof id === 'string' && SAFE_ID.test(id))) return { status: 400, reason: 'order has a duplicate or unsafe id' };
    for (const [id, text] of Object.entries(sessions)) {
      if (!SAFE_ID.test(id) || typeof text !== 'string' || !text.startsWith('{') || !text.endsWith('}')) return { status: 400, reason: `session ${id} must be a JSON text (a string)` };
      if (!order.includes(id)) return { status: 400, reason: `session ${id} is not in the order` };
    }
    // An id in the order that the commit does not send must already be on disk (it is unchanged), or the state is broken.
    for (const id of order) {
      if (!Object.hasOwn(sessions, id) && !(await stat(join(sessionsDir, `${id}.json`)).catch(() => null))) return { status: 400, reason: `missing session ${id}: send every session (no format-2 copy of it on disk yet)` };
    }
    if (current && current !== baseAt && !retriedHead) return { status: 409, reason: 'conflict', savedAt: current };
    // Every loss of this commit is found first and refused together: a total loss (fewer sessions than half of the
    // previous ones, two or more before) and each session that loses most of its user content (not its agent cache).
    // "Keep this version" lifts them only when it approves ALL of them for these exact texts (hashes), so approving one
    // never just reveals the next. It never skips baseAt (checked above).
    const had = head ? head.order.length : (legacy ? (legacy.match(/"id":"ses_/g) ?? []).length : 0), has = order.length;
    const prevOrder = head ? head.order : [];
    const total = had >= 2 && has < had / 2 ? { diskOrderHash: sha256(json(prevOrder)) } : null;
    const totalOk = total && keep?.total?.diskOrderHash === total.diskOrderHash && keep.total.candidateOrderHash === sha256(json(order));
    let nextIndex;
    try { nextIndex = recordIndex(JSON.parse(globals)); } catch { return { status: 400, reason: 'globals must be a JSON text (a string), not an object' }; }
    const prev = !current ? null : lastIndex?.savedAt === current ? lastIndex : await previousState(head, legacy);
    const recLosses = prev ? recordLosses(prev.index, nextIndex, new Set(prev.sessions.filter((id) => !order.includes(id)))) : [];
    const records = unapprovedRecords(recLosses, keep);
    const approved = new Map((Array.isArray(keep?.sessions) ? keep.sessions : []).map((k) => [k.sessionId, k]));
    const legacySessions = !head && legacy ? (() => { try { return JSON.parse(legacy)?.state?.sessions ?? null; } catch { return null; } })() : null;
    const losses = [], kept = [];
    for (const [id, text] of Object.entries(sessions)) {
      const prevText = head
        ? await readFile(join(sessionsDir, `${id}.json`), 'utf8').catch(() => null)
        : (legacySessions && Object.hasOwn(legacySessions, id) ? json(legacySessions[id]) : null);
      if (prevText == null || !looksLost(prevText, text)) continue;
      const diskHash = sha256(prevText), k = approved.get(id);
      if (k && k.diskHash === diskHash && k.candidateHash === sha256(text)) kept.push([id, prevText]);
      else losses.push({ sessionId: id, diskHash, text });
    }
    if ((total && !totalOk) || losses.length || records.length) {
      const listed = [...losses, ...kept.map(([sessionId, prev]) => ({ sessionId, diskHash: sha256(prev) }))]; // see store-b.js
      const first = losses[0];
      const rejectedFile = first ? await keepRejected(`rejected-session-${first.sessionId}`, first.text) : await keepRejected('rejected', json(body));
      for (const l of losses.slice(1)) await keepRejected(`rejected-session-${l.sessionId}`, l.text);
      return { status: 409, reason: 'possible-loss', ...(first ? { sessionId: first.sessionId, diskHash: first.diskHash } : {}), losses: listed.map(({ sessionId, diskHash }) => ({ sessionId, diskHash })), ...(total ? { total } : {}), ...(recLosses.length ? { records: recordsBody(recLosses) } : {}), rejectedFile, savedAt: current };
    }
    if (totalOk) await keepRejected('kept-before-order', json(head ?? {}));
    for (const [id, prev] of kept) await keepRejected(`kept-before-${id}`, prev);
    if (recLosses.length) await keepRejected('kept-before-records', head ? await readFile(globalsFile, 'utf8') : legacy);
    await migrate();
    await mkdir(sessionsDir, { recursive: true });
    for (const [id, text] of Object.entries(sessions)) await writeAtomic(join(sessionsDir, `${id}.json`), text);
    await writeAtomic(globalsFile, globals);
    const next = { format: 2, savedAt, version, order, ...(commitId ? { commitId } : {}) };
    await writeAtomic(headFile, json(next));
    lastIndex = { savedAt, index: nextIndex, sessions: order };
    // Sessions no longer referenced move to backups: nothing is deleted.
    const known = new Set(order);
    for (const f of await readdir(sessionsDir).catch(() => [])) {
      const id = f.replace(/\.json$/, '');
      if (f.endsWith('.json') && !known.has(id)) {
        await mkdir(join(backups, 'removed-sessions'), { recursive: true });
        await rename(join(sessionsDir, f), join(backups, 'removed-sessions', `${Date.now()}-${f}`));
      }
    }
    await snapshot(next);
    return { status: 204, savedAt };
  }

  /** Legacy full-state PUT: converted to a commit (the server compares the sessions itself). */
  async function commitLegacy(text) {
    if (!text.startsWith('{"savedAt":')) return { status: 400 };
    const parts = splitText(text);
    const head = await readHead();
    return commit({ savedAt: parts.savedAt, baseAt: parts.baseAt, version: parts.version, globals: parts.globals, order: parts.order, sessions: head ? await changedOnly(parts.sessions, head) : parts.sessions });
  }

  async function changedOnly(texts, head) {
    const out = {};
    for (const id of Object.keys(texts)) {
      const same = head.order.includes(id) && (await readFile(join(sessionsDir, `${id}.json`), 'utf8').catch(() => null)) === texts[id];
      if (!same) out[id] = texts[id];
    }
    return out;
  }

  return { read, commit, commitLegacy, readHead, headFile };
}

/** Writes the format-1 state back to state.json (reversal). Keeps the current state.json in backups first. */
export async function exportToFormat1(dir) {
  const v2 = createStoreV2(dir);
  const text = await v2.read();
  if (text == null) return { exported: false };
  await mkdir(join(dir, 'backups'), { recursive: true });
  const stateFile = join(dir, 'state.json');
  if (await stat(stateFile).catch(() => null)) await copyFile(stateFile, join(dir, 'backups', `before-export-${Date.now()}.json`));
  await writeAtomic(stateFile, text);
  return { exported: true };
}
