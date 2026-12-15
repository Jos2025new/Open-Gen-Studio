import { setDoc, useStore } from '../store/store';
import { addDoc, getDoc, mutateDoc } from './design/actions';
import { cloneLayer, translateLayer } from './design/doc';
import { activePageOf, DEFAULT_PAGE_GAP, pagesOf } from './design/pages';
import {
  addPage, ownerPageOfBox, removePageObjects, resizePage, safeLayerBox, setPageBackground, vectorShapeOwnerMap,
} from './design/pageOps';
import { strokeBox } from './design/strokes';
import { saveAsNew, copyDocPixels, readKitVersion, expectedRasterIds } from './libraryVersions';
import { remapDoc, withCleanup } from './librarySnapshot';
import { dropHistory } from './design/history';
import type { DesignDoc, Layer, Page, Subject } from './types';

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

function partitionTemplateLayers(layers: readonly Layer[], srcPages: readonly Page[]): Map<string, Layer[]> {
  const byPage = new Map<string, Layer[]>(srcPages.map((p) => [p.id, []]));
  const firstId = srcPages[0].id;
  if (srcPages.length <= 1) {
    byPage.set(firstId, [...layers]);
    return byPage;
  }
  for (const l of layers) {
    if (l.type === 'vector' && !l.pixelMask) {
      const owners = vectorShapeOwnerMap(l.shapes, srcPages);
      for (const pg of srcPages) {
        const shapes = l.shapes.filter((sh) => (owners.get(sh.id) ?? firstId) === pg.id);
        const strokes = (l.strokes ?? []).filter((st) => (ownerPageOfBox(strokeBox(st), srcPages)?.id ?? firstId) === pg.id);
        if (shapes.length || strokes.length) {
          byPage.get(pg.id)!.push({ ...l, shapes, ...(l.strokes ? { strokes } : {}) });
        }
      }
      continue;
    }
    const owner = ownerPageOfBox(safeLayerBox(l), srcPages)?.id ?? firstId;
    byPage.get(owner)!.push(l);
  }
  return byPage;
}

/** Number of pages saved inside a Library template (1 when single-page or unreadable). */
export async function inspectTemplatePages(subjectId: string): Promise<number> {
  try {
    const { snap } = await loadTemplateSnap(subjectId);
    return pagesOf(snap.doc!).length;
  } catch {
    return 1;
  }
}

export interface ApplyTemplateOptions {
  /** Replace existing objects on the target page instead of stacking (default: true). */
  replace?: boolean;
  /** When the template has multiple pages, append pages 2..N as new non-overlapping pages (default: true). */
  addExtraPages?: boolean;
}

/**
 * Apply a saved Library template onto an existing page (1 undo step):
 * - replaces existing objects owned by `pageId` (so applying twice never stacks duplicates),
 * - resizes `pageId` and sets its background to match the template's first page,
 * - for multi-page templates, appends pages 2..N as new pages to the right of existing pages (never overlapping neighbors).
 */
export async function applyTemplateToPage(
  sessionId: string,
  docId: string,
  pageId: string,
  subjectId: string,
  opts: ApplyTemplateOptions = {},
): Promise<void> {
  if (!getDoc(sessionId, docId)) throw new Error('No document to apply template to.');
  const { snap } = await loadTemplateSnap(subjectId);
  const replace = opts.replace ?? true;
  const addExtraPages = opts.addExtraPages ?? true;
  await withCleanup(async (written) => {
    const px = (await copyDocPixels(snap.doc!, null, expectedRasterIds(snap), written)).map;
    if (!getDoc(sessionId, docId)) throw new Error('Document no longer exists.');
    const remapped = remapDoc(snap.doc!, px, { newDocId: true });
    const srcPages = pagesOf(remapped);
    const srcP1 = srcPages[0];
    const partitioned = partitionTemplateLayers(remapped.layers, srcPages);
    const freshLayer = (l: Layer, dx: number, dy: number): Layer => {
      // Raster layers already received fresh pixel-mapped IDs from remapDoc; clone non-raster layers for fresh IDs & shape IDs and drop dangling folder refs.
      const base = l.type === 'raster' ? { ...l, groupId: undefined } : { ...cloneLayer(l), name: l.name, groupId: undefined };
      return translateLayer(base, dx, dy);
    };
    mutateDoc(sessionId, docId, (d) => {
      const pg = pagesOf(d).find((p) => p.id === pageId) ?? activePageOf(d);
      let next = replace ? removePageObjects(d, pg.id) : d;
      next = resizePage(next, pg.id, srcP1.width, srcP1.height);
      next = setPageBackground(next, pg.id, srcP1.background);
      const addedLayers: Layer[] = (partitioned.get(srcP1.id) ?? []).map((l) => freshLayer(l, pg.x - srcP1.x, pg.y - srcP1.y));

      if (addExtraPages && srcPages.length > 1) {
        let cursorX = Math.max(...pagesOf(next).map((p) => p.x + p.width)) + DEFAULT_PAGE_GAP;
        const baseY = pg.y;
        for (const extraSrc of srcPages.slice(1)) {
          const created = addPage(next, {
            x: cursorX,
            y: baseY,
            width: extraSrc.width,
            height: extraSrc.height,
            background: extraSrc.background,
          });
          next = created.doc;
          const extraPg = created.page;
          cursorX = extraPg.x + extraPg.width + DEFAULT_PAGE_GAP;
          for (const l of partitioned.get(extraSrc.id) ?? []) {
            addedLayers.push(freshLayer(l, extraPg.x - extraSrc.x, extraPg.y - extraSrc.y));
          }
        }
        next = { ...next, activePageId: pg.id };
      }

      return { ...next, layers: [...next.layers, ...addedLayers], activeLayerId: addedLayers.at(-1)?.id ?? next.activeLayerId };
    });
  });
}
