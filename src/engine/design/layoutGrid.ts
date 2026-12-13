import { uid } from '../../lib/id';
import type { DesignDoc, DocGrid, LayoutGrid, Page } from '../types';
import { touch, type Box } from './doc';
import { mutateDoc } from './docActions';

export const DEFAULT_GUIDE_COLOR = '#2fb8ff';
export const DEFAULT_LAYOUT_GRID_COLOR = 'rgba(239, 68, 68, 0.14)';

/** Compute the world-space rectangles for every column or row band of a LayoutGrid on a Page. */
export function layoutGridBands(grid: LayoutGrid, page: Pick<Page, 'x' | 'y' | 'width' | 'height'>): Box[] {
  const count = Math.max(1, Math.min(64, Math.round(grid.count)));
  const margin = Math.max(0, grid.margin);
  const gutter = Math.max(0, grid.gutter);
  const out: Box[] = [];
  if (grid.kind === 'columns') {
    const avail = page.width - margin * 2 - gutter * (count - 1);
    if (avail <= 0) return out;
    const colW = avail / count;
    for (let i = 0; i < count; i++) {
      out.push({ x: page.x + margin + i * (colW + gutter), y: page.y, w: colW, h: page.height });
    }
  } else {
    const avail = page.height - margin * 2 - gutter * (count - 1);
    if (avail <= 0) return out;
    const rowH = avail / count;
    for (let i = 0; i < count; i++) {
      out.push({ x: page.x, y: page.y + margin + i * (rowH + gutter), w: page.width, h: rowH });
    }
  }
  return out;
}

export function addLayoutGrid(doc: DesignDoc, spec: Omit<LayoutGrid, 'id'>): { doc: DesignDoc; grid: LayoutGrid } {
  const grid: LayoutGrid = {
    id: uid('grd'),
    kind: spec.kind,
    count: Math.max(1, Math.round(spec.count)),
    gutter: Math.max(0, spec.gutter),
    margin: Math.max(0, spec.margin),
    color: spec.color,
    visible: spec.visible ?? true,
  };
  return { doc: touch({ ...doc, layoutGrids: [...(doc.layoutGrids ?? []), grid] }), grid };
}

export function removeLayoutGrid(doc: DesignDoc, gridId: string): DesignDoc {
  const next = (doc.layoutGrids ?? []).filter((g) => g.id !== gridId);
  return touch({ ...doc, layoutGrids: next.length ? next : undefined });
}

export function setDocGrid(doc: DesignDoc, patch: Partial<DocGrid>): DesignDoc {
  const next: DocGrid = { ...(doc.grid ?? {}), ...patch };
  return touch({ ...doc, grid: next });
}

export function setGuideColor(doc: DesignDoc, color: string | undefined): DesignDoc {
  const g = doc.guides ?? { x: [], y: [] };
  return touch({ ...doc, guides: { x: g.x, y: g.y, ...(color ? { color } : {}) } });
}

export interface GuideEdges {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
  centerX?: boolean;
  centerY?: boolean;
}

/** Add ruler guides aligned to the edges (and optional centers) of a world box, deduplicating existing lines. */
export function guidesFromBox(
  doc: DesignDoc,
  box: Box,
  edges: GuideEdges = { left: true, right: true, top: true, bottom: true },
): DesignDoc {
  const cur = doc.guides ?? { x: [], y: [] };
  const xs = new Set(cur.x.map((v) => Math.round(v * 100) / 100));
  const ys = new Set(cur.y.map((v) => Math.round(v * 100) / 100));
  const addX = (v: number) => xs.add(Math.round(v * 100) / 100);
  const addY = (v: number) => ys.add(Math.round(v * 100) / 100);
  if (edges.left) addX(box.x);
  if (edges.right) addX(box.x + box.w);
  if (edges.centerX) addX(box.x + box.w / 2);
  if (edges.top) addY(box.y);
  if (edges.bottom) addY(box.y + box.h);
  if (edges.centerY) addY(box.y + box.h / 2);
  return touch({
    ...doc,
    guides: {
      x: [...xs].sort((a, b) => a - b),
      y: [...ys].sort((a, b) => a - b),
      ...(cur.color ? { color: cur.color } : {}),
    },
  });
}

/* Store-connected single-undo actions */
export function addLayoutGridAction(sessionId: string, docId: string, spec: Omit<LayoutGrid, 'id'>): LayoutGrid | null {
  let created: LayoutGrid | null = null;
  mutateDoc(sessionId, docId, (doc) => { const r = addLayoutGrid(doc, spec); created = r.grid; return r.doc; });
  return created;
}

export function setDocGridAction(sessionId: string, docId: string, patch: Partial<DocGrid>): void {
  mutateDoc(sessionId, docId, (doc) => setDocGrid(doc, patch));
}

export function setGuideColorAction(sessionId: string, docId: string, color: string | undefined): void {
  mutateDoc(sessionId, docId, (doc) => setGuideColor(doc, color));
}

export function guidesFromBoxAction(sessionId: string, docId: string, box: Box, edges?: GuideEdges): void {
  mutateDoc(sessionId, docId, (doc) => guidesFromBox(doc, box, edges));
}
