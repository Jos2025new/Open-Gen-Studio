import type { DesignDoc } from '../types';
import { createDoc } from './doc';
import { addDoc, getDoc, sessionDocs } from './docActions';
import { ensureBuffers } from './raster';
import { copyOf } from './knifeCut';
import { exportDoc } from './render';

/*
 * Document-level creation behind the page icons on the stage (and the base of a future "Pages" feature): a new
 * artboard like the current one, a duplicate with its own ids and pixels, and the flattened page on the clipboard.
 */

/** A new empty document with the size, background and paint mode of `docId`, added after it and made active. */
export function newArtboardLike(sessionId: string, docId: string): DesignDoc | null {
  const from = getDoc(sessionId, docId);
  if (!from) return null;
  const doc = { ...createDoc(`Design ${sessionDocs(sessionId).length + 1}`, from.width, from.height, from.background), ...(from.backgroundToken ? { backgroundToken: from.backgroundToken } : {}), ...(from.paintMode ? { paintMode: from.paintMode } : {}) };
  addDoc(sessionId, doc);
  return doc;
}

/** A copy of the document (new ids, copied pixels, no Library link) named "<name> copy", made active. */
export async function duplicateDoc(sessionId: string, docId: string): Promise<DesignDoc | null> {
  const from = getDoc(sessionId, docId);
  if (!from) return null;
  const copy = await copyOf(from, `${from.name} copy`);
  addDoc(sessionId, copy);
  return copy;
}

/** The flattened page as a PNG on the system clipboard. Rejects with a readable message when it cannot. */
export async function copyDocImage(sessionId: string, docId: string): Promise<void> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No document to copy.');
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot copy images to the clipboard.');
  await ensureBuffers(doc.layers);
  const png = await exportDoc(doc, 'image/png');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
