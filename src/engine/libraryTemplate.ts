import { setDoc, useStore } from '../store/store';
import { addDoc, getDoc, mutateDoc } from './design/actions';
import { cloneLayer, translateLayer } from './design/doc';
import { activePageOf, pagesOf } from './design/pages';
import { resizePage, setPageBackground } from './design/pageOps';
import { saveAsNew, copyDocPixels, readKitVersion, expectedRasterIds } from './libraryVersions';
import { remapDoc, withCleanup } from './librarySnapshot';
import { dropHistory } from './design/history';
import type { DesignDoc, Layer, Subject } from './types';

/* Document templates: Library entries (moodboard kind) flagged `template`. They reuse the Library save path;
   "From template" copies the saved document into a NEW one (new ids, new pixel blobs) and leaves the entry untouched. */

const isTemplate = (s: Pick<Subject, 'template'>): boolean => s.template === true;
export const templatesOf = (library: readonly Subject[]): Subject[] => library.filter((s) => isTemplate(s) && s.versionId);

async function loadTemplateSnap(subjectId: string) {
  const subject = useStore.getState().library.find((s) => s.id === subjectId);
  if (!subject?.versionId) throw new Error('Template not found.');
  const snap = await readKitVersion(subject.versionId);
  if (!snap?.doc) throw new Error('This template has no saved document.');
  return { subject, snap };
}

/** Save the document as a template entry. The document itself is not left linked to it, so a later save never overwrites the template. */
export async function saveDocAsTemplate(sessionId: string, docId: string, name: string): Promise<Subject> {
  const before = getDoc(sessionId, docId);
  if (!before) throw new Error('No document to save.');
  const saved = await saveAsNew({ sessionId, docId, name, kind: 'moodboard', space: 'designer', by: 'user', label: 'Template', template: true });
  setDoc(sessionId, docId, (d) => {
    const { library: _l, ...rest } = d;
    return { ...rest, name: before.name, ...(before.library ? { library: before.library } : {}) };
  });
  return saved;
}

/** A new document copied from the template; the template entry is not linked or changed. */
export async function newDocFromTemplate(sessionId: string, subjectId: string): Promise<DesignDoc> {
  const { subject, snap } = await loadTemplateSnap(subjectId);
  return withCleanup(async (written) => {
    const px = (await copyDocPixels(snap.doc!, null, expectedRasterIds(snap), written)).map;
    const doc = { ...remapDoc(snap.doc!, px, { newDocId: true }), name: subject.name, updatedAt: Date.now() };
    addDoc(sessionId, doc);
    dropHistory(doc.id);
    return getDoc(sessionId, doc.id) ?? doc;
  });
}

/** Apply a saved Library template onto an existing page: resizes the page, sets its background and places fresh-id template layers at the page's origin (1 undo step). */
export async function applyTemplateToPage(sessionId: string, docId: string, pageId: string, subjectId: string): Promise<void> {
  if (!getDoc(sessionId, docId)) throw new Error('No document to apply template to.');
  const { snap } = await loadTemplateSnap(subjectId);
  await withCleanup(async (written) => {
    const px = (await copyDocPixels(snap.doc!, null, expectedRasterIds(snap), written)).map;
    if (!getDoc(sessionId, docId)) throw new Error('Document no longer exists.');
    const remapped = remapDoc(snap.doc!, px, { newDocId: true });
    const srcP1 = pagesOf(remapped)[0];
    const freshLayer = (l: Layer, dx: number, dy: number): Layer => {
      // Raster layers already received fresh pixel-mapped IDs from remapDoc; clone non-raster layers for fresh IDs & shape IDs and drop dangling folder refs.
      const base = l.type === 'raster' ? { ...l, groupId: undefined } : { ...cloneLayer(l), name: l.name, groupId: undefined };
      return translateLayer(base, dx, dy);
    };
    mutateDoc(sessionId, docId, (d) => {
      const pg = pagesOf(d).find((p) => p.id === pageId) ?? activePageOf(d);
      let next = resizePage(d, pg.id, srcP1.width, srcP1.height);
      next = setPageBackground(next, pg.id, srcP1.background);
      const shifted = remapped.layers.map((l) => freshLayer(l, pg.x - srcP1.x, pg.y - srcP1.y));
      return { ...next, layers: [...next.layers, ...shifted], activeLayerId: shifted.at(-1)?.id ?? next.activeLayerId };
    });
  });
}
