import type { DesignDoc, Subject } from '../types';
import { useStore } from '../../store/store';
import { createDoc } from './doc';
import { addDoc, deleteDoc, getDoc, mutateDoc, selectDoc } from './docActions';
import { deleteItem, readKitVersion, saveAsNew, saveItem } from '../libraryVersions';

/* Grid templates: Library entries (moodboard kind) flagged `template: 'grid'`.
   Their saved document holds `layoutGrids` and `grid` without layers. Applying one copies them into a document. */

export const gridSetsOf = (library: readonly Subject[] = useStore.getState().library): Subject[] =>
  library.filter((s) => s.template === 'grid' && s.versionId);

const describe = (source: Pick<DesignDoc, 'layoutGrids' | 'grid'>) => {
  const n = source.layoutGrids?.length ?? 0;
  return n ? `${n} layout ${n === 1 ? 'grid' : 'grids'}` : 'Document grid';
};

/** Save the document's layoutGrids/grid as a Library template named `name`. False when neither is set or no name. */
export async function saveGridSet(
  sessionId: string,
  source: Pick<DesignDoc, 'layoutGrids' | 'grid' | 'width' | 'height'>,
  name: string,
): Promise<boolean> {
  const n = name.trim();
  if (!n || (!source.layoutGrids?.length && !source.grid)) return false;
  const tmp: DesignDoc = {
    ...createDoc(n, source.width, source.height),
    ...(source.layoutGrids?.length ? { layoutGrids: source.layoutGrids.map((g) => ({ ...g })) } : {}),
    ...(source.grid ? { grid: { ...source.grid } } : {}),
  };
  const keep = useStore.getState().sessions[sessionId]?.activeDocId;
  addDoc(sessionId, tmp);
  try {
    const description = describe(tmp);
    const named = gridSetsOf().filter((s) => s.name === n);
    const same = named.length === 1 ? named[0] : undefined;
    if (same) {
      await saveItem({ subjectId: same.id, mode: 'overwrite', space: 'designer', by: 'user', sessionId, docId: tmp.id, description, label: 'Grid template' });
    } else {
      await saveAsNew({ sessionId, docId: tmp.id, name: n, kind: 'moodboard', space: 'designer', by: 'user', description, label: 'Grid template', template: 'grid' });
    }
  } finally {
    deleteDoc(sessionId, tmp.id, { permanent: true });
    if (keep && getDoc(sessionId, keep)) selectDoc(sessionId, keep);
  }
  return true;
}

/** Apply a saved grid template (by Library entry id) onto `docId`. One undo step. */
export async function applyGridSet(sessionId: string, docId: string, id: string): Promise<boolean> {
  const entry = gridSetsOf().find((s) => s.id === id);
  const snap = entry?.versionId ? await readKitVersion(entry.versionId).catch(() => null) : null;
  if (!snap?.doc || !getDoc(sessionId, docId)) return false;
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    layoutGrids: snap.doc!.layoutGrids?.map((g) => ({ ...g })),
    grid: snap.doc!.grid ? { ...snap.doc!.grid } : d.grid,
  }));
  return true;
}

/** Remove the grid template (by entry id) from the Library. */
export async function removeGridSet(id: string): Promise<void> {
  const entry = gridSetsOf().find((s) => s.id === id);
  if (entry) await deleteItem(entry.id);
}
