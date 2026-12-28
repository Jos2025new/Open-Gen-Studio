import { uid } from '../../lib/id';
import type { DesignDoc, Layer, Page, PageRole, VectorShape } from '../types';
import { cloneLayer, scaleLayer, shapeBox, touch, translateLayer, unionBox, type Box } from './doc';
import { getDoc, mutateDoc } from './docActions';
import { copyLayerPixels } from './raster';
import {
  activePageOf, boxInsideBox, DEFAULT_PAGE_GAP, findPage, isPageRole, PAGE_1_ID, pageBox, pagesOf, withPages,
} from './pages';
import { layerBox } from './render';
import { strokeBox } from './strokes';

export interface AddPageOptions {
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  background?: string | null;
  role?: PageRole;
  excludeFromOutline?: boolean;
  excludeFromNumbering?: boolean;
}

export interface PagePropsPatch {
  name?: string;
  role?: PageRole | null;
  excludeFromOutline?: boolean;
  excludeFromNumbering?: boolean;
}

function nextPagePosition(pages: Page[]): { x: number; y: number; width: number; height: number; background: string | null } {
  const last = pages[pages.length - 1];
  return {
    x: Math.round(last.x + last.width + DEFAULT_PAGE_GAP),
    y: Math.round(last.y),
    width: last.width,
    height: last.height,
    background: last.background,
  };
}

function nextPageName(pages: Page[], base?: string): string {
  if (base?.trim()) return base.trim();
  const used = new Set(pages.map((p) => p.name));
  let n = pages.length + 1;
  while (used.has(`Page ${n}`)) n++;
  return `Page ${n}`;
}

export function addPage(doc: DesignDoc, opts: AddPageOptions = {}): { doc: DesignDoc; page: Page } {
  const pages = pagesOf(doc);
  const def = nextPagePosition(pages);
  const rx = opts.x !== undefined && Number.isFinite(opts.x) ? Math.round(opts.x) : def.x;
  const ry = opts.y !== undefined && Number.isFinite(opts.y) ? Math.round(opts.y) : def.y;
  const rw = opts.width !== undefined && Number.isFinite(opts.width) ? opts.width : def.width;
  const rh = opts.height !== undefined && Number.isFinite(opts.height) ? opts.height : def.height;
  const page: Page = {
    id: uid('pg'),
    name: nextPageName(pages, opts.name),
    x: rx,
    y: ry,
    width: Math.max(1, Math.round(rw)),
    height: Math.max(1, Math.round(rh)),
    background: opts.background !== undefined ? opts.background : def.background,
    ...(opts.role && isPageRole(opts.role) ? { role: opts.role } : {}),
    ...(opts.excludeFromOutline ? { excludeFromOutline: true } : {}),
    ...(opts.excludeFromNumbering ? { excludeFromNumbering: true } : {}),
  };
  return { doc: withPages(doc, [...pages, page], page.id), page };
}

function cloneLayerShifted(layer: Layer, dx: number, dy: number): Layer {
  const out = translateLayer(cloneLayer(layer), dx, dy);
  copyLayerPixels(layer, out);
  return out;
}

function safeLayerBox(l: Layer): Box | null {
  try {
    const b = layerBox(l);
    if (b) return b;
  } catch { /* headless jsdom without 2D canvas for text measurement */ }
  if (l.type === 'vector') return unionBox(l.shapes.map(shapeBox));
  if (l.type === 'text') {
    const size = l.fontSize || 16;
    return { x: l.x, y: l.y, w: Math.max(1, l.width || size * Math.max(1, l.text.length * 0.6)), h: Math.max(1, size * 1.2) };
  }
  return null;
}

/**
 * The part of a layer that lies fully inside a page, per OBJECT (Figma's frame children): the shapes and strokes of a
 * vector layer whose own box is inside; any other layer (image, painted, text, masked vector) whole when its box is.
 * Null when nothing of it is inside; `whole` when all of it is. A clipping group (the clip and the shapes it clips) is
 * one object: it goes only when all of it is inside. Locked shapes stay when moving (they do not change on the
 * canvas); `withLocked` takes them too (duplicating copies them, still locked, and edits nothing).
 */
function insidePart(l: Layer, rect: Box, withLocked = false): { whole: boolean; part: Layer } | null {
  if (l.type === 'fx') return null;
  if (l.type !== 'vector' || l.pixelMask) {
    const b = safeLayerBox(l);
    return b && boxInsideBox(b, rect) ? { whole: true, part: l } : null;
  }
  const inside = (b: Box | null) => Boolean(b && boxInsideBox(b, rect));
  const ok = (sh: VectorShape) => (withLocked || !sh.locked) && inside(shapeBox(sh));
  const clips = new Set(l.shapes.filter((sh) => sh.isClip).map((sh) => sh.id));
  const groupOf = (sh: VectorShape) => (clips.has(sh.id) ? sh.id : sh.clipBy && clips.has(sh.clipBy) ? sh.clipBy : undefined);
  const groupOk = new Map<string, boolean>();
  for (const sh of l.shapes) { const g = groupOf(sh); if (g) groupOk.set(g, (groupOk.get(g) ?? true) && ok(sh)); }
  const keep = new Set(l.shapes.filter((sh) => { const g = groupOf(sh); return g ? groupOk.get(g) : ok(sh); }).map((sh) => sh.id));
  const shapes = l.shapes.filter((sh) => keep.has(sh.id));
  const strokes = (l.strokes ?? []).filter((s) => inside(strokeBox(s)));
  if (!shapes.length && !strokes.length) return null;
  const whole = shapes.length === l.shapes.length && strokes.length === (l.strokes ?? []).length;
  return { whole, part: whole ? l : { ...l, shapes, ...(l.strokes ? { strokes } : {}) } };
}

/** A layer with the objects of `part` (same ids) moved by dx, dy. */
function moveInside(l: Layer, part: Layer, dx: number, dy: number): Layer {
  const moved = translateLayer(part, dx, dy);
  if (moved.type !== 'vector' || l.type !== 'vector') return moved;
  const by = new Map<string, unknown>([...moved.shapes.map((s) => [s.id, s] as const), ...(moved.strokes ?? []).map((s) => [s.id, s] as const)]);
  return { ...l, shapes: l.shapes.map((s) => (by.get(s.id) as typeof s) ?? s), ...(l.strokes ? { strokes: l.strokes.map((s) => (by.get(s.id) as typeof s) ?? s) } : {}) };
}

function scaleInside(l: Layer, part: Layer, scale: number, ax: number, ay: number, dx: number, dy: number): Layer {
  const scaled = scaleLayer(part, scale, scale, ax, ay);
  const placed = dx || dy ? translateLayer(scaled, dx, dy) : scaled;
  if (placed.type !== 'vector' || l.type !== 'vector') return placed;
  const by = new Map<string, unknown>([...placed.shapes.map((s) => [s.id, s] as const), ...(placed.strokes ?? []).map((s) => [s.id, s] as const)]);
  return { ...l, shapes: l.shapes.map((s) => (by.get(s.id) as typeof s) ?? s), ...(l.strokes ? { strokes: l.strokes.map((s) => (by.get(s.id) as typeof s) ?? s) } : {}) };
}

export function duplicatePage(doc: DesignDoc, pageId: string, withObjects = false): { doc: DesignDoc; page: Page } {
  const pages = pagesOf(doc);
  const src = findPage(doc, pageId);
  const def = nextPagePosition(pages);
  const page: Page = {
    id: uid('pg'),
    name: `${src.name} copy`,
    x: def.x,
    y: def.y,
    width: src.width,
    height: src.height,
    background: src.background,
    ...(src.role ? { role: src.role } : {}),
    ...(src.excludeFromOutline ? { excludeFromOutline: true } : {}),
    ...(src.excludeFromNumbering ? { excludeFromNumbering: true } : {}),
  };
  let nextDoc = withPages(doc, [...pages, page], page.id);
  if (withObjects) {
    const srcRect = pageBox(src);
    const dx = page.x - src.x;
    const dy = page.y - src.y;
    const copies: Layer[] = [];
    for (const l of doc.layers) {
      const at = insidePart(l, srcRect, true);
      if (at) copies.push(at.whole ? cloneLayerShifted(l, dx, dy) : { ...cloneLayerShifted(at.part, dx, dy), name: `${l.name} copy` });
    }
    if (copies.length) nextDoc = touch({ ...nextDoc, layers: [...nextDoc.layers, ...copies] });
  }
  return { doc: nextDoc, page };
}

/** Delete a page, always keeping at least one page. Objects stay untouched on the canvas. */
export function deletePage(doc: DesignDoc, pageId: string): DesignDoc {
  const pages = pagesOf(doc);
  if (pages.length <= 1) return doc;
  const idx = pages.findIndex((p) => p.id === pageId);
  if (idx < 0) return doc;
  const rest = pages.filter((_, i) => i !== idx);
  // Ensure index 0 keeps stable PAGE_1_ID when promoted
  if (idx === 0 && rest.length > 0) rest[0] = { ...rest[0], id: PAGE_1_ID };
  const nextActive = doc.activePageId === pageId
    ? rest[Math.min(idx, rest.length - 1)].id
    : doc.activePageId;
  return withPages(doc, rest, nextActive);
}

const mapPage = (doc: DesignDoc, pageId: string, fn: (p: Page) => Page): DesignDoc =>
  withPages(doc, pagesOf(doc).map((p) => (p.id === pageId ? fn(p) : p)), doc.activePageId);

export function renamePage(doc: DesignDoc, pageId: string, name: string): DesignDoc {
  const clean = name.trim();
  return clean ? mapPage(doc, pageId, (p) => ({ ...p, name: clean })) : doc;
}

export function setPageProps(doc: DesignDoc, pageId: string, patch: PagePropsPatch): DesignDoc {
  return mapPage(doc, pageId, (p) => {
    const next: Page = { ...p };
    if (patch.name !== undefined) {
      const clean = patch.name.trim();
      if (clean) next.name = clean;
    }
    if (patch.role !== undefined) {
      if (patch.role === null) delete next.role;
      else if (isPageRole(patch.role)) next.role = patch.role;
    }
    if (patch.excludeFromOutline !== undefined) {
      if (patch.excludeFromOutline) next.excludeFromOutline = true;
      else delete next.excludeFromOutline;
    }
    if (patch.excludeFromNumbering !== undefined) {
      if (patch.excludeFromNumbering) next.excludeFromNumbering = true;
      else delete next.excludeFromNumbering;
    }
    return next;
  });
}

export function reorderPage(doc: DesignDoc, pageId: string, toIndex: number): DesignDoc {
  if (!Number.isFinite(toIndex)) return doc;
  const pages = [...pagesOf(doc)];
  const from = pages.findIndex((p) => p.id === pageId);
  if (from < 0) return doc;
  const target = Math.max(0, Math.min(pages.length - 1, Math.round(toIndex)));
  if (from === target) return doc;
  const [moved] = pages.splice(from, 1);
  pages.splice(target, 0, moved);
  // Keep PAGE_1_ID on index 0 and track activePageId across id swap in BOTH directions
  const oldFirstId = pages[0].id;
  let demotedP1NewId: string | null = null;
  if (oldFirstId !== PAGE_1_ID) {
    const oldP1 = pages.findIndex((p) => p.id === PAGE_1_ID);
    if (oldP1 >= 0) {
      demotedP1NewId = uid('pg');
      pages[oldP1] = { ...pages[oldP1], id: demotedP1NewId };
    }
    pages[0] = { ...pages[0], id: PAGE_1_ID };
  }
  const curActive = doc.activePageId ?? PAGE_1_ID;
  const active = curActive === oldFirstId
    ? PAGE_1_ID
    : curActive === PAGE_1_ID && demotedP1NewId
      ? demotedP1NewId
      : doc.activePageId;
  return withPages(doc, pages, active);
}

/** Moving a page takes the objects fully inside it along by default (Figma frames), as the page overlay does. */
export function movePage(doc: DesignDoc, pageId: string, x: number, y: number, moveObjects = true): DesignDoc {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return doc;
  const pages = pagesOf(doc);
  const src = pages.find((p) => p.id === pageId);
  if (!src) return doc;
  const nx = Math.round(x);
  const ny = Math.round(y);
  const dx = nx - src.x;
  const dy = ny - src.y;
  if (dx === 0 && dy === 0) return doc;
  const nextPages = pages.map((p) => (p.id === pageId ? { ...p, x: nx, y: ny } : p));
  let nextDoc = withPages(doc, nextPages, doc.activePageId);
  if (moveObjects) {
    const srcRect = pageBox(src);
    // Moving a page is layout, not editing: locked layers and locked shapes move along with their page (matching arrangePages).
    const layers = nextDoc.layers.map((l) => {
      const at = insidePart(l, srcRect, true);
      return at ? moveInside(l, at.part, dx, dy) : l;
    });
    nextDoc = touch({ ...nextDoc, layers });
  }
  return nextDoc;
}

/** True when the page has vector/text content and no raster layers (or pixel masks) inside its bounds. */
export function isPageVectorOnly(doc: DesignDoc, pageId: string): boolean {
  const src = pagesOf(doc).find((p) => p.id === pageId);
  if (!src) return false;
  const rect = pageBox(src);
  let hasVectorOrText = false;
  for (const l of doc.layers) {
    if (l.type === 'fx') continue;
    const at = insidePart(l, rect, true);
    if (!at) continue;
    if (l.type === 'raster' || (l.type === 'vector' && l.pixelMask)) return false;
    if (l.type === 'vector' || l.type === 'text') hasVectorOrText = true;
  }
  return hasVectorOrText;
}

export function resizePage(doc: DesignDoc, pageId: string, width: number, height: number, x?: number, y?: number, scaleContent = false): DesignDoc {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return doc;
  const nw = Math.max(1, Math.round(width));
  const nh = Math.max(1, Math.round(height));
  const src = pagesOf(doc).find((p) => p.id === pageId);
  const hasX = x !== undefined && Number.isFinite(x);
  const hasY = y !== undefined && Number.isFinite(y);
  const nx = hasX ? Math.round(x) : (src?.x ?? 0);
  const ny = hasY ? Math.round(y) : (src?.y ?? 0);
  let nextDoc = mapPage(doc, pageId, (p) => ({ ...p, width: nw, height: nh, x: hasX ? nx : p.x, y: hasY ? ny : p.y }));
  if (scaleContent && src && src.width > 0 && src.height > 0 && (nw !== src.width || nh !== src.height)) {
    const pages = pagesOf(doc);
    const scale = Math.min(nw / src.width, nh / src.height);
    const dx = (nx - src.x) + (nw - src.width * scale) / 2;
    const dy = (ny - src.y) + (nh - src.height * scale) / 2;
    const layers = nextDoc.layers.map((l) => {
      if (l.type === 'fx') return l;
      const part = partitionLayersByPage([l], pages).get(pageId)?.[0];
      return part ? scaleInside(l, part, scale, src.x, src.y, dx, dy) : l;
    });
    nextDoc = touch({ ...nextDoc, layers });
  }
  return nextDoc;
}

export function fitPageToBox(doc: DesignDoc, pageId: string, box: Box | null, margin = 0): DesignDoc {
  if (!box || box.w <= 0 || box.h <= 0) return doc;
  const m = Math.max(0, Math.round(margin));
  return resizePage(doc, pageId, Math.ceil(box.w) + m * 2, Math.ceil(box.h) + m * 2, Math.floor(box.x) - m, Math.floor(box.y) - m);
}

export function fitPageToContent(doc: DesignDoc, pageId: string, margin = 0): DesignDoc {
  const target = pagesOf(doc).find((p) => p.id === pageId);
  const pb = target ? pageBox(target) : null;
  const hits = (b: Box | null): b is Box => b != null && (!pb || (b.x < pb.x + pb.w && b.x + b.w > pb.x && b.y < pb.y + pb.h && b.y + b.h > pb.y));
  const boxes: Box[] = [];
  for (const l of doc.layers) {
    if (!l.visible || l.type === 'fx') continue;
    if (l.type === 'vector' && !l.pixelMask) {
      for (const s of l.shapes) { const b = shapeBox(s); if (hits(b)) boxes.push(b); }
      for (const st of l.strokes ?? []) { const b = strokeBox(st); if (hits(b)) boxes.push(b); }
    } else {
      const b = safeLayerBox(l);
      if (hits(b)) boxes.push(b);
    }
  }
  return fitPageToBox(doc, pageId, unionBox(boxes), margin);
}

export function setPageBackground(doc: DesignDoc, pageId: string, background: string | null): DesignDoc {
  return mapPage(doc, pageId, (p) => ({ ...p, background }));
}

function selectPage(doc: DesignDoc, pageId: string): DesignDoc {
  const found = pagesOf(doc).find((p) => p.id === pageId);
  if (!found || doc.activePageId === found.id) return doc;
  return { ...doc, activePageId: found.id };
}

/* ── Store-connected actions (each is a single undo step via mutateDoc) ── */

export function addPageAction(sessionId: string, docId: string, opts: AddPageOptions = {}): Page | null {
  let created: Page | null = null;
  mutateDoc(sessionId, docId, (doc) => {
    const res = addPage(doc, opts);
    created = res.page;
    return res.doc;
  });
  return created;
}

export function duplicatePageAction(sessionId: string, docId: string, pageId?: string, withObjects = false): Page | null {
  let created: Page | null = null;
  mutateDoc(sessionId, docId, (doc) => {
    const id = pageId ?? activePageOf(doc).id;
    const res = duplicatePage(doc, id, withObjects);
    created = res.page;
    return res.doc;
  });
  return created;
}

export function deletePageAction(sessionId: string, docId: string, pageId?: string): void {
  mutateDoc(sessionId, docId, (doc) => deletePage(doc, pageId ?? activePageOf(doc).id));
}

export function renamePageAction(sessionId: string, docId: string, pageId: string, name: string): void {
  mutateDoc(sessionId, docId, (doc) => renamePage(doc, pageId, name));
}

export function setPagePropsAction(sessionId: string, docId: string, pageId: string, patch: PagePropsPatch): void {
  mutateDoc(sessionId, docId, (doc) => setPageProps(doc, pageId, patch));
}

export function reorderPageAction(sessionId: string, docId: string, pageId: string, toIndex: number): void {
  mutateDoc(sessionId, docId, (doc) => reorderPage(doc, pageId, toIndex));
}

export function movePageAction(sessionId: string, docId: string, pageId: string, x: number, y: number, moveObjects = true): void {
  mutateDoc(sessionId, docId, (doc) => movePage(doc, pageId, x, y, moveObjects));
}

export function resizePageAction(sessionId: string, docId: string, pageId: string, width: number, height: number, x?: number, y?: number, scaleContent = false): void {
  mutateDoc(sessionId, docId, (doc) => resizePage(doc, pageId, width, height, x, y, scaleContent));
}

export function fitPageAction(sessionId: string, docId: string, pageId: string, box: Box | null, margin = 0): void {
  mutateDoc(sessionId, docId, (doc) => (box ? fitPageToBox(doc, pageId, box, margin) : fitPageToContent(doc, pageId, margin)));
}

export function setPageBackgroundAction(sessionId: string, docId: string, pageId: string, background: string | null): void {
  mutateDoc(sessionId, docId, (doc) => setPageBackground(doc, pageId, background));
}

export function selectPageAction(sessionId: string, docId: string, pageId: string): void {
  mutateDoc(sessionId, docId, (doc) => selectPage(doc, pageId), { record: false });
}

export type PageLayoutKind = 'row' | 'pairs' | 'spreads' | 'grid' | 'column';

/** Largest-overlap owner page for a bounding box (tolerates slight bleed past the page edge without grouping). */
function ownerPageOfBox(b: Box | null, pages: readonly Page[]): Page | null {
  if (!b) return null;
  let best: Page | null = null;
  let bestArea = 0;
  for (const pg of pages) {
    const x0 = Math.max(b.x, pg.x), y0 = Math.max(b.y, pg.y);
    const x1 = Math.min(b.x + b.w, pg.x + pg.width), y1 = Math.min(b.y + b.h, pg.y + pg.height);
    const area = x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
    if (area > bestArea) {
      bestArea = area;
      best = pg;
    }
  }
  return best;
}

/** Assign each vector shape to its owner page, keeping clipping groups (mask + clipped shapes) together via union box. */
function vectorShapeOwnerMap(shapes: readonly VectorShape[], pages: readonly Page[]): Map<string, string | null> {
  const clips = new Set(shapes.filter((sh) => sh.isClip).map((sh) => sh.id));
  const groupKey = (sh: VectorShape) => (clips.has(sh.id) ? sh.id : sh.clipBy && clips.has(sh.clipBy) ? sh.clipBy : null);
  const groupOwner = new Map<string, string | null>();
  for (const cid of clips) {
    const members = shapes.filter((sh) => groupKey(sh) === cid);
    groupOwner.set(cid, ownerPageOfBox(unionBox(members.map(shapeBox)), pages)?.id ?? null);
  }
  const out = new Map<string, string | null>();
  for (const sh of shapes) {
    const g = groupKey(sh);
    out.set(sh.id, g ? (groupOwner.get(g) ?? null) : (ownerPageOfBox(shapeBox(sh), pages)?.id ?? null));
  }
  return out;
}

/**
 * Single source of truth for largest-overlap ownership of layers/objects across `pages`:
 * - FX layers have no spatial box (assigned to `fallbackPageId` when given, otherwise skipped).
 * - Unmasked vector layers split per shape (keeping clipping groups together) and per stroke.
 * - Other layers (raster, text, masked vector) belong to the page with largest box overlap.
 */
export function partitionLayersByPage(
  layers: readonly Layer[],
  pages: readonly Page[],
  fallbackPageId?: string,
): Map<string, Layer[]> {
  const byPage = new Map<string, Layer[]>(pages.map((p) => [p.id, []]));
  const push = (pgId: string | null | undefined, layer: Layer) => {
    const id = pgId ?? fallbackPageId;
    if (id) byPage.get(id)?.push(layer);
  };
  for (const l of layers) {
    if (l.type === 'fx') {
      push(null, l);
      continue;
    }
    if (l.type === 'vector' && !l.pixelMask) {
      const owners = vectorShapeOwnerMap(l.shapes, pages);
      for (const pg of pages) {
        const shapes = l.shapes.filter((sh) => (owners.get(sh.id) ?? fallbackPageId) === pg.id);
        const strokes = (l.strokes ?? []).filter((st) => (ownerPageOfBox(strokeBox(st), pages)?.id ?? fallbackPageId) === pg.id);
        if (shapes.length || strokes.length) {
          byPage.get(pg.id)!.push({ ...l, shapes, ...(l.strokes ? { strokes } : {}) });
        }
      }
      continue;
    }
    push(ownerPageOfBox(safeLayerBox(l), pages)?.id, l);
  }
  return byPage;
}

/** Count user-visible objects owned by `pageId` (used for template replacement confirmation). */
export function countPageObjects(doc: DesignDoc, pageId: string): number {
  const owned = partitionLayersByPage(doc.layers, pagesOf(doc)).get(pageId) ?? [];
  let count = 0;
  for (const l of owned) {
    if (l.type === 'vector' && !l.pixelMask) count += l.shapes.length + (l.strokes?.length ?? 0);
    else count++;
  }
  return count;
}

/** Remove all objects owned by `pageId` while leaving other pages' content intact. */
export function removePageObjects(doc: DesignDoc, pageId: string): DesignDoc {
  const pages = pagesOf(doc);
  const nextLayers: Layer[] = [];
  for (const l of doc.layers) {
    const owned = partitionLayersByPage([l], pages).get(pageId)?.[0];
    if (!owned) { nextLayers.push(l); continue; }
    if (l.type === 'vector' && !l.pixelMask && owned.type === 'vector') {
      const dropShapes = new Set(owned.shapes.map((sh) => sh.id));
      const dropStrokes = new Set((owned.strokes ?? []).map((st) => st.id));
      const shapes = l.shapes.filter((sh) => !dropShapes.has(sh.id));
      const strokes = (l.strokes ?? []).filter((st) => !dropStrokes.has(st.id));
      if (shapes.length === 0 && strokes.length === 0) continue;
      nextLayers.push({ ...l, shapes, ...(l.strokes ? { strokes } : {}) });
    }
  }
  const activeLayerId = nextLayers.some((l) => l.id === doc.activeLayerId) ? doc.activeLayerId : (nextLayers.at(-1)?.id ?? null);
  return { ...doc, layers: nextLayers, activeLayerId };
}

/** Re-arrange all pages cleanly in one atomic pass (no cross-page stealing), optionally moving each page's content with it. */
export function arrangePages(doc: DesignDoc, kind: PageLayoutKind, gap?: number, moveObjects = true, gridCols?: number): DesignDoc {
  const pages = pagesOf(doc);
  if (pages.length <= 1) return doc;
  const customGap = gap !== undefined ? Math.max(0, Math.round(gap)) : null;
  const targets = new Map<string, { x: number; y: number }>();
  if (kind === 'row') {
    const g = customGap ?? 24;
    let x = 0;
    for (const pg of pages) {
      targets.set(pg.id, { x, y: 0 });
      x += pg.width + g;
    }
  } else if (kind === 'column') {
    const g = customGap ?? 64;
    let y = 0;
    for (const pg of pages) {
      targets.set(pg.id, { x: 0, y });
      y += pg.height + g;
    }
  } else if (kind === 'pairs') {
    const colGap = customGap ?? 24;
    const rowGap = customGap ?? 64;
    let y = 0;
    for (let i = 0; i < pages.length; i += 2) {
      const left = pages[i];
      const right = pages[i + 1];
      targets.set(left.id, { x: 0, y });
      let rowH = left.height;
      if (right) {
        targets.set(right.id, { x: left.width + colGap, y });
        rowH = Math.max(rowH, right.height);
      }
      y += rowH + rowGap;
    }
  } else if (kind === 'grid') {
    const cols = gridCols !== undefined && Number.isFinite(gridCols) && gridCols >= 1
      ? Math.min(20, Math.round(gridCols))
      : Math.max(2, Math.ceil(Math.sqrt(pages.length)));
    const colGap = customGap ?? 32;
    const rowGap = customGap ?? 64;
    let y = 0;
    for (let i = 0; i < pages.length; i += cols) {
      const slice = pages.slice(i, i + cols);
      let x = 0;
      let rowH = 0;
      for (const pg of slice) {
        targets.set(pg.id, { x, y });
        x += pg.width + colGap;
        rowH = Math.max(rowH, pg.height);
      }
      y += rowH + rowGap;
    }
  } else {
    const cover = pages[0];
    const rowGap = customGap ?? 72;
    targets.set(cover.id, { x: cover.width, y: 0 });
    let y = cover.height + rowGap;
    for (let i = 1; i < pages.length; i += 2) {
      const left = pages[i];
      const right = pages[i + 1];
      targets.set(left.id, { x: 0, y });
      let rowH = left.height;
      if (right) {
        targets.set(right.id, { x: left.width, y });
        rowH = Math.max(rowH, right.height);
      }
      y += rowH + rowGap;
    }
  }

  const deltas = new Map<string, { dx: number; dy: number }>();
  let anyMoved = false;
  const nextPages = pages.map((pg) => {
    const t = targets.get(pg.id)!;
    const dx = t.x - pg.x, dy = t.y - pg.y;
    if (dx !== 0 || dy !== 0) anyMoved = true;
    deltas.set(pg.id, { dx, dy });
    return { ...pg, x: t.x, y: t.y };
  });
  if (!anyMoved) return doc;

  let next = withPages(doc, nextPages, doc.activePageId);
  if (!moveObjects) return next;

  const layers = next.layers.map((l) => {
    // Moving a page is layout, not editing: locked layers, locked shapes and clipping groups move with their owner page.
    const byPage = partitionLayersByPage([l], pages);
    let out: Layer = l;
    for (const pg of pages) {
      const d = deltas.get(pg.id);
      const part = byPage.get(pg.id)?.[0];
      if (!part || !d || (d.dx === 0 && d.dy === 0)) continue;
      out = l.type === 'vector' && !l.pixelMask ? moveInside(out, part, d.dx, d.dy) : translateLayer(out, d.dx, d.dy);
    }
    return out;
  });
  return touch({ ...next, layers });
}

export function arrangePagesAction(sessionId: string, docId: string, kind: PageLayoutKind, gap?: number, moveObjects = true): void {
  const cur = getDoc(sessionId, docId);
  if (!cur) return;
  const next = arrangePages(cur, kind, gap, moveObjects);
  if (next === cur) return;
  mutateDoc(sessionId, docId, () => next);
}
