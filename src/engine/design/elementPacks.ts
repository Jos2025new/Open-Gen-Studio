import type { DesignDoc, ShapeSpec, Subject, VectorShape } from '../types';
import { uid } from '../../lib/id';
import { useStore } from '../../store/store';
import { deleteItem, readKitVersion, saveAsNew, saveItem } from '../libraryVersions';
import { activeLayer, createDoc, insertLayer, newVectorLayer, shapeBox } from './doc';
import { addDoc, deleteDoc, getDoc, mutateDoc, selectDoc } from './docActions';
import { objectPicks, setObjectPick } from './objectSelection';
import { activePageOf } from './pages';
import { primShape } from './primitives';
import { sanitizeSvg } from './svgImport/sanitize';
import { walkSvg } from './svgImport/structure';

export interface ElementItem {
  id: string;
  name: string;
  shapes: VectorShape[];
  viewBox?: { w: number; h: number };
}

export interface ElementCollection {
  id: string;
  name: string;
  items: ElementItem[];
}

const DEFAULT_FILL = '#64748b';
const DEFAULT_STROKE = '#334155';

const mk = (id: string, spec: Omit<ShapeSpec, 'fill' | 'stroke' | 'strokeWidth' | 'radius'> & Partial<Pick<ShapeSpec, 'fill' | 'stroke' | 'strokeWidth' | 'radius'>>): VectorShape => ({
  fill: DEFAULT_FILL,
  stroke: null,
  strokeWidth: 0,
  radius: 0,
  ...spec,
  id,
});

const item = (id: string, name: string, shapes: VectorShape[], viewBox = { w: 100, h: 100 }): ElementItem => ({
  id,
  name,
  shapes,
  viewBox,
});

export const BASIC_SHAPES: readonly ElementItem[] = [
  item('basic-rect', 'Rectangle', [mk('s1', { type: 'rect', x: 10, y: 18, w: 80, h: 64 })]),
  item('basic-rounded', 'Rounded', [mk('s1', { type: 'rect', x: 10, y: 18, w: 80, h: 64, radius: 14, rx: 14, ry: 14 })]),
  item('basic-circle', 'Circle', [mk('s1', { type: 'ellipse', x: 10, y: 10, w: 80, h: 80 })]),
  item('basic-triangle', 'Triangle', [mk('s1', primShape(10, 12, 90, 90, { kind: 'polygon', sides: 3, round: 0 }))]),
  item('basic-diamond', 'Diamond', [
    mk('s1', { type: 'path', d: 'M 50 8 L 92 50 L 50 92 L 8 50 Z', box0: { x: 8, y: 8, w: 84, h: 84 }, x: 8, y: 8, w: 84, h: 84 }),
  ]),
  item('basic-pentagon', 'Pentagon', [mk('s1', primShape(10, 10, 90, 90, { kind: 'polygon', sides: 5, round: 0 }))]),
  item('basic-hexagon', 'Hexagon', [mk('s1', primShape(10, 10, 90, 90, { kind: 'polygon', sides: 6, round: 0 }))]),
  item('basic-star', 'Star', [mk('s1', primShape(10, 10, 90, 90, { kind: 'star', sides: 5, inner: 0.45, round: 0 }))]),
  item('basic-line', 'Line', [
    mk('s1', { type: 'line', x: 10, y: 50, w: 80, h: 0, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 4, cap: 'round' }),
  ]),
  item('basic-arrow', 'Arrow', [
    mk('s1', { type: 'line', x: 10, y: 50, w: 80, h: 0, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 4, cap: 'round', markerEnd: 'triangle' }),
  ]),
  item('basic-pill', 'Pill', [mk('s1', { type: 'rect', x: 8, y: 28, w: 84, h: 44, radius: 22, rx: 22, ry: 22 })]),
  item('basic-heart', 'Heart', [
    mk('s1', {
      type: 'path',
      d: 'M 50 86 C 50 86 10 60 10 34 C 10 19 22 10 34 10 C 42 10 47 15 50 21 C 53 15 58 10 66 10 C 78 10 90 19 90 34 C 90 60 50 86 50 86 Z',
      box0: { x: 10, y: 10, w: 80, h: 76 },
      x: 10,
      y: 12,
      w: 80,
      h: 76,
    }),
  ]),
];

export const DECORATIVE_ELEMENTS: readonly ElementItem[] = [
  item('dec-frame', 'Picture frame', [
    mk('s1', { type: 'rect', x: 8, y: 8, w: 84, h: 84, radius: 4, rx: 4, ry: 4, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 3.5 }),
    mk('s2', { type: 'rect', x: 17, y: 17, w: 66, h: 66, radius: 2, rx: 2, ry: 2, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 1.75 }),
  ]),
  item('dec-ribbon', 'Ribbon', [
    mk('s1', { type: 'path', d: 'M 6 36 L 26 36 L 26 66 L 6 66 L 14 51 Z', box0: { x: 6, y: 36, w: 20, h: 30 }, x: 6, y: 36, w: 20, h: 30, fill: '#475569' }),
    mk('s2', { type: 'path', d: 'M 74 36 L 94 36 L 86 51 L 94 66 L 74 66 Z', box0: { x: 74, y: 36, w: 20, h: 30 }, x: 74, y: 36, w: 20, h: 30, fill: '#475569' }),
    mk('s3', { type: 'rect', x: 20, y: 30, w: 60, h: 42, radius: 4, rx: 4, ry: 4, fill: DEFAULT_FILL }),
  ]),
  item('dec-sparkles', 'Sparkles', [
    mk('s1', { type: 'path', d: 'M 44 10 L 52 36 L 78 44 L 52 52 L 44 78 L 36 52 L 10 44 L 36 36 Z', box0: { x: 10, y: 10, w: 68, h: 68 }, x: 10, y: 10, w: 68, h: 68 }),
    mk('s2', { type: 'path', d: 'M 78 12 L 82 22 L 92 26 L 82 30 L 78 40 L 74 30 L 64 26 L 74 22 Z', box0: { x: 64, y: 12, w: 28, h: 28 }, x: 64, y: 12, w: 28, h: 28 }),
    mk('s3', { type: 'path', d: 'M 74 66 L 77 74 L 85 77 L 77 80 L 74 88 L 71 80 L 63 77 L 71 74 Z', box0: { x: 63, y: 66, w: 22, h: 22 }, x: 63, y: 66, w: 22, h: 22 }),
  ]),
  item('dec-badge', 'Badge', [
    mk('s1', primShape(8, 8, 92, 92, { kind: 'star', sides: 12, inner: 0.78, round: 0.3 })),
    mk('s2', { type: 'ellipse', x: 24, y: 24, w: 52, h: 52, fill: null, stroke: '#e2e8f0', strokeWidth: 2 }),
  ]),
  item('dec-speech', 'Speech bubble', [
    mk('s1', {
      type: 'path',
      d: 'M 18 14 L 82 14 C 88 14 92 18 92 24 L 92 60 C 92 66 88 70 82 70 L 42 70 L 24 86 L 28 70 L 18 70 C 12 70 8 66 8 60 L 8 24 C 8 18 12 14 18 14 Z',
      box0: { x: 8, y: 14, w: 84, h: 72 },
      x: 8,
      y: 14,
      w: 84,
      h: 72,
    }),
  ]),
  item('dec-divider', 'Divider', [
    mk('s1', { type: 'line', x: 6, y: 50, w: 32, h: 0, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 3, cap: 'round' }),
    mk('s2', { type: 'path', d: 'M 50 38 L 62 50 L 50 62 L 38 50 Z', box0: { x: 38, y: 38, w: 24, h: 24 }, x: 38, y: 38, w: 24, h: 24 }),
    mk('s3', { type: 'line', x: 62, y: 50, w: 32, h: 0, fill: null, stroke: DEFAULT_STROKE, strokeWidth: 3, cap: 'round' }),
  ]),
];

function cloneShapeScaled(s: VectorShape, ox: number, oy: number, k: number): ShapeSpec {
  const copy: VectorShape = structuredClone(s);
  const { id: _id, ...rest } = copy;
  return {
    ...rest,
    x: ox + copy.x * k,
    y: oy + copy.y * k,
    w: copy.w * k,
    h: copy.h * k,
    radius: (copy.radius ?? 0) * k,
    ...(copy.rx != null ? { rx: copy.rx * k } : {}),
    ...(copy.ry != null ? { ry: copy.ry * k } : {}),
    strokeWidth: copy.strokeWidth > 0 ? Math.max(1, Math.round(copy.strokeWidth * k * 10) / 10) : 0,
  };
}

/** Insert an element item centered on the active page (~28% of page min-dimension) in 1 undo step and select it. */
export function insertElementItem(
  sessionId: string,
  docId: string,
  el: ElementItem,
  at?: { x: number; y: number },
): string | null {
  const doc = getDoc(sessionId, docId);
  if (!doc || !el.shapes.length) return null;
  const ap = activePageOf(doc);
  const vb = el.viewBox ?? { w: 100, h: 100 };
  const target = Math.max(24, Math.round(Math.min(ap.width, ap.height) * 0.28));
  const k = target / Math.max(1, vb.w, vb.h);
  const w = vb.w * k;
  const h = vb.h * k;
  const ox = at && Number.isFinite(at.x) ? at.x - w / 2 : ap.x + (ap.width - w) / 2;
  const oy = at && Number.isFinite(at.y) ? at.y - h / 2 : ap.y + (ap.height - h) / 2;
  const layer = newVectorLayer(el.name, el.shapes.map((s) => cloneShapeScaled(s, ox, oy, k)));
  mutateDoc(sessionId, docId, (d) => insertLayer(d, layer, 'above'));
  setObjectPick(docId, { layerId: layer.id, ids: layer.shapes.map((s) => s.id) });
  return layer.id;
}

/** Create an empty ElementCollection inside `doc.elementPacks` (1 undo step). */
export function createElementCollection(sessionId: string, docId: string, name: string): ElementCollection | null {
  const n = name.trim();
  if (!n || !getDoc(sessionId, docId)) return null;
  const col: ElementCollection = { id: uid('ecol'), name: n, items: [] };
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    elementPacks: [...(d.elementPacks ?? []), col],
  }));
  return col;
}

/** Delete an ElementCollection from `doc.elementPacks` (1 undo step). */
export function deleteElementCollection(sessionId: string, docId: string, collectionId: string): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc?.elementPacks?.some((c) => c.id === collectionId)) return false;
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    elementPacks: (d.elementPacks ?? []).filter((c) => c.id !== collectionId),
  }));
  return true;
}

function normalizeShapesToItem(shapes: readonly VectorShape[], name: string): ElementItem {
  const boxes = shapes.map(shapeBox);
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const k = 100 / Math.max(bw, bh);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const normShapes: VectorShape[] = shapes.map((s) => {
    const c: VectorShape = structuredClone(s);
    const { clipBy: _c, groupId: _g, ...rest } = c;
    return {
      ...rest,
      id: uid('shp'),
      x: round2((c.x - minX) * k),
      y: round2((c.y - minY) * k),
      w: round2(c.w * k),
      h: round2(c.h * k),
      radius: round2((c.radius ?? 0) * k),
      ...(c.rx != null ? { rx: round2(c.rx * k) } : {}),
      ...(c.ry != null ? { ry: round2(c.ry * k) } : {}),
      strokeWidth: c.strokeWidth > 0 ? Math.max(1, round2(c.strokeWidth * k)) : 0,
    };
  });
  return {
    id: uid('elm'),
    name,
    shapes: normShapes,
    viewBox: { w: Math.max(1, round2(bw * k)), h: Math.max(1, round2(bh * k)) },
  };
}

/** Capture currently selected vector shapes (or active vector layer) into `collectionId`. */
export function addSelectedToCollection(sessionId: string, docId: string, collectionId: string, itemName?: string): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc?.elementPacks?.some((c) => c.id === collectionId)) return false;
  const picks = objectPicks(docId);
  const pickedShapes: VectorShape[] = [];
  for (const p of picks) {
    const l = doc.layers.find((ly) => ly.id === p.layerId);
    if (l?.type !== 'vector') continue;
    for (const s of l.shapes) if (p.ids.includes(s.id)) pickedShapes.push(s);
  }
  if (!pickedShapes.length) {
    const act = activeLayer(doc);
    if (act?.type === 'vector' && act.shapes.length) pickedShapes.push(...act.shapes);
  }
  if (!pickedShapes.length) return false;
  const label = itemName?.trim() || pickedShapes[0].name || `Element ${((doc.elementPacks.find((c) => c.id === collectionId)?.items.length) ?? 0) + 1}`;
  const entry = normalizeShapesToItem(pickedShapes, label);
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    elementPacks: (d.elementPacks ?? []).map((c) => (c.id === collectionId ? { ...c, items: [...c.items, entry] } : c)),
  }));
  return true;
}

/** Remove one element item from an in-doc collection (1 undo step). */
export function removeItemFromCollection(sessionId: string, docId: string, collectionId: string, itemId: string): boolean {
  const doc = getDoc(sessionId, docId);
  const col = doc?.elementPacks?.find((c) => c.id === collectionId);
  if (!col || !col.items.some((i) => i.id === itemId)) return false;
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    elementPacks: (d.elementPacks ?? []).map((c) =>
      c.id === collectionId ? { ...c, items: c.items.filter((i) => i.id !== itemId) } : c,
    ),
  }));
  return true;
}

const MAX_JSON_PACK_BYTES = 2 * 1024 * 1024;
const MAX_PACK_ITEMS = 128;
const MAX_ITEM_SHAPES = 256;
const ALLOWED_SHAPE_TYPES = new Set(['rect', 'ellipse', 'line', 'path']);

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function sanitizeJsonShape(raw: unknown): VectorShape | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.type !== 'string' || !ALLOWED_SHAPE_TYPES.has(r.type)) return null;
  if (!isFiniteNum(r.x) || !isFiniteNum(r.y) || !isFiniteNum(r.w) || !isFiniteNum(r.h)) return null;
  if (r.x2 !== undefined && !isFiniteNum(r.x2)) return null;
  if (r.y2 !== undefined && !isFiniteNum(r.y2)) return null;
  const radius = r.radius === undefined ? 0 : isFiniteNum(r.radius) ? r.radius : null;
  const strokeWidth = r.strokeWidth === undefined ? 0 : isFiniteNum(r.strokeWidth) ? r.strokeWidth : null;
  if (radius === null || strokeWidth === null) return null;

  const shape: VectorShape = {
    id: uid('shp'),
    type: r.type as ShapeSpec['type'],
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    fill: typeof r.fill === 'string' || r.fill === null ? r.fill : null,
    stroke: typeof r.stroke === 'string' || r.stroke === null ? r.stroke : null,
    strokeWidth,
    radius,
  };
  if (typeof r.d === 'string') shape.d = r.d;
  if (r.box0 && typeof r.box0 === 'object') {
    const b = r.box0 as Record<string, unknown>;
    if (!isFiniteNum(b.x) || !isFiniteNum(b.y) || !isFiniteNum(b.w) || !isFiniteNum(b.h)) return null;
    shape.box0 = { x: b.x, y: b.y, w: b.w, h: b.h };
  }
  if (isFiniteNum(r.rx)) shape.rx = r.rx;
  if (isFiniteNum(r.ry)) shape.ry = r.ry;
  if (isFiniteNum(r.fillOpacity)) shape.fillOpacity = r.fillOpacity;
  if (isFiniteNum(r.strokeOpacity)) shape.strokeOpacity = r.strokeOpacity;
  if (r.fillRule === 'evenodd') shape.fillRule = 'evenodd';
  if (r.cap === 'butt' || r.cap === 'round' || r.cap === 'square') shape.cap = r.cap;
  if (r.join === 'miter' || r.join === 'round' || r.join === 'bevel') shape.join = r.join;
  if (typeof r.name === 'string') shape.name = r.name;
  return shape;
}

function sanitizeJsonItem(raw: unknown, idx: number): ElementItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (!Array.isArray(rec.shapes) || !rec.shapes.length || rec.shapes.length > MAX_ITEM_SHAPES) return null;
  const shapes: VectorShape[] = [];
  for (const s of rec.shapes) {
    const clean = sanitizeJsonShape(s);
    if (!clean) return null;
    shapes.push(clean);
  }
  let viewBox: { w: number; h: number } | undefined;
  if (rec.viewBox !== undefined) {
    if (!rec.viewBox || typeof rec.viewBox !== 'object') return null;
    const vb = rec.viewBox as Record<string, unknown>;
    if (!isFiniteNum(vb.w) || vb.w <= 0 || !isFiniteNum(vb.h) || vb.h <= 0) return null;
    viewBox = { w: vb.w, h: vb.h };
  }
  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : uid('elm'),
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `Element ${idx + 1}`,
    shapes,
    ...(viewBox ? { viewBox } : {}),
  };
}

/** Import a `.json` element pack or `.svg` file into `doc.elementPacks` (1 undo step). */
export function importElementPack(
  sessionId: string,
  docId: string,
  filename: string,
  text: string,
): { ok: true; collection: ElementCollection } | { ok: false; error: string } {
  if (!getDoc(sessionId, docId)) return { ok: false, error: 'Document not found.' };
  const baseName = filename.replace(/\.[^.]+$/, '').trim() || 'Imported pack';
  const lower = filename.trim().toLowerCase();
  let col: ElementCollection;

  if (lower.endsWith('.svg') || text.trimStart().startsWith('<')) {
    const clean = sanitizeSvg(text);
    if ('error' in clean) return { ok: false, error: clean.error };
    const walked = walkSvg(clean.root);
    const shapes: VectorShape[] = walked.items
      .filter((i): i is Extract<typeof i, { kind: 'shape' }> => i.kind === 'shape')
      .map((i) => ({ ...i.shape, id: uid('shp') }));
    if (!shapes.length) return { ok: false, error: 'No vector shapes found in SVG.' };
    col = { id: uid('ecol'), name: baseName, items: [normalizeShapesToItem(shapes, baseName)] };
  } else {
    if (text.length > MAX_JSON_PACK_BYTES) return { ok: false, error: 'JSON pack exceeds 2 MB limit.' };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'Invalid JSON pack.' };
    }
    const rawItems = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : null;
    if (!rawItems) return { ok: false, error: 'JSON pack must contain an items array.' };
    if (rawItems.length > MAX_PACK_ITEMS) return { ok: false, error: `JSON pack exceeds ${MAX_PACK_ITEMS} items limit.` };
    const items = rawItems.map(sanitizeJsonItem).filter((x): x is ElementItem => x !== null);
    if (!items.length) return { ok: false, error: 'No valid elements found in JSON pack.' };
    const packName =
      !Array.isArray(parsed) && parsed && typeof parsed === 'object' && typeof (parsed as { name?: unknown }).name === 'string'
        ? (parsed as { name: string }).name.trim() || baseName
        : baseName;
    col = { id: uid('ecol'), name: packName, items };
  }

  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    elementPacks: [...(d.elementPacks ?? []), col],
  }));
  return { ok: true, collection: col };
}

export const elementSetsOf = (library: readonly Subject[] = useStore.getState().library): Subject[] =>
  library.filter((s) => s.template === 'elements' && s.versionId);

/** Save an ElementCollection (empty or populated) to the Library (`template: 'elements'`). */
export async function saveElementCollectionToLibrary(sessionId: string, collection: ElementCollection): Promise<Subject | null> {
  const n = collection.name.trim();
  if (!n) return null;
  const tmpDoc: DesignDoc = {
    ...createDoc(n, 400, 400),
    elementPacks: [{ ...collection, name: n, items: structuredClone(collection.items) }],
  };
  const keep = useStore.getState().sessions[sessionId]?.activeDocId;
  addDoc(sessionId, tmpDoc, { select: false });
  try {
    const description = `${collection.items.length} ${collection.items.length === 1 ? 'element' : 'elements'}`;
    const named = elementSetsOf().filter((s) => s.name === n);
    const same = named.length === 1 ? named[0] : undefined;
    if (same) {
      return await saveItem({
        subjectId: same.id,
        mode: 'overwrite',
        space: 'designer',
        by: 'user',
        sessionId,
        docId: tmpDoc.id,
        description,
        label: 'Elements collection',
      });
    }
    return await saveAsNew({
      sessionId,
      docId: tmpDoc.id,
      name: n,
      kind: 'moodboard',
      space: 'designer',
      by: 'user',
      description,
      label: 'Elements collection',
      template: 'elements',
    });
  } finally {
    deleteDoc(sessionId, tmpDoc.id, { permanent: true });
    if (keep && getDoc(sessionId, keep)) selectDoc(sessionId, keep);
  }
}

/** Load an ElementCollection from a Library entry. */
export async function loadElementCollectionFromLibrary(id: string): Promise<ElementCollection | null> {
  const entry = elementSetsOf().find((s) => s.id === id);
  const snap = entry?.versionId ? await readKitVersion(entry.versionId).catch(() => null) : null;
  return snap?.doc?.elementPacks?.[0] ?? null;
}

/** Load a Library elements collection into `doc.elementPacks`. */
export async function importLibraryCollectionToDoc(sessionId: string, docId: string, id: string): Promise<boolean> {
  const col = await loadElementCollectionFromLibrary(id);
  if (!col || !getDoc(sessionId, docId)) return false;
  mutateDoc(sessionId, docId, (d) => {
    const existing = d.elementPacks ?? [];
    const idx = existing.findIndex((c) => c.id === col.id);
    const next = idx >= 0 ? existing.map((c, i) => (i === idx ? col : c)) : [...existing, col];
    return { ...d, updatedAt: Date.now(), elementPacks: next };
  });
  return true;
}

/** Delete a saved elements collection from the Library. */
export async function removeElementCollectionFromLibrary(id: string): Promise<void> {
  const entry = elementSetsOf().find((s) => s.id === id);
  if (entry) await deleteItem(entry.id);
}
