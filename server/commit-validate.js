import { SAFE_ID, validateOrderMoves } from './sqlite/store-b-helpers.js';

/** Validates the shared `delta` payload shape for both store-v2 and SQLite commits. Returns `{ status: 400, reason }` or `null`. */
export function validateDelta(delta) {
  if (delta.small != null && (typeof delta.small !== 'string' || !delta.small.startsWith('{') || !delta.small.endsWith('}'))) {
    return { status: 400, reason: 'delta.small must be a JSON text' };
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
    }
  }
  return null;
}
