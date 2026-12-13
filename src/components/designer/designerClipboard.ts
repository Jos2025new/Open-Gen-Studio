import type { DesignDoc } from '../../engine/types';
import { toast, useStore } from '../../store/store';
import { clearSelected, getSelection, selectedCrop } from '../../engine/design/pixelSelection';
import { activeLayer } from '../../engine/design/doc';
import { uploadFiles } from '../../engine/actions';
import { getDoc, openAssetInDesigner, placeAsset } from '../../engine/design/actions';
import { cloneCanvas, getBuffer } from '../../engine/design/raster';
import { canvasToBlob } from '../../lib/media';
import { offBoard } from './boardKey';
import { clearObjectClipboard, copyObjects, isSvgText, pasteObjects, pasteSvgText, type PasteAt } from '../../engine/design/objectClipboard';
import { visibleDocRect } from '../../engine/design/snapSession';
import { getStageViewSnapshot } from './stageViewBus';

/** Copy the picked shapes as objects (internal clipboard) and as SVG text: into the clipboard event when there is one, else with the clipboard API. False when no vector shape is picked. */
export function copyPickedObjects(sessionId: string, docId: string, e?: ClipboardEvent): boolean {
  const svg = copyObjects(sessionId, docId);
  if (svg === null) return false;
  if (e) { e.preventDefault(); e.clipboardData?.setData('text/plain', svg); toast('Object copied', 'success'); return true; }
  // From the menu: «copied» only once the system clipboard took the text; the shapes stay held for «Paste object» either way.
  if (!navigator.clipboard?.writeText) { toast('Object copied inside OGS only (no clipboard access).', 'info'); return true; }
  void navigator.clipboard.writeText(svg).then(() => toast('Object copied', 'success'), () => toast('Object copied inside OGS only (the clipboard was refused).', 'info'));
  return true;
}

/** The part of the page on screen for this document, in page units (null when the stage shows another one). */
function viewBox(docId: string): PasteAt['view'] {
  const snap = getStageViewSnapshot();
  if (snap.docId !== docId) return null;
  const r = visibleDocRect(snap.view, snap.size);
  return { x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 };
}

/** Paste images from the system clipboard: into the document, or (no document) open the first as one. */
async function pasteImages(sessionId: string, targetDocId: string | undefined, files: File[]): Promise<void> {
  clearObjectClipboard();
  const ids = await uploadFiles(files);
  if (useStore.getState().activeSessionId !== sessionId) return;
  if (!targetDocId) {
    if (!ids.length) return;
    await openAssetInDesigner(sessionId, ids[0]);
    const newDocId = useStore.getState().sessions[sessionId]?.activeDocId;
    if (newDocId) for (const id of ids.slice(1)) await placeAsset(sessionId, newDocId, id, 'new');
  } else if (getDoc(sessionId, targetDocId)) {
    for (const id of ids) await placeAsset(sessionId, targetDocId, id, 'new');
  }
}

const pasteFailed = (err: unknown) => toast(err instanceof Error ? err.message : 'Could not paste.', 'error');

/**
 * «Paste object» of the menu: what Ctrl+V does, read with the clipboard API (an image, an SVG as shapes; other text
 * does nothing). When the browser refuses to read, the shapes OGS copied last are pasted.
 */
export async function pasteFromSystemClipboard(sessionId: string, docId: string, inPlace = false): Promise<void> {
  const at: PasteAt = { inPlace, view: viewBox(docId) };
  const clip = navigator.clipboard;
  let read: { items: ClipboardItems } | { text: string };
  try {
    if (clip?.read) read = { items: await clip.read() };
    else if (clip?.readText) read = { text: await clip.readText() };
    else { pasteObjects(sessionId, docId, at); return; }
  } catch (err) {
    // Only a refused read falls back to the shapes OGS copied last; any other failure is said, never pasted twice.
    if (err instanceof DOMException && err.name === 'NotAllowedError') pasteObjects(sessionId, docId, at);
    else pasteFailed(err);
    return;
  }
  try {
    if ('text' in read) { await pasteSvgText(sessionId, docId, read.text, at); return; }
    for (const item of read.items) {
      const image = item.types.find((t) => t.startsWith('image/'));
      if (image) { const blob = await item.getType(image); await pasteImages(sessionId, docId, [new File([blob], 'pasted', { type: image })]); return; }
      if (item.types.includes('text/plain')) { await pasteSvgText(sessionId, docId, await (await item.getType('text/plain')).text(), at); return; }
    }
  } catch (err) { pasteFailed(err); }
}

/**
 * Paste, copy and cut of images for a design, on the document. The full Designer registers it always; Studio's embedded
 * one passes `allowed` (focus inside the board), so the chat composer's clipboard is never taken. Returns the cleanup.
 */
export function designerClipboard(
  sessionId: string,
  doc: DesignDoc | undefined | (() => DesignDoc | undefined),
  allowed: () => boolean = () => true,
): () => void {
  const resolveDoc = () => (typeof doc === 'function' ? doc() : doc);
  const inField = (e: Event) => offBoard(e) || (e.target instanceof Element && !!e.target.closest('[contenteditable]:not([contenteditable="false"])'));
  // Ctrl+Shift+V pastes in place: the key comes before its paste event, so it is noted here.
  // Cleared on the next key release, or after a moment, so it can never stay set for a later paste.
  let inPlace = false, clearAt: ReturnType<typeof setTimeout> | undefined;
  const key = (e: KeyboardEvent) => {
    if (e.type === 'keyup') { inPlace = false; return; }
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'v') return;
    inPlace = e.shiftKey && !e.altKey;
    clearTimeout(clearAt);
    clearAt = setTimeout(() => { inPlace = false; }, 500);
  };
  const paste = (e: ClipboardEvent) => {
    const here = inPlace;
    inPlace = false;
    if (e.defaultPrevented || !allowed() || inField(e)) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      // Text: an SVG (copied here or in another app) pastes as shapes; other text does nothing.
      const docNow = resolveDoc(), text = e.clipboardData?.getData('text/plain') ?? '';
      if (!docNow || !isSvgText(text)) return;
      e.preventDefault();
      void pasteSvgText(sessionId, docNow.id, text, { inPlace: here, view: viewBox(docNow.id) }).catch(pasteFailed);
      return;
    }
    e.preventDefault();
    void pasteImages(sessionId, resolveDoc()?.id, files).catch(pasteFailed);
  };
  /** Writes the image; `then` runs only once the clipboard has confirmed it (a cut erases then, never before). */
  const toClipboard = (canvas: HTMLCanvasElement, done: string, then?: () => boolean | void) => {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') { toast('This browser cannot copy images to the clipboard.', 'error'); return false; }
    void navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasToBlob(canvas, 'image/png') })])
      .then(() => { if (then?.() !== false) toast(done, 'success'); })
      .catch(() => toast('Could not copy image to the clipboard.', 'error'));
    return true;
  };
  const copy = (e: ClipboardEvent) => {
    const curDoc = resolveDoc();
    if (e.defaultPrevented || !allowed() || inField(e) || window.getSelection()?.toString() || !curDoc) return;
    // Picked shapes on a vector layer win over a leftover pixel selection: copy them as objects.
    if (e.type === 'copy' && activeLayer(curDoc)?.type === 'vector' && copyPickedObjects(sessionId, curDoc.id, e)) return;
    // With a pixel selection: only the selected pixels of the active layer (Ctrl+X also erases them).
    const selAtCopy = getSelection(curDoc.id);
    if (selAtCopy) {
      e.preventDefault();
      const crop = selectedCrop(curDoc);
      if (typeof crop === 'string') { toast(crop, 'error'); return; }
      const targetDocId = curDoc.id;
      const inStoreAtCopy = !!getDoc(sessionId, targetDocId);
      const targetLayer = activeLayer(curDoc);
      const targetLayerId = targetLayer?.id;
      const targetRev = targetLayer && 'rev' in targetLayer ? targetLayer.rev : undefined;
      toClipboard(crop, e.type === 'cut' ? 'Selection cut' : 'Selection copied', e.type === 'cut' ? () => {
        if (!inStoreAtCopy) {
          const err = clearSelected(sessionId, curDoc);
          if (err) { toast(err, 'error'); return false; }
          return;
        }
        const liveDoc = getDoc(sessionId, targetDocId);
        const layer = liveDoc && targetLayerId ? liveDoc.layers.find((l) => l.id === targetLayerId) : undefined;
        const liveRev = layer && 'rev' in layer ? layer.rev : undefined;
        if (!liveDoc || !layer || !layer.visible || layer.locked || liveRev !== targetRev || getSelection(targetDocId) !== selAtCopy) {
          toast('Selection changed — copied to clipboard, cut aborted.', 'info');
          return false;
        }
        const err = clearSelected(sessionId, liveDoc.activeLayerId === layer.id ? liveDoc : { ...liveDoc, activeLayerId: layer.id });
        if (err) { toast(err, 'error'); return false; }
      } : undefined);
      return;
    }
    if (e.type === 'cut') return;
    // Picked shapes: copy them as objects (internal clipboard) and as SVG text.
    if (copyPickedObjects(sessionId, curDoc.id, e)) return;
    const layer = activeLayer(curDoc);
    if (layer?.type !== 'raster') return;
    const buffer = getBuffer(layer.id);
    if (!buffer) { toast('Image pixels are still loading.', 'error'); return; }
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') { toast('This browser cannot copy images to the clipboard.', 'error'); return; }
    e.preventDefault();
    const png = canvasToBlob(cloneCanvas(buffer), 'image/png');
    void navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      .then(() => toast('Image copied', 'success'))
      .catch(() => toast('Could not copy image to the clipboard.', 'error'));
  };
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', key, true);
  document.addEventListener('paste', paste);
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  return () => { clearTimeout(clearAt); window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); document.removeEventListener('paste', paste); document.removeEventListener('copy', copy); document.removeEventListener('cut', copy); };
}
