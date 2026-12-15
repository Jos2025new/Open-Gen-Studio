import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/engine/libraryVersions', async (orig) => ({
  ...(await orig<typeof import('../src/engine/libraryVersions')>()),
  readKitVersion: vi.fn(async () => ({ doc: { width: 800, height: 600, guides: { x: [100], y: [200] } } })),
}));

import { createDoc } from '../src/engine/design/doc';
import { addDoc, getDoc, mutateDoc } from '../src/engine/design/docActions';
import { clearGuides } from '../src/engine/design/guides';
import { applyGuideSet } from '../src/engine/design/guideTemplates';
import { guidesFromBox, setGuideColor } from '../src/engine/design/layoutGrid';
import { useStore } from '../src/store/store';

const sid = 'sess-r3b-guides';
function seed(lock = false) {
  useStore.setState((st) => ({
    activeSessionId: sid,
    ui: { ...st.ui, lockGuides: lock },
    library: [{ id: 'gs1', name: 'Set', template: 'guides', versionId: 'v1' } as never],
    sessions: { [sid]: { id: sid, title: 'T', titleLocked: false, createdAt: 1, updatedAt: 1, pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {} } as never },
  }));
  const doc = { ...createDoc('D', 800, 600, '#fff'), guides: { x: [10], y: [20], color: '#ff00ff' } };
  addDoc(sid, doc);
  return doc.id;
}

describe('guides: lock and colour', () => {
  beforeEach(() => useStore.setState({ sessions: {}, activeSessionId: '' }));

  it('Guides from selection and the colour picker do nothing while guides are locked (same mutateDoc path as the UI)', () => {
    const id = seed(true);
    mutateDoc(sid, id, (d) => guidesFromBox(d, { x: 50, y: 50, w: 100, h: 100 }));
    mutateDoc(sid, id, (d) => setGuideColor(d, '#00ff00'));
    expect(getDoc(sid, id)!.guides).toEqual({ x: [10], y: [20], color: '#ff00ff' });
  });

  it('Clear all guides keeps the guide colour', () => {
    const id = seed();
    clearGuides(sid, id);
    expect(getDoc(sid, id)!.guides).toEqual({ x: [], y: [], color: '#ff00ff' });
  });

  it('Applying a guide set keeps the guide colour', async () => {
    const id = seed();
    expect(await applyGuideSet(sid, id, 'gs1')).toBe(true);
    expect(getDoc(sid, id)!.guides).toEqual({ x: [100], y: [200], color: '#ff00ff' });
  });
});
