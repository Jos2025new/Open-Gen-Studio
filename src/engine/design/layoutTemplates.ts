import type { ShapeSpec } from '../shapeSpec';
import type { DesignDoc, Layer, Subject } from '../types';
import { useStore } from '../../store/store';
import { createDoc, newVectorLayer, shapeBox } from './doc';
import { addDoc, deleteDoc, getDoc, mutateDoc, selectDoc } from './docActions';
import { activePageOf } from './pages';
import { listPlaceholders } from './placeholders';
import { layoutGridBands } from './layoutGrid';
import { deleteItem, readKitVersion, saveAsNew, saveItem } from '../libraryVersions';

export interface LayoutSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: 'image' | 'text';
  label?: string;
}

export interface LayoutPreset {
  id: string;
  label: string;
  slots: LayoutSlot[];
}

const LAYOUT_LAYER_NAME = 'Layout';

export const LAYOUT_PRESETS: readonly LayoutPreset[] = [
  { id: 'full', label: 'Full', slots: [{ x: 0, y: 0, w: 1, h: 1 }] },
  { id: 'cols-2', label: '2 Cols', slots: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] },
  { id: 'rows-2', label: '2 Rows', slots: [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }] },
  { id: 'top-heavy', label: 'Top 2/3', slots: [{ x: 0, y: 0, w: 1, h: 2 / 3 }, { x: 0, y: 2 / 3, w: 1, h: 1 / 3 }] },
  { id: 'bottom-heavy', label: 'Bottom 2/3', slots: [{ x: 0, y: 0, w: 1, h: 1 / 3 }, { x: 0, y: 1 / 3, w: 1, h: 2 / 3 }] },
  { id: 'left-heavy', label: 'Left 2/3', slots: [{ x: 0, y: 0, w: 2 / 3, h: 1 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }] },
  { id: 'right-heavy', label: 'Right 2/3', slots: [{ x: 0, y: 0, w: 1 / 3, h: 1 }, { x: 1 / 3, y: 0, w: 2 / 3, h: 1 }] },
  { id: 'cols-3', label: '3 Cols', slots: [{ x: 0, y: 0, w: 1 / 3, h: 1 }, { x: 1 / 3, y: 0, w: 1 / 3, h: 1 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 1 }] },
  { id: 'rows-3', label: '3 Rows', slots: [{ x: 0, y: 0, w: 1, h: 1 / 3 }, { x: 0, y: 1 / 3, w: 1, h: 1 / 3 }, { x: 0, y: 2 / 3, w: 1, h: 1 / 3 }] },
  { id: 'two-top', label: '2 + 1', slots: [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }] },
  { id: 'one-top', label: '1 + 2', slots: [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }] },
  { id: 'left-one', label: '1 | 2', slots: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }] },
  { id: 'right-one', label: '2 | 1', slots: [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] },
  { id: 'grid-2x2', label: '2×2', slots: [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }] },
  { id: 'grid-3x2', label: '3×2', slots: [
    { x: 0, y: 0, w: 1 / 3, h: 0.5 }, { x: 1 / 3, y: 0, w: 1 / 3, h: 0.5 }, { x: 2 / 3, y: 0, w: 1 / 3, h: 0.5 },
    { x: 0, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 1 / 3, y: 0.5, w: 1 / 3, h: 0.5 }, { x: 2 / 3, y: 0.5, w: 1 / 3, h: 0.5 },
  ] },
];

const isLayoutLayer = (l: Layer) =>
  l.type === 'vector' && l.name === LAYOUT_LAYER_NAME && l.shapes.length > 0 && l.shapes.every((s) => Boolean(s.placeholder));

function buildSlotShapes(slots: readonly LayoutSlot[], ox: number, oy: number, W: number, H: number, spacingPx: number, radiusPx: number): ShapeSpec[] {
  const g = Math.max(0, spacingPx);
  return slots.map((s, i) => {
    const x0 = ox + (s.x > 0 ? s.x * W + g / 2 : 0);
    const x1 = ox + (s.x + s.w < 1 ? (s.x + s.w) * W - g / 2 : W);
    const y0 = oy + (s.y > 0 ? s.y * H + g / 2 : 0);
    const y1 = oy + (s.y + s.h < 1 ? (s.y + s.h) * H - g / 2 : H);
    const label = s.label ?? `Slot ${i + 1}`;
    return {
      type: 'rect',
      x: x0,
      y: y0,
      w: Math.max(8, x1 - x0),
      h: Math.max(8, y1 - y0),
      fill: 'rgba(148, 163, 184, 0.22)',
      stroke: 'rgba(148, 163, 184, 0.55)',
      strokeWidth: 1.5,
      radius: radiusPx,
      name: label,
      placeholder: { kind: s.kind ?? 'image', fit: 'cover', label },
    };
  });
}

/** Replace any previous auto-generated layout placeholder layer with new slots in one undo step. */
export function applyLayoutSlots(sessionId: string, docId: string, slots: readonly LayoutSlot[], spacingPx = 12, radiusPx = 0): void {
  if (!slots.length) return;
  mutateDoc(sessionId, docId, (d) => {
    const ap = activePageOf(d);
    const kept = d.layers.filter((l) => !isLayoutLayer(l));
    const layer = newVectorLayer(LAYOUT_LAYER_NAME, buildSlotShapes(slots, ap.x, ap.y, ap.width, ap.height, spacingPx, radiusPx));
    return { ...d, updatedAt: Date.now(), layers: [layer, ...kept], activeLayerId: layer.id };
  });
}

/** Remove the auto-generated layout placeholder layer(s) in one undo step. */
export function clearLayoutSlots(sessionId: string, docId: string): void {
  mutateDoc(sessionId, docId, (d) => {
    const layers = d.layers.filter((l) => !isLayoutLayer(l));
    const activeLayerId = layers.some((l) => l.id === d.activeLayerId) ? d.activeLayerId : layers[0]?.id ?? null;
    return { ...d, updatedAt: Date.now(), layers, activeLayerId };
  });
}

export const layoutSetsOf = (library: readonly Subject[] = useStore.getState().library): Subject[] =>
  library.filter((s) => s.template === 'layout' && s.versionId);

function extractNormalizedSlots(doc: Pick<DesignDoc, 'layers' | 'width' | 'height'>): LayoutSlot[] {
  const W = Math.max(1, doc.width), H = Math.max(1, doc.height);
  const out: LayoutSlot[] = [];
  for (const l of doc.layers) {
    if (l.type !== 'vector') continue;
    for (const s of l.shapes) {
      if (!s.placeholder) continue;
      const b = shapeBox(s);
      out.push({
        x: Math.max(0, Math.min(1, b.x / W)),
        y: Math.max(0, Math.min(1, b.y / H)),
        w: Math.max(0.02, Math.min(1, b.w / W)),
        h: Math.max(0.02, Math.min(1, b.h / H)),
        kind: s.placeholder.kind,
        ...(s.placeholder.label ? { label: s.placeholder.label } : {}),
      });
    }
  }
  return out;
}

/** Save only the document's placeholder slots (no user photos/images) as a Library layout template. */
export async function saveLayoutSet(sessionId: string, sourceDoc: DesignDoc, name: string): Promise<boolean> {
  const n = name.trim();
  if (!n || !listPlaceholders(sourceDoc).length) return false;
  const slots = extractNormalizedSlots(sourceDoc);
  if (!slots.length) return false;
  const tmpDoc: DesignDoc = {
    ...createDoc(n, sourceDoc.width, sourceDoc.height),
    layers: [newVectorLayer(LAYOUT_LAYER_NAME, buildSlotShapes(slots, 0, 0, sourceDoc.width, sourceDoc.height, 0, 0))],
  };
  const keep = useStore.getState().sessions[sessionId]?.activeDocId;
  addDoc(sessionId, tmpDoc);
  try {
    const description = `${slots.length} layout ${slots.length === 1 ? 'slot' : 'slots'}`;
    const named = layoutSetsOf().filter((s) => s.name === n);
    const same = named.length === 1 ? named[0] : undefined;
    if (same) {
      await saveItem({ subjectId: same.id, mode: 'overwrite', space: 'designer', by: 'user', sessionId, docId: tmpDoc.id, description, label: 'Layout template' });
    } else {
      await saveAsNew({ sessionId, docId: tmpDoc.id, name: n, kind: 'moodboard', space: 'designer', by: 'user', description, label: 'Layout template', template: 'layout' });
    }
  } finally {
    deleteDoc(sessionId, tmpDoc.id, { permanent: true });
    if (keep && getDoc(sessionId, keep)) selectDoc(sessionId, keep);
  }
  return true;
}

/** Apply a saved layout template, scaling its placeholder slots to the target canvas size. */
export async function applyLayoutSet(sessionId: string, docId: string, id: string, spacingPx = 12): Promise<boolean> {
  const entry = layoutSetsOf().find((s) => s.id === id);
  const snap = entry?.versionId ? await readKitVersion(entry.versionId).catch(() => null) : null;
  if (!snap?.doc || !getDoc(sessionId, docId)) return false;
  const slots = extractNormalizedSlots(snap.doc);
  if (!slots.length) return false;
  applyLayoutSlots(sessionId, docId, slots, spacingPx, 0);
  return true;
}

/** Remove a saved layout template from the Library. */
export async function removeLayoutSet(id: string): Promise<void> {
  const entry = layoutSetsOf().find((s) => s.id === id);
  if (entry) await deleteItem(entry.id);
}

/** Convert visible `layoutGrids` into normalized `0..1` LayoutSlots (intersecting columns × rows when both exist). */
export function gridToLayoutSlots(doc: Pick<DesignDoc, 'layoutGrids' | 'width' | 'height'>): LayoutSlot[] {
  const W = Math.max(1, doc.width), H = Math.max(1, doc.height);
  const page = { x: 0, y: 0, width: W, height: H };
  const visible = (doc.layoutGrids ?? []).filter((g) => g.visible !== false);
  const cols = visible.filter((g) => g.kind === 'columns').flatMap((g) => layoutGridBands(g, page));
  const rows = visible.filter((g) => g.kind === 'rows').flatMap((g) => layoutGridBands(g, page));
  const boxes = cols.length && rows.length
    ? rows.flatMap((r) => cols.map((c) => {
      const x = Math.max(c.x, r.x), y = Math.max(c.y, r.y);
      const x1 = Math.min(c.x + c.w, r.x + r.w), y1 = Math.min(c.y + c.h, r.y + r.h);
      return { x, y, w: x1 - x, h: y1 - y };
    }))
    : (cols.length ? cols : rows);
  return boxes
    .filter((b) => b.w > 0 && b.h > 0)
    .map((b) => ({ x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H }));
}

/** Convert inner `guides` into normalized `0..1` grid cells. Returns `[]` if no inner guides exist. */
export function guidesToLayoutSlots(doc: Pick<DesignDoc, 'guides' | 'width' | 'height'>): LayoutSlot[] {
  const W = Math.max(1, doc.width), H = Math.max(1, doc.height);
  const clean = (vals: readonly number[] | undefined, max: number) =>
    [...new Set((vals ?? []).filter((v) => v > 0 && v < max))].sort((a, b) => a - b);
  const ix = clean(doc.guides?.x, W), iy = clean(doc.guides?.y, H);
  if (!ix.length && !iy.length) return [];
  const xs = [0, ...ix, W], ys = [0, ...iy, H];
  const out: LayoutSlot[] = [];
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const w = xs[i + 1] - xs[i], h = ys[j + 1] - ys[j];
      if (w > 0 && h > 0) out.push({ x: xs[i] / W, y: ys[j] / H, w: w / W, h: h / H });
    }
  }
  return out;
}

/** Slice the active document's visible layout grids into layout placeholder slots (1 undo step). */
export function sliceGridToLayout(sessionId: string, docId: string): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc) return false;
  const slots = gridToLayoutSlots(doc);
  if (!slots.length) return false;
  applyLayoutSlots(sessionId, docId, slots, 0);
  return true;
}

/** Slice the active document's guides into layout placeholder slots (1 undo step). */
export function sliceGuidesToLayout(sessionId: string, docId: string): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc) return false;
  const slots = guidesToLayoutSlots(doc);
  if (!slots.length) return false;
  applyLayoutSlots(sessionId, docId, slots, 0);
  return true;
}
