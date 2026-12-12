import { describe, expect, it, vi } from 'vitest';
import { cachedJson } from '../src/store/jsonCache';
import { FULL_EVERY_MS, persistJson } from '../src/store/persistJson';

/* jsonCache.ts (history 088): byte for byte JSON.stringify, reusing the text of objects it already serialized. */

function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}
const ODD = ['', 'é', '"q"', '\\', '\n\t', '  ', '😀', '\ud800', '</script>', '\u0000'];
function value(r: () => number, depth: number): unknown {
  const k = Math.floor(r() * 14);
  if (depth > 4 || k < 6) {
    return [null, true, false, 0, -0, 1.5e300, NaN, Infinity, -1 / 3, 42, undefined, () => 1, Symbol('s'), ODD[Math.floor(r() * ODD.length)]][Math.floor(r() * 14)];
  }
  if (k < 9) return Array.from({ length: Math.floor(r() * 6) }, () => value(r, depth + 1));
  if (k === 9) return new Date(Math.floor(r() * 1e12));
  if (k === 10) return { toJSON: (key: string) => `j${key}` };
  if (k === 11) return Object.assign(Object.create(null), { a: value(r, depth + 1) });
  const o: Record<string, unknown> = {};
  for (let i = 0, n = Math.floor(r() * 6); i < n; i++) o[[`k${i}`, '2', '10', '"x"', 'é'][i % 5] + (i > 4 ? i : '')] = value(r, depth + 1);
  return o;
}

describe('cachedJson', () => {
  it('equals JSON.stringify on 2000 random structures, also when called again', () => {
    const r = rand(7);
    for (let i = 0; i < 2000; i++) {
      const v = { root: value(r, 0), list: [value(r, 1), value(r, 1)], pad: 'x'.repeat(300) };
      expect(cachedJson(v)).toBe(JSON.stringify(v));
      expect(cachedJson(v)).toBe(JSON.stringify(v));
    }
  });

  it('sparse arrays, numeric-like keys and inherited properties come out as JSON.stringify gives them', () => {
    const proto = { inherited: 1 };
    const o = Object.assign(Object.create(proto), { b: 1, 10: 'ten', 2: 'two', a: [1, , 3] });
    const v = { o, pad: 'y'.repeat(400) };
    expect(cachedJson(v)).toBe(JSON.stringify(v));
  });

  it('a toJSON that returns a Date or a class instance is applied once, as JSON.stringify does', () => {
    class Point { constructor(public x: number, public y = { deep: [1, 2] }) {} }
    const v = { a: { toJSON: () => new Date(0) }, b: new Point(3), c: [{ toJSON: () => new Point(4) }], d: new Number(5), pad: 'z'.repeat(300) };
    expect(cachedJson(v)).toBe(JSON.stringify(v));
  });

  it('a new parent over unchanged children re-serializes only what changed', () => {
    const shapes = Array.from({ length: 200 }, (_, i) => ({ id: i, d: 'M0 0'.repeat(80) }));
    const doc = { layers: [{ shapes }] };
    cachedJson(doc);
    const moved = shapes.slice();
    moved[7] = { ...moved[7], d: 'M1 1'.repeat(80) };
    const next = { layers: [{ shapes: moved }] };
    const expected = JSON.stringify(next);
    const spy = vi.spyOn(JSON, 'stringify');
    expect(cachedJson(next)).toBe(expected);
    // The moved shape's new path is serialized; no unchanged shape's path is.
    expect(spy.mock.calls.some(([x]) => x === 'M1 1'.repeat(80))).toBe(true);
    expect(spy.mock.calls.some(([x]) => x === 'M0 0'.repeat(80))).toBe(false);
    spy.mockRestore();
  });

  it('a nested object mutated in place is caught by the full pass, saved fresh and the kept texts dropped', () => {
    const shape = { id: 1, d: 'M0 0'.repeat(100) };
    const session = () => ({ id: 's', docs: [{ layers: [{ shapes: [shape] }] }] });
    persistJson({ state: { sessions: { s: session() } }, version: 1 }, 500 * FULL_EVERY_MS);
    persistJson({ state: { sessions: { s: session() } }, version: 1 }, 500 * FULL_EVERY_MS + 1);
    shape.d = 'L9 9'.repeat(100); // the forbidden in-place change, under a new session object
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fresh = { state: { sessions: { s: session() } }, version: 1 };
    expect(persistJson(fresh, 502 * FULL_EVERY_MS)).toBe(JSON.stringify(fresh));
    expect(err.mock.calls.some(([m]) => String(m).includes('changed in place; kept texts dropped'))).toBe(true);
    err.mockRestore();
    const after = { state: { sessions: { s: session() } }, version: 1 };
    expect(persistJson(after, 502 * FULL_EVERY_MS + 1)).toBe(JSON.stringify(after));
  });
});
