import type { DesignDoc } from '../../engine/types';
import { toast, useStore } from '../../store/store';
import { clearSelected, getSelection, selectedCrop } from '../../engine/design/pixelSelection';
import { activeLayer } from '../../engine/design/doc';
import { uploadFiles } from '../../engine/actions';
import { getDoc, openAssetInDesigner, placeAsset } from '../../engine/design/actions';
import { cloneCanvas, getBuffer } from '../../engine/design/raster';
import { canvasToBlob } from '../../lib/media';
import { offBoard } from './boardKey';
import { clearObjectClipboard, copyObjects, isHeldSvg, pasteObjects } from '../../engine/design/objectClipboard';

/** Copy the picked shapes as objects (internal clipboard) and as SVG text: into the clipboard event when there is one, else with the clipboard API. False when no vector shape is picked. */
export function copyPickedObjects(sessionId: string, docId: string, e?: ClipboardEvent): boolean {
  const svg = copyObjects(sessionId, docId);
  if (svg === null) return false;
  if (e) { e.preventDefault(); e.clipboardData?.setData('text/plain', svg); } else void navigator.clipboard?.writeText(svg).catch(() => undefined);
  toast('Object copied', 'success');
  return true;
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
  const paste = (e: ClipboardEvent) => {
    if (e.defaultPrevented || !allowed() || inField(e)) return;
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      // Text only: shapes copied with Ctrl+C / «Copy object» (their SVG is the text) paste back into the document.
      const docNow = resolveDoc();
      if (docNow && isHeldSvg(e.clipboardData?.getData('text/plain') ?? '') && pasteObjects(sessionId, docNow.id)) e.preventDefault();
      return;
    }
    clearObjectClipboard();
    e.preventDefault();
    const targetDocId = resolveDoc()?.id;
    void (async () => {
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
    })().catch((err) => toast(err instanceof Error ? err.message : 'Could not paste image.', 'error'));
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
  document.addEventListener('paste', paste);
  document.addEventListener('copy', copy);
  document.addEventListener('cut', copy);
  return () => { document.removeEventListener('paste', paste); document.removeEventListener('copy', copy); document.removeEventListener('cut', copy); };
}
