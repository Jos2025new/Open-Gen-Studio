import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import { toast, useStore } from '../../store/store';
import { assetCanvas, getDoc, mutateDoc, placeAssetCanvas } from './actions';
import { createDoc, newVectorLayer, paintBox, unionBox } from './doc';
import { openHistoryGroup } from './history';
import { objectPicks, setObjectPicks } from './objectSelection';
import { fitInBox, pickedVectorShapes, picksBox } from './objectClipboard';
import { withoutObjects } from './objectOps';
import { placementError } from './rules';
import { storeDesignAsset } from './designAssets';
import { exportDoc } from './exportRaster';

/* What the object menu runs that needs the document or the Library: replace the picked objects with a Library image, and save them as a Library asset. */

/** Replace the picked shapes with a Library image placed in their joint box (bounding-box fit, centered). One undo step. Returns the new layer id. */
export async function replaceWithAsset(sessionId: string, docId: string, assetId: string): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  const hit = doc ? pickedVectorShapes(doc, objectPicks(docId)).filter((x) => !x.layer.locked) : [];
  if (!doc || !picksBox(hit.map((x) => x.shape))) { toast('Pick the object to replace first.', 'info'); return null; }
  const asset = useStore.getState().assets[assetId];
  if (!asset) return null;
  if (asset.kind !== 'image') {
    toast(placementError({ type: 'raster', name: 'Layer' }, 'video') ?? 'Only images can be placed on layers.', 'error');
    return null;
  }
  const canvas = await assetCanvas(assetId);
  const current = getDoc(sessionId, docId);
  const picks = objectPicks(docId);
  const curHit = current ? pickedVectorShapes(current, picks).filter((x) => !x.layer.locked) : [];
  const box = picksBox(curHit.map((x) => x.shape));
  if (!current || !box) return null;
  const group = openHistoryGroup(docId, { join: true });
  try {
    const layerId = placeAssetCanvas(sessionId, docId, assetId, canvas, 'new');
    const placed = layerId ? getDoc(sessionId, docId)?.layers.find((l) => l.id === layerId) : undefined;
    if (!layerId || placed?.type !== 'raster') { group.revert(); return null; }
    const rect = fitInBox(box, placed.pxWidth, placed.pxHeight);
    mutateDoc(sessionId, docId, (d) => ({
      ...d,
      layers: d.layers.map((l) => (l.id === layerId ? { ...l, ...rect } : withoutLayerObjects(l, picks))),
      activeLayerId: layerId,
    }));
    setObjectPicks(docId, null);
    return layerId;
  } finally { group.close(); }
}

const withoutLayerObjects = <L extends DesignDoc['layers'][number]>(l: L, picks: ReturnType<typeof objectPicks>): L => {
  const p = picks.find((q) => q.layerId === l.id);
  return p && !l.locked ? (withoutObjects(l, p.ids) as L) : l;
};

/** A document holding only these shapes at their painted box (stroke and blur included; origin 0,0), sized to it: what «Save to Assets» and «Copy as PNG» render. */
export function docOfShapes(shapes: readonly VectorShape[], name: string): DesignDoc | null {
  const box = unionBox(shapes.map(paintBox));
  if (!box) return null;
  const doc = createDoc(name, Math.max(1, Math.ceil(box.w)), Math.max(1, Math.ceil(box.h)));
  const layer: VectorLayer = { ...newVectorLayer('Shapes'), shapes: shapes.map((s) => ({ ...s, x: s.x - box.x, y: s.y - box.y }) as VectorShape) };
  return { ...doc, layers: [layer], activeLayerId: layer.id };
}

/** Save the picked shapes as a transparent PNG image asset of the Library. Returns the asset id. */
export async function savePicksAsAsset(sessionId: string, docId: string): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  const shapes = doc ? pickedVectorShapes(doc, objectPicks(docId)).map((x) => x.shape) : [];
  const tmp = docOfShapes(shapes, 'Object');
  if (!tmp) { toast('Pick the objects to save first.', 'info'); return null; }
  try {
    const blob = await exportDoc(tmp, 'image/png');
    const asset = await storeDesignAsset(sessionId, blob, tmp.width, tmp.height, 'design');
    toast('Saved to Library', 'success');
    return asset.id;
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Could not save to Library.', 'error');
    return null;
  }
}


/** Copy the picked shapes to the system clipboard as a transparent PNG (the image «Save to Assets» makes). True once the clipboard took it. */
export async function copyPicksAsPng(sessionId: string, docId: string): Promise<boolean> {
  const doc = getDoc(sessionId, docId);
  const tmp = docOfShapes(doc ? pickedVectorShapes(doc, objectPicks(docId)).map((x) => x.shape) : [], 'Object');
  if (!tmp) { toast('Pick the objects to copy first.', 'info'); return false; }
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') { toast('This browser cannot copy images to the clipboard.', 'error'); return false; }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': exportDoc(tmp, 'image/png') })]);
    toast('Copied as PNG', 'success');
    return true;
  } catch {
    toast('Could not copy the image to the clipboard.', 'error');
    return false;
  }
}
