import { syncDevelopPreview } from '../color/developEngine';
import type { Asset, DesignDoc, DocMeta } from '../types';
import { patchSession, setDoc, toast, useStore } from '../../store/store';
import * as D from './doc';
import { record, undo, redo, dropHistory } from './history';
import { useLayerSelection } from './selection';
import { objectPicks, setObjectPicks, setShapeEdit, useShapeEdit } from './objectSelection';
import { pickIds } from './objectOps';
import { validPicks } from './objectGroupTree';
import { normalizeObjectTrees } from './objectTreeNormalize';
import { nodeSegs, pageSegs } from './pathNodes';
import { storeDesignAsset } from './designAssets';
import { deleteBuffers, ensureBuffers, rasterBufferIds, releaseBuffers } from './raster';
import { exportDoc } from './render';
import { exportDownloadFile } from './exportJob';
import { DEFAULT_EXPORT, type ExportFormat } from './exportSettings';
import { deliverDesignExport, prepareDesignExport, rememberDesignExport } from './exportDesign';
import { paintModeOf, pinPaintMode } from './paintMode';
import { awaitFrame } from '../../lib/trace';

const get = useStore.getState;

export function sessionDocs(sessionId: string): DesignDoc[] {
  return get().sessions[sessionId]?.docs ?? [];
}

export function activeDoc(sessionId: string): DesignDoc | null {
  const s = get().sessions[sessionId];
  if (!s) return null;
  return s.docs.find((d) => d.id === s.activeDocId) ?? s.docs[0] ?? null;
}

export function getDoc(sessionId: string, docId: string): DesignDoc | undefined {
  return sessionDocs(sessionId).find((d) => d.id === docId);
}

/** Apply a change to a doc, recording undo history first. */
export function mutateDoc(sessionId: string, docId: string, fn: (d: DesignDoc) => DesignDoc, opts: { record?: boolean } = {}): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  if (opts.record !== false) record(doc);
  // Trace (ADR 0012): from any Designer change to the frame that shows it.
  awaitFrame('designer', 'change');
  setDoc(sessionId, docId, fn);
  // Any change (delete, group, merge…) leaves no pick on a layer or object that is gone.
  const next = getDoc(sessionId, docId);
  if (next) prunePicks(next);
  releaseUnused(rasterBufferIds(doc.layers));
}

/** Pixels of layers no open or trashed document uses any more leave memory (D19); `wereLive`: the layers before the change. */
function releaseUnused(wereLive: string[] = []): void {
  releaseBuffers(Object.values(get().sessions).flatMap((s) => [...s.docs, ...(s.trashedDocs ?? [])].flatMap((d) => rasterBufferIds(d.layers))), wereLive);
}

export function addDoc(sessionId: string, doc: DesignDoc, opts: { select?: boolean } = {}): void {
  patchSession(sessionId, (s) => ({
    ...s,
    docs: [...s.docs, normalizeObjectTrees(pinPaintMode(doc))],
    ...(opts.select === false ? {} : { activeDocId: doc.id }),
  }));
}

export function selectDoc(sessionId: string, docId: string): void {
  patchSession(sessionId, (s) => ({ ...s, activeDocId: docId, docs: s.docs.map((d) => (d.id === docId ? normalizeObjectTrees(pinPaintMode(d)) : d)) }));
  const doc = getDoc(sessionId, docId);
  if (doc) void ensureBuffers(doc.layers);
}

export function newBlankDoc(sessionId: string, preset: { label: string; width: number; height: number; dpi?: number; background?: string | null }): DesignDoc {
  const count = sessionDocs(sessionId).length + 1;
  const doc = D.createDoc(`Design ${count}`, preset.width, preset.height, preset.background !== undefined ? preset.background : D.newDocBackground());
  if (preset.dpi) doc.dpi = preset.dpi;
  addDoc(sessionId, doc);
  return doc;
}

export function ensureDoc(sessionId: string, size?: { width: number; height: number }): DesignDoc {
  const existing = activeDoc(sessionId);
  if (existing) return existing;
  return newBlankDoc(sessionId, { label: 'Design', width: size?.width ?? 1080, height: size?.height ?? 1080 });
}

export function renameDoc(sessionId: string, docId: string, name: string): void {
  const n = name.trim();
  if (n) setDoc(sessionId, docId, (d) => D.touch({ ...d, name: n }));
}

export type DocMetaPatch = Partial<Record<keyof DocMeta, string | null>>;

export function setDocMeta(sessionId: string, docId: string, patch: DocMetaPatch): void {
  mutateDoc(sessionId, docId, (d) => {
    const next: DocMeta = { ...(d.meta ?? {}) };
    for (const key of ['subtitle', 'author', 'subject', 'language'] as const) {
      if (!(key in patch)) continue;
      const raw = patch[key];
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (clean) next[key] = clean;
      else delete next[key];
    }
    const hasAny = Object.keys(next).length > 0;
    const { meta: _prev, ...rest } = d;
    return D.touch(hasAny ? { ...rest, meta: next } : rest);
  });
}

export const isDesignerDoc = (d: Pick<DesignDoc, 'view' | 'library'>): boolean =>
  d.view !== 'studio' && d.library?.view !== 'studio';

function disposeDoc(doc: DesignDoc): void {
  void deleteBuffers(rasterBufferIds(doc.layers));
  dropHistory(doc.id);
}

export function trashedDocs(sessionId: string): DesignDoc[] {
  return [...(get().sessions[sessionId]?.trashedDocs ?? [])].sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
}

export function deleteDoc(sessionId: string, docId: string, opts: { permanent?: boolean } = {}): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  if (opts.permanent) {
    disposeDoc(doc);
    patchSession(sessionId, (s) => {
      const docs = s.docs.filter((d) => d.id !== docId);
      return { ...s, docs, activeDocId: s.activeDocId === docId ? docs[docs.length - 1]?.id ?? null : s.activeDocId };
    });
    return;
  }
  const trashed: DesignDoc = { ...doc, trashedAt: Date.now() };
  patchSession(sessionId, (s) => {
    const docs = s.docs.filter((d) => d.id !== docId);
    const nextTrash = [trashed, ...(s.trashedDocs ?? []).filter((d) => d.id !== docId)];
    return { ...s, docs, trashedDocs: nextTrash, activeDocId: s.activeDocId === docId ? docs[docs.length - 1]?.id ?? null : s.activeDocId };
  });
  if (typeof window !== 'undefined') toast(`Moved "${doc.name}" to Trash.`, 'info');
}

export function restoreTrashedDoc(sessionId: string, docId: string): DesignDoc | null {
  const session = get().sessions[sessionId];
  const found = session?.trashedDocs?.find((d) => d.id === docId);
  if (!found) return null;
  const { trashedAt: _t, ...rest } = found;
  const restored: DesignDoc = D.touch(rest);
  patchSession(sessionId, (s) => ({
    ...s,
    docs: [...s.docs, restored],
    trashedDocs: (s.trashedDocs ?? []).filter((d) => d.id !== docId),
    activeDocId: restored.id,
  }));
  if (typeof window !== 'undefined') toast(`Restored "${restored.name}".`, 'success');
  return restored;
}

export function purgeTrashedDoc(sessionId: string, docId: string): void {
  const found = get().sessions[sessionId]?.trashedDocs?.find((d) => d.id === docId);
  if (!found) return;
  disposeDoc(found);
  patchSession(sessionId, (s) => ({
    ...s,
    trashedDocs: (s.trashedDocs ?? []).filter((d) => d.id !== docId),
  }));
}

export function emptyDocTrash(sessionId: string): void {
  const list = get().sessions[sessionId]?.trashedDocs ?? [];
  if (!list.length) return;
  for (const doc of list) disposeDoc(doc);
  patchSession(sessionId, (s) => ({ ...s, trashedDocs: [] }));
}

const keepDocMeta = (target: DesignDoc, doc: DesignDoc): DesignDoc => {
  const { library: _l, view: _v, board: _b, ...rest } = target;
  return { ...rest, ...(doc.board ? { board: { ...doc.board, ...(target.board ? { x: target.board.x, y: target.board.y } : {}) } } : {}), ...(doc.library ? { library: doc.library } : {}), ...(doc.library || target.library ? { name: doc.name } : {}), ...(doc.view ? { view: doc.view } : {}), lastExport: doc.lastExport, paintMode: doc.paintMode ?? target.paintMode ?? paintModeOf(target) };
};

export function undoDoc(sessionId: string, docId: string): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  const prev = undo(doc);
  if (prev) {
    const restored = keepDocMeta(prev, doc);
    (setDoc(sessionId, docId, () => restored), prunePicks(restored), pruneNodePick(doc, restored), releaseUnused(rasterBufferIds(doc.layers)));
    for (const layer of restored.layers) if (layer.type === 'raster') syncDevelopPreview(layer);
  }
}

export function redoDoc(sessionId: string, docId: string): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  const next = redo(doc);
  if (next) {
    const restored = keepDocMeta(next, doc);
    (setDoc(sessionId, docId, () => restored), prunePicks(restored), pruneNodePick(doc, restored), releaseUnused(rasterBufferIds(doc.layers)));
    for (const layer of restored.layers) if (layer.type === 'raster') syncDevelopPreview(layer);
  }
}

/** Geometry-only undo keeps node identity; topology changes clear indices that may name a different node. */
function pruneNodePick(before: DesignDoc, after: DesignDoc): void {
  const edit = useShapeEdit.getState().byDoc[after.id];
  if (!edit) return;
  const count = (d: DesignDoc) => {
    const l = d.layers.find((x) => x.id === edit.layerId);
    const shape = l?.type === 'vector' ? l.shapes.find((x) => x.id === edit.shapeId) : undefined;
    return shape?.type === 'path' ? nodeSegs(pageSegs(shape)).seg.length : null;
  };
  if (count(before) !== count(after)) setShapeEdit(after.id, { ...edit, node: undefined, nodes: [] });
}

/** After any change, undo or redo, the picks keep only what the document still has and lets be picked (a stale pick moved or deleted ghosts). */
export function prunePicks(doc: DesignDoc): void {
  const ids = new Set(doc.layers.map((l) => l.id));
  const layers = useLayerSelection.getState().byDoc[doc.id];
  if (layers?.some((id) => !ids.has(id))) useLayerSelection.setState((s) => ({ byDoc: { ...s.byDoc, [doc.id]: layers.filter((id) => ids.has(id)) } }));
  const picks = objectPicks(doc.id);
  if (!picks.length) return;
  const kept = picks.map((pick) => {
    const layer = doc.layers.find((l) => l.id === pick.layerId);
    // A hidden or locked layer holds no selection, nor does a hidden or locked shape by itself (objectGroupTree.ts).
    if (!layer || !layer.visible || layer.locked) return { layerId: pick.layerId, ids: [] };
    const alive = pickIds(layer), ids = pick.ids.filter((id) => alive.has(id));
    return { layerId: pick.layerId, ids: layer.type === 'vector' ? validPicks(layer, ids) : ids };
  });
  if (kept.some((k, i) => k.ids.length !== picks[i].ids.length)) setObjectPicks(doc.id, kept);
}

export async function exportDocFile(sessionId: string, docId: string, format: ExportFormat = 'png'): Promise<void> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('Open a document before exporting.');
  const settings = { ...DEFAULT_EXPORT, format };
  const { files, notices } = await prepareDesignExport(doc, settings, {});
  deliverDesignExport(await exportDownloadFile(doc.name, files));
  rememberDesignExport(sessionId, docId, { settings });
  for (const notice of notices) toast(notice, 'info', 8000);
}

export async function saveDocToGallery(sessionId: string, docId: string): Promise<Asset | null> {
  const doc = getDoc(sessionId, docId);
  if (!doc) return null;
  await ensureBuffers(doc.layers);
  const blob = await exportDoc(doc);
  const asset = await storeDesignAsset(sessionId, blob, doc.width, doc.height, 'design');
  toast('Design saved to Library', 'success');
  return asset;
}
