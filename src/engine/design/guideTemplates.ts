import type { DesignDoc, Subject } from '../types';
import { useStore } from '../../store/store';
import { createDoc } from './doc';
import { addDoc, deleteDoc, getDoc, mutateDoc, selectDoc } from './docActions';
import { guideCount, guidesLocked } from './guides';
import { deleteItem, readKitVersion, saveAsNew, saveItem } from '../libraryVersions';

/* Guide templates: Library entries (the document-template path of libraryTemplate.ts, moodboard kind) flagged `template: 'guides'`.
   Their saved document has the page size and the guides and no layers. Applying one copies its guides into a document. */

export const guideSetsOf = (library: readonly Subject[] = useStore.getState().library): Subject[] =>
  library.filter((s) => s.template === 'guides' && s.versionId);

const describe = (g: NonNullable<DesignDoc['guides']>) => `${g.x.length} vertical, ${g.y.length} horizontal guides`;

/** The guide template with this Library entry id (several sets may share a name: ids are what identify them). */
export function guideSetById(id: string): Subject | undefined {
  return guideSetsOf().find((s) => s.id === id);
}
/** The id of the only guide template named `name`, or the reason (none, or several: then the id is needed). */
export function guideSetIdByName(name: string): { id: string } | string {
  const found = guideSetsOf().filter((s) => s.name === name);
  if (!found.length) return `No guide set "${name}".`;
  return found.length > 1 ? `Several guide sets are named "${name}": give its id (see designer.guide.list_sets).` : { id: found[0].id };
}

/** The guides a template (by entry id) holds, read from its saved version, and the page size they were saved on; null when it is gone or unreadable. */
export async function guidesOfSet(id: string): Promise<{ x: number[]; y: number[]; width: number; height: number } | null> {
  const entry = guideSetById(id);
  const snap = entry?.versionId ? await readKitVersion(entry.versionId).catch(() => null) : null;
  return snap?.doc?.guides ? { x: [...snap.doc.guides.x], y: [...snap.doc.guides.y], width: snap.doc.width, height: snap.doc.height } : null;
}

/** Save the document's guides as a Library template named `name` (the same name saves a new version of it when only one set has it; otherwise a new entry). False when there are none or no name. */
export async function saveGuideSet(sessionId: string, source: Pick<DesignDoc, 'guides' | 'width' | 'height'>, name: string): Promise<boolean> {
  const n = name.trim();
  if (!n || !guideCount(source)) return false;
  // The Library save path stores a document of a session: a layer-less one carries the page size and the guides, then goes away.
  const tmp: DesignDoc = { ...createDoc(n, source.width, source.height), guides: { x: [...source.guides!.x], y: [...source.guides!.y] } };
  const keep = useStore.getState().sessions[sessionId]?.activeDocId;
  addDoc(sessionId, tmp);
  try {
    const description = describe(tmp.guides!), named = guideSetsOf().filter((s) => s.name === n), same = named.length === 1 ? named[0] : undefined;
    if (same) await saveItem({ subjectId: same.id, mode: 'overwrite', space: 'designer', by: 'user', sessionId, docId: tmp.id, description, label: 'Guide template' });
    else {
      await saveAsNew({ sessionId, docId: tmp.id, name: n, kind: 'moodboard', space: 'designer', by: 'user', description, label: 'Guide template', template: 'guides' });
    }
  } finally {
    deleteDoc(sessionId, tmp.id, { permanent: true });
    if (keep && getDoc(sessionId, keep)) selectDoc(sessionId, keep);
  }
  return true;
}

/** Remove the template (by entry id) from the Library (the callers confirm first). */
export async function removeGuideSet(id: string): Promise<void> {
  const entry = guideSetById(id);
  if (entry) await deleteItem(entry.id);
}

/** Replace the document's guides (not while they are locked) with the template's, scaled from the page size it was saved on to this page. One undo step. */
export async function applyGuideSet(sessionId: string, docId: string, id: string): Promise<boolean> {
  if (guidesLocked()) return false;
  const set = await guidesOfSet(id);
  if (!set || !getDoc(sessionId, docId) || guidesLocked()) return false;
  mutateDoc(sessionId, docId, (d) => {
    const kx = set.width > 0 ? d.width / set.width : 1, ky = set.height > 0 ? d.height / set.height : 1;
    return { ...d, updatedAt: Date.now(), guides: { x: set.x.map((v) => v * kx), y: set.y.map((v) => v * ky), ...(d.guides?.color ? { color: d.guides.color } : {}) } };
  });
  return true;
}
