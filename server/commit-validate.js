import { SAFE_ID, validateOrderMoves } from './sqlite/store-b-helpers.js';

/** Validates the shared `delta` payload shape for both store-v2 and SQLite commits. Returns `{ status: 400, reason }` or `null`. */
export function validateDelta(delta) {
  if (delta.small != null) {
    if (typeof delta.small !== 'string' || !delta.small.startsWith('{') || !delta.small.endsWith('}')) {
      return { status: 400, reason: 'delta.small must be a JSON text' };
    }
    try { JSON.parse(delta.small); } catch { return { status: 400, reason: 'delta.small must be a JSON text' }; }
  }
  for (const coll of ['generations', 'assets', 'library', 'sessions']) {
    const ordErr = validateOrderMoves(delta.order?.[coll], coll);
    if (ordErr) return { status: 400, reason: ordErr };
  }
  if (delta.del?.sessions != null && (!Array.isArray(delta.del.sessions) || !delta.del.sessions.every((id) => typeof id === 'string' && SAFE_ID.test(id)))) {
    return { status: 400, reason: 'invalid del.sessions' };
  }
  for (const coll of ['generations', 'assets', 'library']) {
    const del = delta.del?.[coll];
    if (del != null && (!Array.isArray(del) || !del.every((id) => typeof id === 'string'))) {
      return { status: 400, reason: `invalid del.${coll}` };
    }
    const upColl = delta.up?.[coll];
    if (upColl != null && (typeof upColl !== 'object' || Array.isArray(upColl))) {
      return { status: 400, reason: 'invalid record' };
    }
    for (const text of Object.values(upColl ?? {})) {
      if (typeof text !== 'string' || !(text.startsWith('{') || text.startsWith('['))) {
        return { status: 400, reason: 'invalid record' };
      }
      try { JSON.parse(text); } catch { return { status: 400, reason: 'invalid record' }; }
    }
  }
  if (delta.spend != null) {
    if (typeof delta.spend !== 'object' || Array.isArray(delta.spend)) {
      return { status: 400, reason: 'invalid delta.spend' };
    }
    if (delta.spend.from != null && (!Number.isInteger(delta.spend.from) || delta.spend.from < 0)) {
      return { status: 400, reason: 'invalid delta.spend' };
    }
    if (delta.spend.len != null && (!Number.isInteger(delta.spend.len) || delta.spend.len < 0)) {
      return { status: 400, reason: 'invalid delta.spend' };
    }
    if (delta.spend.append != null) {
      if (!Array.isArray(delta.spend.append)) return { status: 400, reason: 'invalid delta.spend' };
      for (const t of delta.spend.append) {
        if (typeof t !== 'string') return { status: 400, reason: 'invalid delta.spend' };
        try { JSON.parse(t); } catch { return { status: 400, reason: 'invalid delta.spend' }; }
      }
    }
  }
  return null;
}
