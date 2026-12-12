/*
 * JSON.stringify with the text of unchanged objects reused (history 088). The store never mutates what it holds: a
 * change replaces the object and every object above it, so an object seen before has the same JSON as before. Moving
 * one shape among 10k re-serializes that shape, its layer's list and the few objects above it, not the 25 MB scene.
 *
 * The result is byte for byte JSON.stringify's (tests/json-cache.test.ts). toJSON(key) is called as JSON.stringify
 * calls it, once; only the texts of plain objects and arrays are kept. persistJson's periodic full pass compares this text with a fresh JSON.stringify and drops the
 * cache if something was mutated in place.
 */

let texts = new WeakMap<object, string>();
/** Shorter texts are cheaper to rebuild than to keep. */
const MIN_KEPT = 256;

const skipped = (x: unknown) => x === undefined || typeof x === 'function' || typeof x === 'symbol';

/** What JSON.stringify serializes for `x` under `key`: its toJSON(key) when it has one (Date, custom classes). */
function prep(x: unknown, key: string): unknown {
  if (x !== null && (typeof x === 'object' || typeof x === 'bigint')) {
    const toJSON = (x as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') return (toJSON as (k: string) => unknown).call(x, key);
  }
  return x;
}

const plain = (v: object) => {
  if (Array.isArray(v)) return true;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** `v` already went through prep and is not skipped. */
function ser(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) as string;
  const hit = texts.get(v);
  if (hit !== undefined) return hit;
  // Boxed primitives come out as their value. Any other object is walked like JSON.stringify does (its own enumerable
  // keys), never handed back to it: that would apply a toJSON again (a toJSON that returns a Date gives `{}`).
  if (v instanceof Number || v instanceof String || v instanceof Boolean) return JSON.stringify(v) as string;
  let out: string;
  if (Array.isArray(v)) {
    out = '[';
    for (let i = 0; i < v.length; i++) {
      const x = prep(v[i], String(i));
      out += (i ? ',' : '') + (skipped(x) ? 'null' : ser(x));
    }
    out += ']';
  } else {
    out = '{';
    let first = true;
    for (const key in v) {
      if (!Object.prototype.hasOwnProperty.call(v, key)) continue;
      const x = prep((v as Record<string, unknown>)[key], key);
      if (skipped(x)) continue;
      out += (first ? '' : ',') + JSON.stringify(key) + ':' + ser(x);
      first = false;
    }
    out += '}';
  }
  if (out.length >= MIN_KEPT && plain(v)) texts.set(v, out);
  return out;
}

/** JSON.stringify(value) for an object, reusing the text of objects already serialized. */
export function cachedJson(value: object): string {
  const v = prep(value, '');
  return skipped(v) ? (JSON.stringify(value) as string) : ser(v);
}

/** Forgets every kept text (after an object was found mutated in place). */
export function resetJsonCache(): void {
  texts = new WeakMap();
}
