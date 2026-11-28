import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const blobs = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../src/lib/idb', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/lib/idb')>();
  return { ...original, blobDb: {
    ...original.blobDb,
    set: async (key: string, blob: Blob) => { blobs.set(key, blob); },
    get: async (key: string) => blobs.get(key),
  } };
});

beforeEach(() => { vi.resetModules(); blobs.clear(); });

describe('developed layers after reload', () => {
  it('restores persisted settings and HDR source, then edits the reopened document', async () => {
    const { useStore } = await import('../src/store/store');
    const actions = await import('../src/engine/design/actions');
    const engine = await import('../src/engine/color/developEngine');
    const { encodeExr } = await import('../src/engine/color/exrCodec');
    const session = 'restore-session';
    useStore.setState({ activeSessionId: session, sessions: { [session]: {
      id: session, title: 'Test', createdAt: 1, updatedAt: 1, messages: [], docs: [],
      activeDocId: null, assets: [], generations: [],
    } as never } });
    const doc = actions.newBlankDoc(session, { label: 'Test', width: 1, height: 1, background: '#000' });
    const imported = await engine.importDevelopSource(session, doc.id, encodeExr(new Float32Array([4, 2, 1, 1]), 1, 1, { pixelType: 'float' }), { format: 'exr', settings: { exposureEv: -1 } });
    const saved = JSON.stringify(actions.getDoc(session, doc.id));
    const reopened = JSON.parse(saved);
    vi.resetModules();
    const freshEngine = await import('../src/engine/color/developEngine');
    const freshStore = await import('../src/store/store');
    const { getHighPrecisionBuffer } = await import('../src/engine/color/highPrecisionStore');
    freshStore.useStore.setState({ activeSessionId: session, sessions: { [session]: {
      id: session, title: 'Test', createdAt: 1, updatedAt: 1, messages: [], docs: [reopened],
      activeDocId: doc.id, assets: [], generations: [],
    } as never } });
    expect(freshEngine.inspectDevelopLayer(reopened, imported.layer).settings).toMatchObject({ sourceHash: imported.settings.sourceHash, exposureEv: -1 });
    await freshEngine.restoreDevelopLayer(reopened.layers.find((l: { id: string }) => l.id === imported.layer));
    expect(getHighPrecisionBuffer(imported.layer)?.getPixel(0, 0)[0]).toBeCloseTo(2);
    await freshEngine.updateDevelopSettings(session, doc.id, imported.layer, { exposureEv: 0 });
    expect(getHighPrecisionBuffer(imported.layer)?.getPixel(0, 0)[0]).toBeCloseTo(4);
    const edited = freshStore.useStore.getState().sessions[session].docs[0];
    expect(freshEngine.inspectDevelopLayer(JSON.parse(JSON.stringify(edited)), imported.layer).settings.exposureEv).toBe(0);
  });
  it('rejects an import when the storage API does not retain the source', async () => {
    const { blobDb } = await import('../src/lib/idb');
    vi.spyOn(blobDb, 'set').mockResolvedValueOnce(undefined);
    const { useStore } = await import('../src/store/store');
    const { newBlankDoc, getDoc } = await import('../src/engine/design/actions');
    const { importDevelopSource } = await import('../src/engine/color/developEngine');
    const { encodeExr } = await import('../src/engine/color/exrCodec');
    const session = 'no-storage';
    useStore.setState({ activeSessionId: session, sessions: { [session]: {
      id: session, title: 'Test', createdAt: 1, updatedAt: 1, messages: [], docs: [],
      activeDocId: null, assets: [], generations: [],
    } as never } });
    const doc = newBlankDoc(session, { label: 'Test', width: 1, height: 1, background: '#000' });
    const before = getDoc(session, doc.id)!.layers.length;
    await expect(importDevelopSource(session, doc.id, encodeExr(new Float32Array([2, 1, 1, 1]), 1, 1, { pixelType: 'float' }), { format: 'exr' })).rejects.toThrow('Could not persist');
    expect(getDoc(session, doc.id)!.layers).toHaveLength(before);
  });

});
