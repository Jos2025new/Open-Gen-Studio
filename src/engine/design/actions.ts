import { uid } from '../../lib/id';
import { getAssetBlob } from '../../lib/idb';
import { blobToCanvas, createCanvas, ctx2d, fetchBlob } from '../../lib/media';
import type { Asset, DesignDoc, Layer, LayerStep, RasterLayer, OpId, AdvancedValue, ShapeSpec, StrokeSpec, TextStyle } from '../types';
import { setDoc, setUi, toast, useStore } from '../../store/store';
import * as D from './doc';
import { record } from './history';
import { storeDesignAsset } from './designAssets';
import { withPaintBase, copyLayerPixels, ensureBuffers, getBuffer, setBuffer } from './raster';
import { composeRaster } from './rasterCompose';
import { DEFAULT_STROKE_STYLE, newStroke } from './strokes';
import { drawDoc, layerBox } from './render';
import { isProtectedImage, placementError } from './rules';
import { rebasePaintPixels } from './paintBounds';
import { importedAssetColorPatch } from '../color/profiles';
import { addDoc, getDoc, mutateDoc, sessionDocs } from './docActions';
import { activePageOf, pageAtPoint, pageForBox } from './pages';
import { readableTextColor } from './exportContrast';
import { unionBox, type Box } from './doc';

export { canvasToAsset } from './designAssets';
export { fxSummary } from '../fx/fxCommands';
export {
  sessionDocs, activeDoc, getDoc, mutateDoc, addDoc, selectDoc, newBlankDoc, ensureDoc, renameDoc, setDocMeta, deleteDoc,
  trashedDocs, restoreTrashedDoc, purgeTrashedDoc, emptyDocTrash,
  undoDoc, redoDoc, prunePicks, exportDocFile, saveDocToGallery,
} from './docActions';

const get = useStore.getState;

export async function assetCanvas(assetId: string): Promise<HTMLCanvasElement> {
  const asset = get().assets[assetId];
  if (!asset) throw new Error('Asset not found');
  let blob = await getAssetBlob(assetId);
  if (!blob && asset.remoteUrl) blob = await fetchBlob(asset.remoteUrl);
  if (!blob) throw new Error('Asset is not available offline');
  return blobToCanvas(blob);
}

/**
 * Place an image asset as raster pixels.
 * target: 'base' = layer 1 (bottom), 'new' = new layer above the active one,
 * 'replace' = the active raster layer, or a specific raster layer id.
 */
export async function placeAsset(sessionId: string, docId: string, assetId: string, target: 'base' | 'new' | 'replace' | string, name?: string): Promise<string | null> {
  const asset = get().assets[assetId];
  const doc = getDoc(sessionId, docId);
  if (!asset || !doc) return null;
  if (asset.kind !== 'image') {
    toast(placementError({ type: 'raster', name: 'Layer' }, 'video') ?? 'Only images can be placed on layers.', 'error');
    return null;
  }
  let targetLayer: Layer | undefined;
  if (target === 'replace') {
    targetLayer = D.activeLayer(doc) ?? undefined;
    if (!targetLayer) target = 'new';
  } else if (target !== 'base' && target !== 'new') {
    targetLayer = doc.layers.find((l) => l.id === target);
  }
  if (targetLayer && targetLayer.type !== 'raster') {
    toast(placementError(targetLayer, 'image')!, 'error');
    return null;
  }
  return placeAssetCanvas(sessionId, docId, assetId, await assetCanvas(assetId), target, name, targetLayer);
}

export function placeAssetCanvas(sessionId: string, docId: string, assetId: string, canvas: HTMLCanvasElement, target: string, name?: string, targetLayer?: Layer): string | null {
  const current = getDoc(sessionId, docId);
  if (!current) return null;
  const { docColor: nextDocColor, layerColor: lColor } = importedAssetColorPatch(current, get().assets[assetId], current.layers.length === 0);
  record(current);
  if (target === 'base') {
    const base = current.layers[0];
    if (base && base.type === 'raster' && !base.locked) {
      // Replace layer 1 pixels, fitted to cover the canvas.
      setBuffer(base.id, canvas);
      const rect = D.fitRect(current.width, current.height, canvas.width, canvas.height, 'cover');
      setDoc(sessionId, docId, (d) =>
        D.updateLayer(nextDocColor ? { ...d, color: nextDocColor } : d, base.id, { ...rect, paintBaseId: undefined, paintStrokes: undefined, pxWidth: canvas.width, pxHeight: canvas.height, rev: base.rev + 1, sourceAssetId: assetId, ...(lColor ? { color: lColor } : {}), name: name ?? base.name }),
      );
      setDoc(sessionId, docId, (d) => ({ ...d, activeLayerId: base.id }));
      return base.id;
    }
    const rect = D.fitRect(current.width, current.height, canvas.width, canvas.height, 'cover');
    const layer = { ...D.newRasterLayer(name ?? 'Background', rect, { width: canvas.width, height: canvas.height }, assetId), ...(lColor ? { color: lColor } : {}) };
    setBuffer(layer.id, canvas);
    setDoc(sessionId, docId, (d) => D.insertLayer(nextDocColor ? { ...d, color: nextDocColor } : d, layer, 'base'));
    return layer.id;
  }
  if (targetLayer && targetLayer.type === 'raster') {
    if (targetLayer.locked) {
      toast(`"${targetLayer.name}" is locked.`, 'error');
      return null;
    }
    setBuffer(targetLayer.id, canvas);
    const rect = { x: targetLayer.x, y: targetLayer.y, width: targetLayer.width, height: (targetLayer.width * canvas.height) / canvas.width };
    setDoc(sessionId, docId, (d) => D.updateLayer(nextDocColor ? { ...d, color: nextDocColor } : d, targetLayer!.id, { ...rect, paintBaseId: undefined, paintStrokes: undefined, pxWidth: canvas.width, pxHeight: canvas.height, rev: targetLayer!.rev + 1, sourceAssetId: assetId, ...(lColor ? { color: lColor } : {}) }));
    return targetLayer.id;
  }
  const rect = current.layers.length
    ? D.fitRect(current.width, current.height, canvas.width, canvas.height, 'contain')
    : D.fitRect(current.width, current.height, canvas.width, canvas.height, 'cover');
  const layer = { ...D.newRasterLayer(name ?? `Image ${current.layers.length + 1}`, rect, { width: canvas.width, height: canvas.height }, assetId), ...(lColor ? { color: lColor } : {}) };
  setBuffer(layer.id, canvas);
  setDoc(sessionId, docId, (d) => D.insertLayer(nextDocColor ? { ...d, color: nextDocColor } : d, layer, current.layers.length ? 'above' : 'base'));
  return layer.id;
}

/** Open an image asset as a new document whose layer 1 is that image. */
export async function openAssetInDesigner(sessionId: string, assetId: string): Promise<void> {
  const asset = get().assets[assetId];
  if (!asset) return;
  if (asset.kind !== 'image') {
    toast('Extract a frame first: designer layers hold images, text and shapes.', 'error');
    return;
  }
  const scale = Math.min(1, 4096 / Math.max(asset.width, asset.height));
  const doc = D.createDoc(`Design ${sessionDocs(sessionId).length + 1}`, Math.round(asset.width * scale), Math.round(asset.height * scale), null);
  addDoc(sessionId, doc);
  setUi({ workspace: 'designer', panel: null, lightbox: null });
  await placeAsset(sessionId, doc.id, assetId, 'base', 'Layer 1');
}

export function addTextLayer(sessionId: string, docId: string, text: string, pos: { x: number; y: number; width: number }, style: Partial<TextStyle>, name?: string): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  const layer = D.newTextLayer(name ?? (text.split('\n')[0].slice(0, 24) || 'Text'), text, pos, style);
  mutateDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'top'));
  return layer.id;
}

/** After moving or scaling a painted layer, redraw it onto a page-sized buffer again, so later brush strokes
    anywhere on the page are not clipped by the moved layer's edges. Images keep their own frame. */
export function rebasePaintLayer(sessionId: string, docId: string, layerId: string): void {
  const doc = getDoc(sessionId, docId);
  const l = doc?.layers.find((x) => x.id === layerId);
  if (!doc || !l || l.type !== 'raster' || l.sourceAssetId) return;
  const next = rebasePaintPixels(l, doc);
  if (next) mutateDoc(sessionId, docId, (d) => ({ ...d, layers: d.layers.map((x) => x.id === l.id ? next : x) }), { record: false });
}

export function addVectorLayer(sessionId: string, docId: string, shapes: ShapeSpec[], name = 'Shapes'): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  const layer = D.newVectorLayer(name, shapes);
  mutateDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'top'));
  return layer.id;
}

export function addEmptyLayer(sessionId: string, docId: string, type: Layer['type']): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  let layer: Layer;
  const n = doc.layers.length + 1;
  const ap = activePageOf(doc);
  if (type === 'raster') {
    layer = D.newRasterLayer(`Layer ${n}`, { x: ap.x, y: ap.y, width: ap.width, height: ap.height }, { width: ap.width, height: ap.height });
    setBuffer(layer.id, (() => {
      const c = document.createElement('canvas');
      c.width = ap.width;
      c.height = ap.height;
      return c;
    })());
  } else if (type === 'vector') {
    layer = D.newVectorLayer(`Shapes ${n}`);
  } else {
    const ui = get().ui.text;
    const color = get().ui.textColorCustom ? ui.color : readableTextColor(ui.color, ap.background);
    layer = D.newTextLayer(`Text ${n}`, 'Your text', { x: ap.x + ap.width * 0.1, y: ap.y + ap.height * 0.1, width: 0 }, { ...ui, color, fontSize: Math.round(ap.width / 12) });
  }
  mutateDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'above'));
  return layer.id;
}

/**
 * Raster layer the brush should paint on: the active layer when it accepts strokes,
 * else the unlocked paint layer right above it, else a new doc-sized "Paint" layer.
 * The caller records history, so the new layer and its first stroke undo together.
 */
/**
 * Drawing on a hidden or locked active layer goes to a new layer (as Graphite does); this says so where it can be seen and offers
 * to show or unlock the skipped layer. Inkscape blocks the stroke with a status-bar message instead; we keep the stroke.
 */
export function noticeSkippedLayer(sessionId: string, docId: string, skipped: Layer | null | undefined): void {
  if (!skipped || (skipped.visible && !skipped.locked)) return;
  const hidden = !skipped.visible;
  toast(`“${skipped.name}” is ${hidden ? 'hidden' : 'locked'}: you drew on another layer.`, 'info', 6000, {
    label: hidden ? 'Show layer' : 'Unlock',
    run: () => patchLayer(sessionId, docId, skipped.id, hidden ? { visible: true } : { locked: false }, { record: true }),
  });
}

/**
 * Single source of truth for finding the raster layer a brush or eraser stroke lands on (used by StagePaintCommit and ensurePaintLayer).
 * When `at` falls on a page, prefers a raster layer covering `at` on that page (so painting/erasing on Page 2 targets Page 2 instead of silently hitting Page 1).
 */
export function resolvePaintTarget(doc: DesignDoc, erase: boolean, at?: { x: number; y: number }): RasterLayer | null {
  const act = D.activeLayer(doc);
  const hitPg = at ? pageAtPoint(doc, at.x, at.y) : null;
  const editableRaster = (l: Layer | null | undefined): l is RasterLayer => !!l && l.type === 'raster' && !l.locked && l.visible && !isProtectedImage(l);
  const covers = (l: RasterLayer): boolean => !hitPg || !at || (
    at.x >= l.x && at.x <= l.x + l.width
    && at.y >= l.y && at.y <= l.y + l.height
  );
  if (erase) {
    if (editableRaster(act) && covers(act)) return act;
    if (hitPg) return [...doc.layers].reverse().find((l): l is RasterLayer => editableRaster(l) && covers(l)) ?? null;
    return null;
  }
  if (editableRaster(act) && covers(act)) return act;
  const above = act ? doc.layers[doc.layers.indexOf(act) + 1] : undefined;
  if (editableRaster(above) && !above.sourceAssetId && covers(above)) return above;
  if (hitPg) return [...doc.layers].reverse().find((l): l is RasterLayer => editableRaster(l) && !l.sourceAssetId && covers(l)) ?? null;
  return null;
}

export function ensurePaintLayer(sessionId: string, docId: string, at?: { x: number; y: number }): RasterLayer | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  const act = D.activeLayer(doc);
  const hitPg = at ? pageAtPoint(doc, at.x, at.y) : null;
  const existing = resolvePaintTarget(doc, false, at);
  if (existing) {
    if (existing.id !== act?.id) {
      setActiveLayer(sessionId, docId, existing.id);
      noticeSkippedLayer(sessionId, docId, act);
    }
    return existing;
  }
  const ap = hitPg ?? activePageOf(doc);
  const n = doc.layers.filter((l) => l.type === 'raster' && !l.sourceAssetId).length + 1;
  const layer = D.newRasterLayer(`Paint ${n}`, { x: ap.x, y: ap.y, width: ap.width, height: ap.height }, { width: ap.width, height: ap.height });
  setBuffer(layer.id, createCanvas(ap.width, ap.height));
  setDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'above'));
  noticeSkippedLayer(sessionId, docId, act);
  return layer;
}

export function setActiveLayer(sessionId: string, docId: string, layerId: string | null): void {
  setDoc(sessionId, docId, (d) => ({ ...d, activeLayerId: layerId }));
}

export function patchLayer(sessionId: string, docId: string, layerId: string, patch: Partial<Layer>, opts: { record?: boolean } = {}): void {
  mutateDoc(sessionId, docId, (d) => D.updateLayer(d, layerId, patch), opts);
}

export function deleteLayer(sessionId: string, docId: string, layerId: string): void {
  // Buffers stay in memory for undo; they are dropped from storage with the doc.
  mutateDoc(sessionId, docId, (d) => D.removeLayer(d, layerId));
}

/** Delete several layers at once (one undo step); locked ones stay. Returns how many were kept because locked. */
export function deleteLayers(sessionId: string, docId: string, layerIds: string[]): number {
  const doc = getDoc(sessionId, docId);
  if (!doc) return 0;
  const gone = layerIds.filter((id) => doc.layers.some((l) => l.id === id && !l.locked));
  if (gone.length) mutateDoc(sessionId, docId, (d) => gone.reduce((acc, id) => D.removeLayer(acc, id), d));
  return layerIds.length - gone.length;
}

/**
 * Layers drawn, as they show, into one new raster layer that takes the place of the first (bottom) one: what merge
 * down and rasterize do. The bottom layer is drawn with its own opacity (normal blend) so the result looks the same:
 * an opaque upper layer stays opaque over a half-transparent lower one. The result is at full opacity and keeps the
 * bottom layer's blend and folder; masks and FX between the layers are baked in, through the same renderer as the
 * view. One undo step.
 */
export async function flattenLayers(sessionId: string, docId: string, ids: string[], name?: string): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  const layers = doc?.layers.filter((l) => ids.includes(l.id)) ?? [];
  if (!doc || !layers.length) return null;
  if (layers.some((l) => l.locked)) { toast('Unlock the layers first.', 'error'); return null; }
  await ensureBuffers(layers);
  const current = getDoc(sessionId, docId);
  const curLayers = current?.layers.filter((l) => ids.includes(l.id)) ?? [];
  if (!current || curLayers.length !== layers.length) return null;
  if (curLayers.some((l) => l.locked)) { toast('Unlock the layers first.', 'error'); return null; }
  if (curLayers.some((l, i) => l.id !== layers[i].id || l.type !== layers[i].type)) return null;
  const [base, ...rest] = curLayers;
  // On the page the layers are on (page 1 at (0,0) for a legacy doc: drawn as before), with that page's size.
  const paged = !!(current.pages?.length || current.page1?.x || current.page1?.y);
  const pg = paged ? pageForBox(current, unionBox(curLayers.map(layerBox).filter((b): b is Box => !!b))) : activePageOf(current);
  const legacy = pg.x === 0 && pg.y === 0 && pg.width === current.width && pg.height === current.height;
  const c = createCanvas(pg.width, pg.height), cc = ctx2d(c);
  if (!legacy) cc.translate(-pg.x, -pg.y);
  // D20: drawn as they show, so a hidden layer adds nothing and the result is visible when any part was; all hidden
  // (rasterizing a hidden layer): drawn whole and kept hidden.
  const shown = curLayers.some((l) => l.visible);
  drawDoc(cc, { ...current, background: null, layers: [{ ...base, visible: shown ? base.visible : true, blend: 'normal' } as Layer, ...rest.map((l) => (shown ? l : { ...l, visible: true }))] }, legacy ? { resolution: 'document' } : { resolution: 'document', unclipped: true, viewport: { x: pg.x, y: pg.y, w: pg.width, h: pg.height } });
  const out: RasterLayer = { ...D.newRasterLayer(name ?? base.name, { x: pg.x, y: pg.y, width: pg.width, height: pg.height }, { width: pg.width, height: pg.height }), opacity: 1, blend: base.blend, visible: shown, groupId: base.groupId };
  out.merged = curLayers.flatMap((l) => (l.type === 'raster' ? [l.id, ...(l.merged ?? [])] : [l.id]));
  setBuffer(out.id, c);
  const gone = new Set(curLayers.map((l) => l.id));
  mutateDoc(sessionId, docId, (d) => ({ ...d, activeLayerId: out.id, layers: d.layers.flatMap((l) => (l.id === base.id ? [out] : gone.has(l.id) ? [] : [l])) }));
  return out.id;
}

/** Merge the layer into the one under it (Ctrl+E): the result takes the lower layer's place. */
export function mergeDown(sessionId: string, docId: string, layerId: string): Promise<string | null> {
  const doc = getDoc(sessionId, docId), i = doc?.layers.findIndex((l) => l.id === layerId) ?? -1;
  if (!doc || i < 1) return Promise.resolve(null);
  return flattenLayers(sessionId, docId, [doc.layers[i - 1].id, layerId]);
}

/** Text, shapes or lineart turned into pixels, as they show. */
export function rasterizeLayer(sessionId: string, docId: string, layerId: string): Promise<string | null> {
  return flattenLayers(sessionId, docId, [layerId]);
}

export function duplicateLayer(sessionId: string, docId: string, layerId: string): void {
  const doc = getDoc(sessionId, docId);
  const l = doc?.layers.find((x) => x.id === layerId);
  if (!doc || !l) return;
  const copy = D.cloneLayer(l);
  copyLayerPixels(l, copy);
  mutateDoc(sessionId, docId, (d) => ({ ...D.insertLayer({ ...d, activeLayerId: layerId }, copy, 'above') }));
}

export function moveLayer(sessionId: string, docId: string, layerId: string, dir: 1 | -1): void {
  mutateDoc(sessionId, docId, (d) => D.moveLayer(d, layerId, dir));
}

export function reorderLayer(sessionId: string, docId: string, layerId: string, toIndex: number): void {
  mutateDoc(sessionId, docId, (d) => D.reorderLayer(d, layerId, toIndex));
}

/** Snapshot a raster layer's pixels as an asset (input for operations and references). */
export async function layerToAsset(sessionId: string, docId: string, layerId: string): Promise<Asset> {
  const doc = getDoc(sessionId, docId);
  const layer = doc?.layers.find((l) => l.id === layerId);
  if (!layer) throw new Error('Layer not found');
  if (layer.type !== 'raster') throw new Error(placementError(layer, 'image') ?? 'Only raster layers hold pixels.');
  const buf = getBuffer(layer.id);
  if (!buf) throw new Error('Layer pixels are not loaded yet.');
  const blob = await new Promise<Blob>((resolve, reject) => buf.toBlob((b) => (b ? resolve(b) : reject(new Error('Export failed'))), 'image/png'));
  return storeDesignAsset(sessionId, blob, buf.width, buf.height, 'design');
}

/** Replace a raster layer's pixels with an asset produced by an operation. */
export function replaceLayerPixels(sessionId: string, docId: string, layerId: string, assetId: string): Promise<void>;
export function replaceLayerPixels(sessionId: string, docId: string, layerId: string, assetId: string, ready: HTMLCanvasElement): void;
export function replaceLayerPixels(sessionId: string, docId: string, layerId: string, assetId: string, ready?: HTMLCanvasElement): Promise<void> | void {
  const layer = getDoc(sessionId, docId)?.layers.find((l) => l.id === layerId);
  if (layer?.type !== 'raster') return ready ? undefined : Promise.resolve();
  const apply = (canvas: HTMLCanvasElement) => {
    const doc = getDoc(sessionId, docId);
    if (!doc) return;
    record(doc);
    setBuffer(layer.id, canvas);
    const rev = layer.rev + 1, height = ready ? layer.height : (layer.width * canvas.height) / canvas.width;
    setDoc(sessionId, docId, (d) => D.updateLayer(d, layer.id, { paintBaseId: undefined, paintStrokes: undefined, pxWidth: canvas.width, pxHeight: canvas.height, height, rev, ...(ready && { libraryImageRev: rev }), sourceAssetId: assetId }));
  };
  return ready ? apply(ready) : assetCanvas(assetId).then(apply);
}

/**
 * A layer operation's result as a new raster layer right above the layer it came from, in the same place (same
 * width, height following the result's aspect): the original stays untouched underneath. One undo step.
 */
export async function placeAboveLayer(sessionId: string, docId: string, layerId: string, assetId: string, name: string): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  const src = doc?.layers.find((l) => l.id === layerId);
  if (!doc || !src || src.type !== 'raster') return null;
  const canvas = await assetCanvas(assetId);
  const current = getDoc(sessionId, docId);
  const curSrc = current?.layers.find((l) => l.id === layerId);
  if (!current || !curSrc || curSrc.type !== 'raster') return null;
  record(current);
  const rect = { x: curSrc.x, y: curSrc.y, width: curSrc.width, height: (curSrc.width * canvas.height) / canvas.width };
  const layer = D.newRasterLayer(name, rect, { width: canvas.width, height: canvas.height }, assetId);
  setBuffer(layer.id, canvas);
  setDoc(sessionId, docId, (d) => D.insertLayer({ ...d, activeLayerId: layerId }, layer, 'above'));
  return layer.id;
}

/** Apply a plan layer step (agent in the Designer). */
export async function applyLayerStep(sessionId: string, docId: string, step: LayerStep, sourceAssetId: string | null): Promise<string | null> {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  if (step.layerType === 'raster' && step.strokes?.length) return paintStrokesLayer(sessionId, docId, step.strokes, step.title);
  if (step.layerType === 'raster') {
    if (!sourceAssetId) throw new Error(`Step ${step.id}: no image to place.`);
    return placeAsset(sessionId, docId, sourceAssetId, step.target === 'base' || step.target === 'new' ? step.target : step.target, step.title);
  }
  if (step.layerType === 'text') {
    const box = step.box && step.box.width > 0 ? step.box : { x: doc.width * 0.08, y: doc.height * 0.08, width: doc.width * 0.84 };
    const style: Partial<TextStyle> = { fontSize: Math.round(doc.width / 11), ...step.style };
    if (step.target !== 'new') {
      const l = doc.layers.find((x) => x.id === step.target);
      if (l && l.type === 'text') {
        patchLayer(sessionId, docId, l.id, { text: step.text ?? l.text, ...style, ...(step.box ? { x: box.x, y: box.y, width: box.width } : {}) } as Partial<Layer>);
        return l.id;
      }
    }
    return addTextLayer(sessionId, docId, step.text ?? '', box, style, step.title);
  }
  const shapes = step.shapes ?? [];
  const strokes = (step.strokes ?? []).map(toStroke);
  if (step.target !== 'new') {
    const l = doc.layers.find((x) => x.id === step.target);
    if (l && l.type === 'vector') {
      patchLayer(sessionId, docId, l.id, { shapes: [...l.shapes, ...D.newVectorLayer('tmp', shapes).shapes], strokes: [...(l.strokes ?? []), ...strokes] } as Partial<Layer>);
      return l.id;
    }
  }
  if (!strokes.length) return addVectorLayer(sessionId, docId, shapes, step.title);
  const layer = { ...D.newVectorLayer(step.title || 'Drawing', shapes), strokes };
  mutateDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'top'));
  return layer.id;
}

/** An agent stroke as an editable Lineart stroke. */
function toStroke(s: StrokeSpec) {
  return newStroke(s.points, { ...DEFAULT_STROKE_STYLE, color: s.color, size: s.size }, !s.pressure);
}

/** Agent strokes painted with the raster brush on a new full-page layer (never over the user's layers). */
function paintStrokesLayer(sessionId: string, docId: string, strokes: StrokeSpec[], name: string): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  // On the active page (page 1 at (0,0) for a legacy doc); the agent's points are world points, made layer-local.
  const ap = activePageOf(doc);
  const c = document.createElement('canvas');
  c.width = ap.width;
  c.height = ap.height;
  let layer = D.newRasterLayer(name || 'Painting', { x: ap.x, y: ap.y, width: ap.width, height: ap.height }, { width: ap.width, height: ap.height });
  setBuffer(layer.id, c);
  layer = withPaintBase(layer);
  layer.paintStrokes = strokes.map((s) => ({
    id: uid('rst'), x: 0, y: 0, color: s.color, opacity: 1, erase: false,
    segments: s.points.map((p, i) => {
      const a = s.points[Math.max(0, i - 1)];
      return [a[0] - ap.x, a[1] - ap.y, p[0] - ap.x, p[1] - ap.y, s.size * (s.pressure ? 0.4 + p[2] * 1.2 : 1)] as [number, number, number, number, number];
    }),
  }));
  composeRaster(layer);
  mutateDoc(sessionId, docId, (d) => D.insertLayer(d, layer, 'top'));
  return layer.id;
}

export type LayerOpRequest = { sessionId: string; docId: string; layerId: string; op: OpId; params: Record<string, AdvancedValue> };
