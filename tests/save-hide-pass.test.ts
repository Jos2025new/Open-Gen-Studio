// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { StateJson } from '../src/store/persistJson';
const mocks = vi.hoisted(() => ({ write: vi.fn(async (_k: string, _v: unknown) => 'ok') }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: mocks.write, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined, putAssetBlob: async () => undefined,
}));
vi.mock('../src/engine/design/raster', () => ({ flushRaster: async () => undefined }));
import { saveNow, setUi, useStore } from '../src/store/store';
import { flushOnHide } from '../src/store/persistDriver';

/* 088 KISS 2.1: a kept text made stale by a change in place is not what the page leaves behind when it hides. */
describe('the page hiding checks the kept texts', () => {
  it('nothing stale: hiding with nothing waiting writes nothing; stale: the last state is saved again, fresh', async () => {
    await vi.waitFor(() => expect(useStore.getState().hydrated).toBe(true));
    const sessions = useStore.getState().sessions as unknown as Record<string, Record<string, unknown>>;
    const id = Object.keys(sessions)[0];
    expect(id).toBeDefined();
    useStore.setState({ sessions: { ...sessions, [id]: { ...sessions[id], title: 'x'.repeat(400) } } } as never);
    await saveNow();
    setUi({ brush: { ...useStore.getState().ui.brush, size: 31 } });
    await saveNow(); // reuses the session's kept text
    const before = mocks.write.mock.calls.length;
    await flushOnHide();
    expect(mocks.write.mock.calls.length).toBe(before);
    setUi({ brush: { ...useStore.getState().ui.brush, size: 32 } });
    await saveNow(); // the full pass the hide asked for
    setUi({ brush: { ...useStore.getState().ui.brush, size: 33 } });
    await saveNow(); // reuses again
    const session = useStore.getState().sessions[id] as unknown as Record<string, unknown>;
    session.title = 'y'.repeat(400); // the forbidden change in place
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const n = mocks.write.mock.calls.length;
    await flushOnHide();
    expect(mocks.write.mock.calls.length).toBe(n + 1);
    const saved = mocks.write.mock.calls.at(-1)![1] as StateJson;
    expect(saved.v2!.sessions.get(id)).toBe(JSON.stringify(session));
  });
});
