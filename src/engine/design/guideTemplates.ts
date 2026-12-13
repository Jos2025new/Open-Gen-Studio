import type { DesignDoc, Subject } from '../types';
import { useStore } from '../../store/store';
import { createDoc } from './doc';
import { addDoc, deleteDoc, getDoc, mutateDoc, selectDoc } from './docActions';
import { guideCount } from './guides';
import { deleteItem, readKitVersion, saveAsNew, saveItem } from '../libraryVersions';

/* Guide templates: Library entries (the document-template path of libraryTemplate.ts, moodboard kind) flagged `template: 'guides'`.
   Their saved document has the page size and the guides and no layers. Applying one copies its guides into a document. */

export const guideSetsOf = (library: readonly Subject[] = useStore.getState().library): Subject[] =>
  library.filter((s) => s.template === 'guides' && s.versionId);

const describe = (g: NonNullable<DesignDoc['guides']>) => `${g.x.length} vertical, ${g.y.length} horizontal guides`;

/** The guides a template holds (read from its saved version); null when it is gone or unreadable. */
export async function guidesOfSet(name: string): Promise<{ x: number[]; y: number[] } | null> {
  const entry = guideSetsOf().find((s) => s.name === name);
  const snap = entry?.versionId ? await readKitVersion(entry.versionId).catch(() => null) : null;
  return snap?.doc?.guides ? { x: [...snap.doc.guides.x], y: [...snap.doc.guides.y] } : null;
}

/** Save the document's guides as a Library template named `name` (the same name saves a new version of it). False when there are none or no name. */
export async function saveGuideSet(sessionId: string, source: Pick<DesignDoc, 'guides' | 'width' | 'height'>, name: string): Promise<boolean> {
  const n = name.trim();
  if (!n || !guideCount(source)) return false;
  // The Library save path stores a document of a session: a layer-less one carries the page size and the guides, then goes away.
  const tmp: DesignDoc = { ...createDoc(n, source.width, source.height), guides: { x: [...source.guides!.x], y: [...source.guides!.y] } };
  const keep = useStore.getState().sessions[sessionId]?.activeDocId;
  addDoc(sessionId, tmp);
  try {
    const description = describe(tmp.guides!), same = guideSetsOf().find((s) => s.name === n);
    if (same) await saveItem({ subjectId: same.id, mode: 'overwrite', space: 'designer', by: 'user', sessionId, docId: tmp.id, description, label: 'Guide template' });
    else {
      const saved = await saveAsNew({ sessionId, docId: tmp.id, name: n, kind: 'moodboard', space: 'designer', by: 'user', description, label: 'Guide template' });
      useStore.setState((st) => ({ library: st.library.map((s) => (s.id === saved.id ? { ...s, template: 'guides' as const } : s)) }));
    }
  } finally {
    deleteDoc(sessionId, tmp.id);
    if (keep && getDoc(sessionId, keep)) selectDoc(sessionId, keep);
  }
  return true;
}

/** Remove the template from the Library (the callers confirm first). */
export async function removeGuideSet(name: string): Promise<void> {
  const entry = guideSetsOf().find((s) => s.name === name);
  if (entry) await deleteItem(entry.id);
}

/** Replace the document's guides with the template's. One undo step. */
export async function applyGuideSet(sessionId: string, docId: string, name: string): Promise<boolean> {
  const set = await guidesOfSet(name);
  if (!set || !getDoc(sessionId, docId)) return false;
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), guides: set }));
  return true;
}
