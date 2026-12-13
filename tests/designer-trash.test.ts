import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc } from '../src/engine/design/doc';
import {
  addDoc, deleteDoc, emptyDocTrash, getDoc, purgeTrashedDoc, restoreTrashedDoc, sessionDocs, trashedDocs,
} from '../src/engine/design/docActions';
import { useStore } from '../src/store/store';

function seedSession() {
  const sid = 'sess-trash';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'Trash Test', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
  });
  return sid;
}

describe('Designer Document Trash', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('soft-deletes documents to Trash, restores them intact, and purges/empties permanently', () => {
    const sid = seedSession();
    const d1 = createDoc('Poster A', 800, 600, '#ffffff');
    const d2 = createDoc('Poster B', 1080, 1080, '#000000');
    addDoc(sid, d1);
    addDoc(sid, d2);

    // Soft-delete d2 -> moves to Trash, active switches to d1
    deleteDoc(sid, d2.id);
    expect(sessionDocs(sid).map((d) => d.id)).toEqual([d1.id]);
    expect(getDoc(sid, d2.id)).toBeUndefined();
    expect(trashedDocs(sid).map((d) => d.id)).toEqual([d2.id]);
    expect(trashedDocs(sid)[0].trashedAt).toBeTypeOf('number');

    // Restore d2 -> back in active docs without trashedAt
    const restored = restoreTrashedDoc(sid, d2.id);
    expect(restored?.id).toBe(d2.id);
    expect(restored?.trashedAt).toBeUndefined();
    expect(sessionDocs(sid).map((d) => d.id)).toEqual([d1.id, d2.id]);
    expect(trashedDocs(sid)).toHaveLength(0);

    // Move both to Trash, purge one, then empty the rest
    deleteDoc(sid, d1.id);
    deleteDoc(sid, d2.id);
    expect(trashedDocs(sid)).toHaveLength(2);
    purgeTrashedDoc(sid, d1.id);
    expect(trashedDocs(sid).map((d) => d.id)).toEqual([d2.id]);
    emptyDocTrash(sid);
    expect(trashedDocs(sid)).toHaveLength(0);

    // Permanent delete skips Trash
    const d3 = createDoc('Temp', 400, 400, null);
    addDoc(sid, d3);
    deleteDoc(sid, d3.id, { permanent: true });
    expect(sessionDocs(sid)).toHaveLength(0);
    expect(trashedDocs(sid)).toHaveLength(0);
  });
});
