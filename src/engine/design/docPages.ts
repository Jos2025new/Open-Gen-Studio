import type { DesignDoc, Layer } from '../types';
import { setDoc } from '../../store/store';
import { cloneLayer } from './doc';
import { addDoc, getDoc, newBlankDoc } from './docActions';
import { copyLayerPixels, ensureBuffers } from './raster';
import { uid } from '../../lib/id';
import { activePageOf } from './pages';
import { exportSinglePage } from './pagesExport';

/*
 * Document-level creation behind the page icons on the stage (and the base of a future "Pages" feature): a new
 * artboard like the current one, a duplicate with its own ids and pixels, and the flattened page on the clipboard.
 */

/** A new empty document with the size, background and paint mode of `docId`, added after it and made active. */
export function newArtboardLike(sessionId: string, docId: string): DesignDoc | null {
  const from = getDoc(sessionId, docId);
  if (!from) return null;
  const ap = activePageOf(from);
  const doc = newBlankDoc(sessionId, { label: 'Design', width: ap.width, height: ap.height, background: ap.background });
  const same = { ...(from.backgroundToken ? { backgroundToken: from.backgroundToken } : {}), ...(from.paintMode ? { paintMode: from.paintMode } : {}) };
  setDoc(sessionId, doc.id, (d) => ({ ...d, ...same }));
  return getDoc(sessionId, doc.id) ?? doc;
}

/** A copy of a document: new ids for it and its layers, raster pixels (and paint bases) copied, no Library link. Loads unloaded pixels first. */
export async function copyOf(doc: DesignDoc, name: string): Promise<DesignDoc> {
  await ensureBuffers(doc.layers);
  const layers = doc.layers.map((l) => {
    const keep = { ...cloneLayer(l), name: l.name } as Layer;
    copyLayerPixels(l, keep);
    return keep;
  });
  const active = doc.layers.findIndex((l) => l.id === doc.activeLayerId), now = Date.now();
  return { ...doc, id: uid('doc'), name, layers, activeLayerId: layers[active]?.id ?? null, library: undefined, board: undefined, lastExport: undefined, createdAt: now, updatedAt: now };
}

/** A copy of the document (new ids, copied pixels, no Library link) named "<name> copy", made active. */
export async function duplicateDoc(sessionId: string, docId: string): Promise<DesignDoc | null> {
  const from = getDoc(sessionId, docId);
  if (!from) return null;
  const copy = await copyOf(from, `${from.name} copy`);
  if (!getDoc(sessionId, docId)) return null;
  addDoc(sessionId, copy);
  return copy;
}

/** The flattened active page as a PNG on the system clipboard. Rejects with a readable message when it cannot. */
export async function copyDocImage(sessionId: string, docId: string): Promise<void> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No document to copy.');
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot copy images to the clipboard.');
  await ensureBuffers(doc.layers);
  const { bytes } = await exportSinglePage(doc, activePageOf(doc).id, { format: 'png' });
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': bytes })]);
}
