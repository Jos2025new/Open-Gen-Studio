import { describe, expect, it, vi } from 'vitest';
import { fullPassOnHide, FULL_EVERY_MS, persistJson, persistState } from '../src/store/persistJson';

/* The saved state's JSON reuses unchanged sessions' text, and is byte for byte what JSON.stringify gives. */
const session = (id: string, n: number) => ({ id, title: `S ${id} "q"\n`, docs: [{ layers: Array.from({ length: n }, (_, i) => ({ i, v: undefined, s: 'é ' })) }], gone: undefined });

describe('persistJson', () => {
  it('equals JSON.stringify, first time and after reuse, with odd text and undefined fields', () => {
    const a = session('a', 3), b = session('b', 2);
    const v = { state: { settings: { x: 1 }, sessions: { a, b, c: undefined }, activeSessionId: 'a' }, version: 1 };
    expect(persistJson(v, 0)).toBe(JSON.stringify(v));
    const next = { ...v, state: { ...v.state, sessions: { ...v.state.sessions, b: session('b', 5) } } };
    expect(persistJson(next, 1)).toBe(JSON.stringify(next));
  });
  it('an unchanged session is not serialized again', () => {
    const big = session('big', 50), v = { state: { sessions: { big } }, version: 1 };
    persistJson(v, 10 * FULL_EVERY_MS);
    const spy = vi.spyOn(JSON, 'stringify');
    persistJson({ state: { sessions: { big }, ui: 1 }, version: 1 }, 10 * FULL_EVERY_MS + 1);
    expect(spy.mock.calls.some(([x]) => x === big)).toBe(false);
    spy.mockRestore();
  });
  it('a session mutated in place is caught by the periodic full pass and saved fresh', () => {
    const s = session('m', 20), v = { state: { sessions: { m: s } }, version: 1 };
    persistJson(v, 100 * FULL_EVERY_MS);
    (s.docs[0].layers as unknown[]).push({ added: true });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(persistJson(v, 101 * FULL_EVERY_MS)).toBe(JSON.stringify(v));
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
  it('the page hiding checks kept texts: a mutation in place does not leave with the page', () => {
    const s = session('h', 20), v = { state: { sessions: { h: s } }, version: 1 };
    persistJson(v, 200 * FULL_EVERY_MS);
    expect(fullPassOnHide(v)).toBe(false); // the last save was itself a full pass
    persistJson(v, 200 * FULL_EVERY_MS + 1); // reuses the kept text
    expect(fullPassOnHide(v)).toBe(false); // nothing changed
    persistJson(v, 200 * FULL_EVERY_MS + 2); // the full pass asked by the hide
    persistJson(v, 200 * FULL_EVERY_MS + 3); // reuses again
    (s.docs[0].layers as unknown[]).push({ added: true });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(fullPassOnHide(v)).toBe(true);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    // The save made then is a full pass with the fresh text.
    expect(persistState(v, 200 * FULL_EVERY_MS + 4).v2!.sessions.get('h')).toBe(JSON.stringify(s));
  });
  it('the page hiding with a save waiting makes that save the full pass', () => {
    const s = session('w', 20), v = { state: { sessions: { w: s } }, version: 1 };
    persistJson(v, 400 * FULL_EVERY_MS);
    persistJson(v, 400 * FULL_EVERY_MS + 1);
    (s.docs[0].layers as unknown[]).push({ added: true });
    expect(fullPassOnHide()).toBe(false);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(persistState(v, 400 * FULL_EVERY_MS + 2).v2!.sessions.get('w')).toBe(JSON.stringify(s));
    err.mockRestore();
  });
  it('a save made for the browser copy does not serialize the whole state, only what text() is asked for', () => {
    const library = { items: Array.from({ length: 20 }, (_, i) => ({ i })) };
    const v = { state: { library, sessions: { a: session('a', 2) } }, version: 1 };
    persistState(v, 300 * FULL_EVERY_MS);
    const spy = vi.spyOn(JSON, 'stringify');
    const json = persistState(v, 300 * FULL_EVERY_MS + 1);
    expect(spy.mock.calls.filter(([x]) => (x as { state?: unknown })?.state !== undefined)).toHaveLength(0);
    expect(spy.mock.calls.filter(([x]) => (x as { library?: unknown })?.library === library)).toHaveLength(1);
    spy.mockRestore();
    expect(json.text()).toBe(JSON.stringify(v));
    expect(JSON.parse(json.v2!.globals)).toEqual({ library });
  });
});
