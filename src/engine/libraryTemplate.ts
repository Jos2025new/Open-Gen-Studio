import { setDoc, useStore } from '../store/store';
import { addDoc, getDoc } from './design/actions';
import { saveAsNew, copyDocPixels, readKitVersion, expectedRasterIds } from './libraryVersions';
import { remapDoc, withCleanup } from './librarySnapshot';
import { dropHistory } from './design/history';
import type { DesignDoc, Subject } from './types';

/* Document templates: Library entries (moodboard kind) flagged `template`. They reuse the Library save path;
   "From template" copies the saved document into a NEW one (new ids, new pixel blobs) and leaves the entry untouched. */

export const isTemplate = (s: Pick<Subject, 'template'>): boolean => s.template === true;
export const templatesOf = (library: readonly Subject[]): Subject[] => library.filter((s) => isTemplate(s) && s.versionId);

/** Save the document as a template entry. The document itself is not left linked to it, so a later save never overwrites the template. */
export async function saveDocAsTemplate(sessionId: string, docId: string, name: string): Promise<Subject> {
  const before = getDoc(sessionId, docId);
  if (!before) throw new Error('No document to save.');
  const saved = await saveAsNew({ sessionId, docId, name, kind: 'moodboard', space: 'designer', by: 'user', label: 'Template' });
  useStore.setState((st) => ({ library: st.library.map((s) => (s.id === saved.id ? { ...s, template: true } : s)) }));
  setDoc(sessionId, docId, (d) => {
    const { library: _l, ...rest } = d;
    return { ...rest, name: before.name, ...(before.library ? { library: before.library } : {}) };
  });
  return { ...saved, template: true };
}

/** A new document copied from the template; the template entry is not linked or changed. */
export async function newDocFromTemplate(sessionId: string, subjectId: string): Promise<DesignDoc> {
  const subject = useStore.getState().library.find((s) => s.id === subjectId);
  if (!subject?.versionId) throw new Error('Template not found.');
  const snap = await readKitVersion(subject.versionId);
  if (!snap?.doc) throw new Error('This template has no saved document.');
  return withCleanup(async (written) => {
    const px = (await copyDocPixels(snap.doc!, null, expectedRasterIds(snap), written)).map;
    const doc = { ...remapDoc(snap.doc!, px, { newDocId: true }), name: subject.name, updatedAt: Date.now() };
    addDoc(sessionId, doc);
    dropHistory(doc.id);
    return getDoc(sessionId, doc.id) ?? doc;
  });
}
