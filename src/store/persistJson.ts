/*
 * The saved state as JSON, without serializing every session on every save. The store never mutates what it holds,
 * so an object that is the same as last time has the same JSON: jsonCache.ts keeps the text of every object it saw
 * and a new session reuses the text of its unchanged parts. The result is byte for byte what JSON.stringify(value)
 * gives (tests/persist-json.test.ts, tests/json-cache.test.ts).
 *
 * Safety net: if some code ever mutated a stored object in place, its kept text would be stale. On the first save
 * after FULL_EVERY_MS has passed, and when the page hides (fullPassOnHide), every session is
 * serialized afresh and compared with the kept text; a difference is logged, the fresh text is the one saved and the
 * kept texts are dropped, so a stale text can never outlive that interval nor leave with the page.
 */

import { cachedJson, resetJsonCache } from './jsonCache';

const MARK = '\u0000ogs-sessions\u0000';
export const FULL_EVERY_MS = 30_000;
let lastFull = Number.NEGATIVE_INFINITY;
// A save reused kept texts since the last full pass: the page hiding checks them (fullPassOnHide).
let keptSinceFull = false;

/**
 * The page is hiding: the next save is a full pass, and with none waiting the state saved last (`last`) is checked
 * now, when no one sees the cost. True when a kept text was stale: that state must be saved again before the page goes.
 */
export function fullPassOnHide(last?: { state?: unknown }): boolean {
  if (!last) { lastFull = Number.NEGATIVE_INFINITY; return false; } // a save is waiting: that one is the full pass
  const sessions = (last?.state as Record<string, unknown> | undefined)?.sessions;
  if (!keptSinceFull || !sessions || typeof sessions !== 'object') return false;
  keptSinceFull = false;
  const stale = Object.entries(sessions).filter(([, s]) => s && typeof s === 'object' && cachedJson(s) !== JSON.stringify(s));
  if (!stale.length) return false;
  console.error(`Saved state: session ${stale[0][0]} changed in place; its fresh text is saved and kept texts are dropped`);
  resetJsonCache();
  lastFull = Number.NEGATIVE_INFINITY; // the save made again is a full pass
  return true;
}

/** The saved state's JSON. */
export interface StateJson {
  text(): string;
  /** Format 2 parts (ADR 0014) when the state has sessions: the global record and each session's text. */
  v2?: { version: number; globals: string; globalsObj?: Record<string, unknown>; order: string[]; sessions: Map<string, string> };
}

function sessionTexts(sessions: Record<string, unknown>, fresh: boolean): Array<[string, string]> {
  const parts: Array<[string, string]> = [];
  for (const [id, s] of Object.entries(sessions)) {
    if (s === undefined || typeof s === 'function' || typeof s === 'symbol') continue;
    if (!s || typeof s !== 'object') { parts.push([id, JSON.stringify(s)]); continue; }
    if (!fresh) { parts.push([id, cachedJson(s)]); continue; }
    const text = JSON.stringify(s);
    if (cachedJson(s) !== text) {
      console.error(`Saved state: session ${id} changed in place; its fresh text is saved and kept texts are dropped`);
      resetJsonCache();
    }
    parts.push([id, text]);
  }
  return parts;
}

export function persistState(value: { state?: unknown; version?: number }, now = Date.now()): StateJson {
  const state = value.state as Record<string, unknown> | undefined;
  const sessions = state?.sessions;
  if (!state || !sessions || typeof sessions !== 'object' || Array.isArray(sessions)) {
    const whole = JSON.stringify(value);
    return { text: () => whole };
  }
  const fresh = now - lastFull >= FULL_EVERY_MS;
  if (fresh) lastFull = now;
  keptSinceFull = !fresh;
  const parts = sessionTexts(sessions as Record<string, unknown>, fresh);
  const { sessions: _sessions, ...globals } = state as Record<string, unknown>;
  return {
    v2: { version: value.version ?? 1, globals: JSON.stringify(globals), globalsObj: globals, order: parts.map(([id]) => id), sessions: new Map(parts) },
    // Only reverting to the disk copy and the tests need the whole text: everything but the sessions is serialized
    // then, with a marker where the sessions go.
    text: () => {
      const head = JSON.stringify({ ...value, state: { ...state, sessions: MARK } });
      const at = head.indexOf(JSON.stringify(MARK));
      return `${head.slice(0, at)}{${parts.map(([id, text]) => `${JSON.stringify(id)}:${text}`).join(',')}}${head.slice(at + JSON.stringify(MARK).length)}`;
    },
  };
}

export function persistJson(value: { state?: unknown; version?: number }, now = Date.now()): string {
  return persistState(value, now).text();
}
