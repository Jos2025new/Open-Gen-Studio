import { rasterPending, rasterSaved, failSave } from '../../store/saveStatus';
import { span } from '../../lib/trace';
import { logged } from '../../lib/log';
import { blobDb } from '../../lib/idb';
import { blobToCanvas, canvasToBlob, createCanvas, ctx2d } from '../../lib/media';
import { uid } from '../../lib/id';
import type { Layer, RasterLayer } from '../types';
import { toast } from '../../store/store';
import { RASTER_HISTORY_TILE_SIZE, restoreRasterTiles, snapshotRasterTiles, tileKeysForRect, updateRasterTiles, type RasterHistorySnapshot } from './rasterHistoryTiles';
import { carryLayerBox, extendLayerBox } from './rasterBounds';
import { UNREADABLE_EDIT } from './rasterMissing';
import { assembleFull, cropToContent, emptyBox, geometryOf, isPlaced, place, sameBox, type Region, type RasterSurface } from './rasterSurface';
import { beginLiveStroke, endLiveStroke, paintingLive, paintLiveStroke, repaintLiveStroke, type LiveBufferEnv, type LiveStroke } from './rasterLive';
export { drawRasterStroke, strokeSegment } from './rasterDraw';
export { beginLiveStroke, endLiveStroke, paintingLive, type LiveStroke };

/*
 * Pixel buffers of raster layers. Buffers are treated as immutable snapshots: any edit clones the current canvas
 * first (copy-on-write), which keeps undo cheap. A buffer is stored as a box around its pixels (rasterSurface.ts):
 * getRasterSurface gives the box and its place; getBuffer gives the full buffer (assembled when the box is smaller).
 */

const buffers = new Map<string, HTMLCanvasElement>();
/** Full-buffer region the current stroke has touched, per layer: its commit extends the layer's box with it. */
const strokeSpan = new Map<string, Region>();
const listeners = new Set<() => void>();
let version = 0;
/**
 * D30: layers whose stored pixels failed to read; never written until a load succeeds, and never given a buffer (an
 * edit on one would be thrown away when the real pixels come back).
 */
const unreadable = new Set<string>();

const keyFor = (layerId: string) => `raster:${layerId}`;

function notify(): void {
  version++;
  listeners.forEach((l) => l());
}

/*
 * Each buffer's own content version: bumped whenever its pixels change, live strokes included (they write in place
 * and only notify when the stroke ends). The FX cache (render.ts) keys on it, so painting one layer does not throw
 * away the cached FX of another.
 */
const contentVersions = new WeakMap<HTMLCanvasElement, number>();
let contentClock = 0;
function touchBuffer(c: HTMLCanvasElement | undefined): void {
  if (c) contentVersions.set(c, ++contentClock);
}
/** The content version of a layer's pixels (-1 = no buffer yet). */
export function bufferVersion(layerId: string): number {
  const c = buffers.get(layerId);
  return c ? contentVersions.get(c) ?? 0 : -1;
}

export function subscribeRaster(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function rasterVersion(): number {
  return version;
}

/** The stored box of a layer's pixels and its place in the full buffer (undefined = not loaded yet). */
export function getRasterSurface(layerId: string): RasterSurface | undefined {
  const canvas = buffers.get(layerId);
  return canvas && { canvas, ...geometryOf(canvas) };
}

/** The full buffer: the stored canvas when it is full, else a copy assembled for this call (cold paths only). */
export function getBuffer(layerId: string): HTMLCanvasElement | undefined {
  const canvas = buffers.get(layerId);
  return canvas && assembleFull(canvas);
}

export function snapshotBuffers(layerIds: string[]): Map<string, HTMLCanvasElement> {
  const out = new Map<string, HTMLCanvasElement>();
  for (const id of layerIds) {
    const b = buffers.get(id);
    if (b) out.set(id, b);
  }
  return out;
}

/** A dirty area in full-buffer pixels, or 'all' when the write does not say where it landed. */
export type Dirty = { x0: number; y0: number; x1: number; y1: number } | 'all';
/** Which layer a buffer belongs to (buffers are replaced by copies; this follows them). */
const layerOfCanvas = new WeakMap<HTMLCanvasElement, string>();
/** History-only tile grids (rendering uses dirtyBy below). */
const historyTiles = new WeakMap<HTMLCanvasElement, RasterHistorySnapshot>();
const historyDirty = new WeakMap<HTMLCanvasElement, Set<string>>();
/** What each layer changed since its last composed frame (the retained page reads and clears it). */
const dirtyBy = new Map<string, Dirty>();

function markDirty(layerId: string, d: Dirty): void {
  const cur = dirtyBy.get(layerId);
  if (d === 'all' || cur === 'all') { dirtyBy.set(layerId, 'all'); return; }
  if (!cur) { dirtyBy.set(layerId, d); return; }
  dirtyBy.set(layerId, { x0: Math.min(cur.x0, d.x0), y0: Math.min(cur.y0, d.y0), x1: Math.max(cur.x1, d.x1), y1: Math.max(cur.y1, d.y1) });
}
/** The area a layer changed since the last take, or null when nothing changed. Clears it. */
export function takeDirty(layerId: string): Dirty | null {
  const d = dirtyBy.get(layerId) ?? null;
  dirtyBy.delete(layerId);
  return d;
}

/**
 * Replace a layer's buffer and persist it. A canvas from getRasterSurface or cloneCanvas is stored as it is; a full
 * buffer is cropped to its pixels. `dirty` says where the write landed, in full-buffer pixels (default: everywhere).
 */
export function setBuffer(layerId: string, canvas: HTMLCanvasElement, persist = true, dirty: Dirty = 'all'): void {
  storeCanvas(layerId, isPlaced(canvas) ? canvas : cropToContent(canvas), persist, dirty);
}

function storeCanvas(layerId: string, canvas: HTMLCanvasElement, persist: boolean, dirty: Dirty): void {
  if (unreadable.has(layerId)) return void toast(UNREADABLE_EDIT, 'error');
  const previous = buffers.get(layerId);
  const same = previous !== undefined && sameBox(previous, canvas);
  const previousTiles = same && previous !== canvas ? historyTiles.get(previous) : undefined;
  buffers.set(layerId, canvas);
  transient.delete(layerId);
  layerOfCanvas.set(canvas, layerId);
  if (dirty === 'all' || !same) {
    historyTiles.delete(canvas);
    historyDirty.delete(canvas);
  } else {
    if (previousTiles) historyTiles.set(canvas, previousTiles);
    markHistoryDirty(canvas, dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
  }
  markDirty(layerId, dirty);
  touchBuffer(canvas);
  if (persist) schedulePersist(layerId);
  notify();
}

export function restoreBuffers(map: Map<string, HTMLCanvasElement>): void {
  const end = span('raster', 'restore', { buffers: map.size, copiedPixels: 0 });
  for (const [id, c] of map) {
    if (unreadable.has(id)) continue;
    buffers.set(id, c); transient.delete(id);
    layerOfCanvas.set(c, id);
    historyTiles.delete(c);
    historyDirty.delete(c);
    touchBuffer(c);
    schedulePersist(id);
  }
  notify();
  end();
}

/** History-only snapshots; the legacy snapshotBuffers API continues to return the original canvas refs. */
export function snapshotHistoryBuffers(layerIds: string[]): Map<string, RasterHistorySnapshot> {
  const out = new Map<string, RasterHistorySnapshot>();
  for (const id of layerIds) {
    const canvas = buffers.get(id);
    if (!canvas) continue;
    flushHistoryTiles(canvas);
    let snapshot = historyTiles.get(canvas);
    if (!snapshot) {
      snapshot = snapshotRasterTiles(canvas, RASTER_HISTORY_TILE_SIZE, geometryOf(canvas));
      historyTiles.set(canvas, snapshot);
    }
    out.set(id, snapshot);
  }
  return out;
}

export function restoreHistoryBuffers(map: Map<string, RasterHistorySnapshot>): void {
  const canvases = new Map<string, HTMLCanvasElement>();
  for (const [id, snapshot] of map) {
    const canvas = restoreRasterTiles(snapshot);
    if (snapshot.geometry) place(canvas, snapshot.geometry);
    canvases.set(id, canvas);
  }
  restoreBuffers(canvases);
  for (const [id, canvas] of canvases) historyTiles.set(canvas, map.get(id)!);
}

/** A rectangle in full-buffer pixels, marked in the canvas's own tile grid. */
function markHistoryDirty(canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number): void {
  const g = geometryOf(canvas);
  const bx = Math.max(0, x - g.x0), by = Math.max(0, y - g.y0);
  const x1 = Math.min(canvas.width, x + width - g.x0), y1 = Math.min(canvas.height, y + height - g.y0);
  if (x1 <= bx || y1 <= by) return;
  let keys = historyDirty.get(canvas);
  if (!keys) { keys = new Set(); historyDirty.set(canvas, keys); }
  for (const key of tileKeysForRect(bx, by, x1 - bx, y1 - by, RASTER_HISTORY_TILE_SIZE)) keys.add(key);
}

function flushHistoryTiles(canvas: HTMLCanvasElement): void {
  const changed = historyDirty.get(canvas);
  if (!changed?.size) return;
  const previous = historyTiles.get(canvas);
  if (previous) historyTiles.set(canvas, updateRasterTiles(previous, canvas, changed));
  changed.clear();
}

/** A copy of a canvas, placed where the original sits. */
export function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const end = span('raster', 'clone', { pixels: src.width * src.height });
  const c = createCanvas(src.width, src.height);
  if (src.width && src.height) ctx2d(c).drawImage(src, 0, 0);
  place(c, geometryOf(src));
  end();
  return c;
}

/** Keep the pre-existing flattened pixels as the immutable foundation for editable strokes. */
export function withPaintBase(layer: RasterLayer): RasterLayer {
  if (layer.paintBaseId) return layer;
  const paintBaseId = uid('rbase');
  setBuffer(paintBaseId, cloneCanvas(buffers.get(layer.id) ?? emptyBox(layer.pxWidth, layer.pxHeight)));
  return { ...layer, paintBaseId, paintStrokes: [] };
}

const liveEnv: LiveBufferEnv = {
  ownerOf: (canvas) => layerOfCanvas.get(canvas),
  replaceBuffer: (owner, prev, next) => {
    if (buffers.get(owner) === prev) {
      buffers.set(owner, next); transient.delete(owner);
      layerOfCanvas.set(next, owner);
      touchBuffer(next);
    }
  },
  touchBuffer,
  markDirty,
  markHistoryDirty,
  extendStrokeSpan: (layerId, reg) => {
    const cur = strokeSpan.get(layerId);
    strokeSpan.set(layerId, cur ? { x0: Math.min(cur.x0, reg.x0), y0: Math.min(cur.y0, reg.y0), x1: Math.max(cur.x1, reg.x1), y1: Math.max(cur.y1, reg.y1) } : reg);
  },
};

export function paintLive(buf0: HTMLCanvasElement, live: LiveStroke, a: { x: number; y: number }, b: { x: number; y: number }, width: number, density = 1): HTMLCanvasElement {
  return paintLiveStroke(liveEnv, buf0, live, a, b, width, density);
}

export function repaintLive(buf0: HTMLCanvasElement, live: LiveStroke, changed: readonly (readonly number[])[], segments: readonly (readonly number[])[], densities?: readonly number[]): HTMLCanvasElement {
  return repaintLiveStroke(liveEnv, buf0, live, changed, segments, densities);
}

function pixelLayers(layers: Layer[]): RasterLayer[] {
  return layers.flatMap(l => l.type === 'raster' ? [l] : l.type === 'vector' && l.pixelMask ? [l.pixelMask] : []);
}

export function rasterBufferIds(layers: Layer[]): string[] {
  const rasters = pixelLayers(layers);
  return [...new Set(rasters.flatMap((l) => l.paintBaseId ? [l.id, l.paintBaseId] : [l.id]))];
}

/** Start an edit: clone the current buffer so earlier snapshots stay intact. */
export function beginEdit(layer: RasterLayer): HTMLCanvasElement {
  const current = buffers.get(layer.id) ?? emptyBox(layer.pxWidth, layer.pxHeight);
  flushHistoryTiles(current);
  const copy = cloneCanvas(current);
  // Unreadable (D30): the edit runs on a copy that is never stored.
  if (unreadable.has(layer.id)) { toast(UNREADABLE_EDIT, 'error'); return copy; }
  buffers.set(layer.id, copy); transient.delete(layer.id);
  layerOfCanvas.set(copy, layer.id);
  strokeSpan.delete(layer.id);
  carryLayerBox(layer.id, current, copy);
  const shared = historyTiles.get(current);
  if (shared) historyTiles.set(copy, shared);
  return copy;
}

export function commitEdit(layerId: string): void {
  endLiveStroke();
  const current = buffers.get(layerId);
  const span = strokeSpan.get(layerId);
  strokeSpan.delete(layerId);
  if (current) flushHistoryTiles(current);
  touchBuffer(current);
  // Box before the stroke + its region, no read-back (an erase: measure again).
  if (current && span) extendLayerBox(layerId, current, span, bufferVersion(layerId), geometryOf(current));
  schedulePersist(layerId);
  notify();
}

/** Redraw the views once, `ms` from now, without changing any pixels' version (the FX cache catching up). */
let redrawTimer: ReturnType<typeof setTimeout> | undefined;
let redrawDue = Infinity;
export function redrawSoon(ms: number): void {
  // Several callers may ask: the earliest one wins (one redraw serves them all).
  const due = Date.now() + Math.max(0, ms);
  if (redrawTimer !== undefined && redrawDue <= due) return;
  clearTimeout(redrawTimer);
  redrawDue = due;
  redrawTimer = setTimeout(() => { redrawTimer = undefined; redrawDue = Infinity; notify(); }, Math.max(0, ms));
}

export function touchRaster(): void {
  // Which buffer changed is unknown: every content version moves on.
  for (const c of buffers.values()) touchBuffer(c);
  notify();
}

/*
 * Saving: each edited layer is written 700 ms after its last change. A layer stays pending (waiting, writing or
 * failed) until its latest pixels are stored; writes of one layer run in order, so an older one never lands after
 * a newer one. Hiding or closing the tab writes everything pending at once, and closing with unsaved pixels asks
 * first. A failed write stays pending, is retried with the next change or flush, and is reported once.
 * Limit: a process killed before a write finishes can still lose the last stroke.
 * The file is the full buffer, assembled from the box, so its bytes do not depend on the box.
 */
const PERSIST_DELAY_MS = 700;
/** Idle first: a layer's PNG waits for a quiet moment, at most this long (the state save uses the same bound). */
const PERSIST_IDLE_TIMEOUT_MS = 1000;
const timers = new Map<string, number>();
const idles = new Map<string, number>();
const pending = new Set<string>();
const chains = new Map<string, Promise<void>>();
let failureReported = false;

/** One scheduled write per layer: a newer change replaces the waiting one, so several strokes share one write. */
function cancelScheduled(layerId: string): void {
  const t = timers.get(layerId);
  if (t !== undefined) { clearTimeout(t); timers.delete(layerId); }
  const h = idles.get(layerId);
  if (h !== undefined) { if (typeof window !== 'undefined') window.cancelIdleCallback?.(h); idles.delete(layerId); }
}

function schedulePersist(layerId: string): void {
  if (unreadable.has(layerId)) return;
  pending.add(layerId);
  rasterPending(layerId);
  cancelScheduled(layerId);
  if (typeof window.requestIdleCallback !== 'function') {
    timers.set(layerId, window.setTimeout(() => void writeLayer(layerId), PERSIST_DELAY_MS));
    return;
  }
  idles.set(layerId, window.requestIdleCallback(() => {
    idles.delete(layerId);
    // Still painting: the stroke's own commit schedules the write again, so wait for the next idle time.
    if (paintingLive()) { schedulePersist(layerId); return; }
    void writeLayer(layerId);
  }, { timeout: PERSIST_IDLE_TIMEOUT_MS }));
}

function writeLayer(layerId: string): Promise<void> {
  cancelScheduled(layerId);
  const run = (chains.get(layerId) ?? Promise.resolve()).then(async () => {
    const c = buffers.get(layerId);
    if (!c) {
      pending.delete(layerId);
      rasterSaved(layerId);
      return;
    }
    const revision = bufferVersion(layerId);
    try {
      await blobDb.set(keyFor(layerId), await canvasToBlob(assembleFull(c), 'image/png'));
      // Live strokes mutate this same canvas in place; reference equality alone cannot acknowledge an old snapshot.
      if (buffers.get(layerId) === c && bufferVersion(layerId) === revision && !timers.has(layerId) && !idles.has(layerId)) { pending.delete(layerId); rasterSaved(layerId); }
      failureReported = false;
      localFailed.delete(layerId);
    } catch (err) {
      // Not even the browser copy was written (quota, broken IndexedDB): those pixels are only in memory.
      if ((err as { diskOnly?: boolean } | null)?.diskOnly) localFailed.delete(layerId); // idb.ts DiskPendingError
      else localFailed.add(layerId);
      failSave('Layer pixels pending', err instanceof Error && err.message.includes('Another tab'));
      if (!failureReported) {
        failureReported = true;
        toast('Could not save layer pixels to storage. They are kept in memory and saving will be retried; do not close this tab yet.', 'error');
      }
    }
  });
  chains.set(layerId, run);
  return run;
}

/**
 * Write every pending layer now (tab hidden or closing, or before an action that needs them stored). Rejects when a
 * layer could not be written even to the browser (a handover of the writer lock stops on it); a disk failure does not.
 */
export function flushRaster(): Promise<void> {
  return Promise.all([...pending].map((id) => writeLayer(id))).then(() => {
    if (localFailed.size) throw new Error('Could not save layer pixels to browser storage');
  });
}

/** Layers whose last write failed in the browser itself, not only on disk. */
const localFailed = new Set<string>();

/** Layers whose latest pixels are not stored yet. */
export function pendingRaster(): string[] {
  return [...pending];
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => void flushRaster().catch(() => undefined));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushRaster().catch(() => undefined);
  });
}

/** The layer's stored pixels failed to read (D30): the Layers panel marks it, edits say so. */
export function isUnreadable(layerId: string): boolean { return unreadable.has(layerId); }

/**
 * Buffers loaded only to draw a picture (lendBuffers): id -> how many pictures hold it. Anything else that reads or
 * edits the same layer (ensureBuffers without a hold, storeCanvas) adopts it: it leaves this map and is never dropped.
 */
const transient = new Map<string, number>();

/** Load buffers for layers not in memory yet (after reload); a stored full buffer is cropped to its box. */
export async function ensureBuffers(allLayers: Layer[], hold?: string[]): Promise<void> {
  const layers = pixelLayers(allLayers);
  let changed = false;
  const baseIds = new Set(layers.map((l) => l.paintBaseId).filter(Boolean));
  const have = (id: string) => {
    if (!hold) transient.delete(id);
    else if (transient.has(id)) { transient.set(id, transient.get(id)! + 1); hold.push(id); }
  };
  await Promise.all(
    layers.flatMap((l) => l.paintBaseId ? [l, { ...l, id: l.paintBaseId, paintBaseId: undefined }] : [l]).map(async (l) => {
      if (buffers.has(l.id) && !unreadable.has(l.id)) return have(l.id);
      let failed = false;
      const fail = (what: string) => (e: unknown) => { failed = true; logged(what)(e); return null; };
      const blob = await blobDb.get(keyFor(l.id)).catch(fail('read layer pixels'));
      const full = blob ? await blobToCanvas(blob).catch(fail('decode layer pixels')) : null;
      // D30: stored pixels that could not be read are not an empty layer. No blank buffer, no write over them; the
      // next load tries again. Nothing stored at all is a new, empty layer.
      if (failed) {
        if (!unreadable.has(l.id)) { unreadable.add(l.id); changed = true; toast(`The pixels of "${l.name}" could not be read. They are kept on disk as they are, never saved over; the warning on the layer tries again.`, 'error'); }
        return;
      }
      // A missing foundation must never be replaced by blank pixels when objects are moved.
      if (!full && baseIds.has(l.id)) return;
      // Recovered: an unreadable layer never holds a buffer (storeCanvas, beginEdit).
      unreadable.delete(l.id);
      if (buffers.has(l.id)) return have(l.id);
      buffers.set(l.id, full ? cropToContent(full) : emptyBox(l.pxWidth, l.pxHeight));
      if (hold) { transient.set(l.id, 1); hold.push(l.id); } else changed = true;
    }),
  );
  if (changed) notify();
}

/**
 * Pixels for drawing one picture (a Library thumbnail) without keeping them: layers that had no buffer get one now
 * and `release()` frees it again (silently: no notify). Buffers an open document already uses are reused and never freed.
 */
export async function lendBuffers(layers: Layer[]): Promise<() => void> {
  const hold: string[] = [];
  await ensureBuffers(layers, hold);
  return () => {
    for (const id of hold.splice(0)) {
      const n = transient.get(id);
      if (n === undefined) continue;
      if (n > 1) transient.set(id, n - 1);
      else { transient.delete(id); buffers.delete(id); }
    }
  };
}

/** How many buffers are in memory (tests and the perf probe). */
export const bufferCount = (): number => buffers.size;

/**
 * D19: free from memory the pixels of layers that were in a document and are in none now (deleted, merged). Undo keeps
 * its own tile copies (snapshotHistoryBuffers) and the disk copy stays, so a layer brought back loads again
 * (ensureBuffers). Never a layer waiting to be written, failed, or mid-stroke; never one not yet seen in a document.
 */
const seenLive = new Set<string>();
export function releaseBuffers(liveIds: Iterable<string>, wereLive: Iterable<string> = []): number {
  for (const id of wereLive) seenLive.add(id);
  const live = new Set(liveIds);
  let freed = 0;
  for (const id of [...buffers.keys()]) {
    if (live.has(id)) { seenLive.add(id); continue; }
    if (!seenLive.has(id) || pending.has(id) || timers.has(id) || idles.has(id) || localFailed.has(id) || strokeSpan.has(id)) continue;
    buffers.delete(id);
    seenLive.delete(id);
    freed++;
  }
  if (freed) notify();
  return freed;
}

export async function deleteBuffers(layerIds: string[]): Promise<void> {
  for (const id of layerIds) {
    buffers.delete(id);
    cancelScheduled(id);
    pending.delete(id);
    rasterSaved(id);
  }
  // Let writes already running finish first, so they cannot bring a deleted layer's pixels back.
  await Promise.all(layerIds.map((id) => chains.get(id)));
  // After those writes: a deleted layer that failed in the browser no longer blocks flushRaster (and a handover).
  layerIds.forEach((id) => { chains.delete(id); localFailed.delete(id); });
  if (layerIds.length) await blobDb.delMany(layerIds.map(keyFor)).catch(() => undefined);
  notify();
}

/** Copy a buffer to a new layer id (duplicate layer). */
export function copyBuffer(fromId: string, toId: string): void {
  const src = buffers.get(fromId);
  if (!src) return;
  setBuffer(toId, cloneCanvas(src));
}

/** Copy the pixels of a layer to its fresh clone `to` (raster pixels, or the pixel mask of a vector layer), with a paint base of its own: copies never share paint base buffers. */
export function copyLayerPixels(from: Layer, to: Layer): void {
  const [a, b] = from.type === 'raster' && to.type === 'raster' ? [from, to] : from.type === 'vector' && to.type === 'vector' && from.pixelMask && to.pixelMask ? [from.pixelMask, to.pixelMask] : [];
  if (!a || !b) return;
  copyBuffer(a.id, b.id);
  if (a.paintBaseId && buffers.has(a.paintBaseId)) { b.paintBaseId = uid('rbase'); copyBuffer(a.paintBaseId, b.paintBaseId); }
}
