import type { DesignDoc, Page, PageRole } from './docType';
import { unionBox, type Box } from './doc';
import { uid } from '../../lib/id';

export const PAGE_1_ID = 'page-1';
export const DEFAULT_PAGE_GAP = 20;

export const PAGE_ROLES: readonly PageRole[] = ['cover', 'toc', 'section', 'body', 'appendix', 'back-cover'] as const;
export const PAGE_ROLE_LABELS: Record<PageRole, string> = {
  cover: 'Cover',
  toc: 'Contents',
  section: 'Section',
  body: 'Body',
  appendix: 'Appendix',
  'back-cover': 'Back cover',
};

export function isPageRole(v: unknown): v is PageRole {
  return typeof v === 'string' && (PAGE_ROLES as readonly string[]).includes(v);
}

/** Logical page number (1-based) per page id, skipping pages marked `excludeFromNumbering`. */
export function pageNumbersOf(pages: readonly Page[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  let num = 0;
  for (const p of pages) {
    if (p.excludeFromNumbering) out.set(p.id, null);
    else out.set(p.id, ++num);
  }
  return out;
}

/** All pages in a document. Page 1 is always derived from top-level width/height/background (+ optional page1 meta). */
export function pagesOf(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>): Page[] {
  const first: Page = {
    id: PAGE_1_ID,
    name: doc.page1?.name || 'Page 1',
    x: doc.page1?.x ?? 0,
    y: doc.page1?.y ?? 0,
    width: doc.width,
    height: doc.height,
    background: doc.background,
    ...(doc.page1?.role ? { role: doc.page1.role } : {}),
    ...(doc.page1?.excludeFromOutline ? { excludeFromOutline: true } : {}),
    ...(doc.page1?.excludeFromNumbering ? { excludeFromNumbering: true } : {}),
  };
  return doc.pages?.length ? [first, ...doc.pages] : [first];
}

export function findPage(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, pageId?: string | null): Page {
  const all = pagesOf(doc);
  return (pageId ? all.find((p) => p.id === pageId) : undefined) ?? all[0];
}

export function activePageOf(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages' | 'activePageId'>): Page {
  return findPage(doc, doc.activePageId);
}

export function pageBox(page: Pick<Page, 'x' | 'y' | 'width' | 'height'>): Box {
  return { x: page.x, y: page.y, w: page.width, h: page.height };
}

export function pagesBounds(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>): Box {
  return unionBox(pagesOf(doc).map(pageBox)) ?? { x: 0, y: 0, w: doc.width, h: doc.height };
}

export function hasMultiplePages(doc: Pick<DesignDoc, 'pages'>): boolean {
  return Boolean(doc.pages && doc.pages.length > 0);
}

/** Whether `inner` lies completely inside `outer` (with a small floating-point tolerance). */
export function boxInsideBox(inner: Box, outer: Box, eps = 0.5): boolean {
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.w <= outer.x + outer.w + eps &&
    inner.y + inner.h <= outer.y + outer.h + eps
  );
}

/** Intersection area between two boxes (0 if disjoint). */
function boxOverlapArea(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) : 0;
}

/** Page containing a world point, or null if off every page. */
export function pageAtPoint(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, x: number, y: number): Page | null {
  for (const p of pagesOf(doc)) {
    if (x >= p.x && x <= p.x + p.width && y >= p.y && y <= p.y + p.height) return p;
  }
  return null;
}

/** Best page for a world box: largest overlap area, falling back to the active page (or page 1). */
export function pageForBox(
  doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages' | 'activePageId'>,
  box: Box | null | undefined,
): Page {
  if (!box) return activePageOf(doc);
  let best: Page | null = null;
  let bestArea = 0;
  for (const p of pagesOf(doc)) {
    const area = boxOverlapArea(box, pageBox(p));
    if (area > bestArea) { bestArea = area; best = p; }
  }
  return best ?? activePageOf(doc);
}

/** Write a normalized list of >=1 pages back onto a DesignDoc (page 0 -> top-level fields, rest -> doc.pages). */
export function withPages(doc: DesignDoc, pages: Page[], activePageId?: string): DesignDoc {
  if (!pages.length) return doc;
  const [first, ...rest] = pages;
  const page1Meta =
    first.name !== 'Page 1' || first.x !== 0 || first.y !== 0 || first.role || first.excludeFromOutline || first.excludeFromNumbering
      ? {
          ...(first.name !== 'Page 1' ? { name: first.name } : {}),
          ...(first.x !== 0 ? { x: first.x } : {}),
          ...(first.y !== 0 ? { y: first.y } : {}),
          ...(first.role ? { role: first.role } : {}),
          ...(first.excludeFromOutline ? { excludeFromOutline: true } : {}),
          ...(first.excludeFromNumbering ? { excludeFromNumbering: true } : {}),
        }
      : undefined;
  const nextActive = activePageId ?? doc.activePageId;
  const validActive = nextActive && pages.some((p) => p.id === nextActive) ? nextActive : PAGE_1_ID;
  const out: DesignDoc = {
    ...doc,
    width: Math.max(1, Math.round(first.width)),
    height: Math.max(1, Math.round(first.height)),
    background: first.background,
    page1: page1Meta,
    pages: rest.length ? rest.map((p) => ({ ...p, width: Math.max(1, Math.round(p.width)), height: Math.max(1, Math.round(p.height)) })) : undefined,
    activePageId: validActive === PAGE_1_ID && !rest.length ? undefined : validActive,
    updatedAt: Date.now(),
  };
  return out;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const MAX_PAGE_PX = 1_000_000;
/**
 * A loaded document's pages made safe by REPAIR, never by dropping: a size outside 1..1e6 px (or not a number) is
 * clamped (page 1's size when unreadable), a NaN/infinite position goes right of the other pages, a duplicated or
 * missing id gets a new one, and an extra page with page 1's id becomes a normal page. Only empty entries (null, not
 * an object) go, as they hold nothing. A non-finite page 1 offset is dropped and an active page that no longer
 * exists falls back to page 1. `onRepaired(n)` hears how many pages were repaired. A document with nothing to fix
 * is returned as it is (same object); something that is not a document is returned untouched.
 */
export function sanitizePages<T extends DesignDoc>(doc: T, onRepaired?: (pages: number) => void): T {
  if (!doc || typeof doc !== 'object') return doc;
  const raw = Array.isArray(doc.pages) ? doc.pages : undefined;
  const seen = new Set<string>([PAGE_1_ID]);
  let repaired = 0;
  const size = (n: unknown, fallback: number) => Math.min(MAX_PAGE_PX, Math.max(1, finite(n) ? n : finite(fallback) ? fallback : 1));
  const width = size(doc.width, 1080), height = size(doc.height, 1080);
  const sizeBad = width !== doc.width || height !== doc.height;
  if (sizeBad) repaired++;
  const kept = (raw ?? []).filter((p): p is Page => !!p && typeof p === 'object');
  let right = Math.max(width, ...kept.map((p) => (finite(p.x) && finite(p.width) ? p.x + p.width : 0)));
  const pages = raw && kept.map((p) => {
    let q = p;
    const fix = (patch: Partial<Page>) => { q = { ...q, ...patch }; };
    if (typeof q.id !== 'string' || !q.id || seen.has(q.id)) fix({ id: uid('pg') });
    seen.add(q.id);
    const w = size(q.width, width), h = size(q.height, height);
    if (w !== q.width || h !== q.height) fix({ width: w, height: h });
    if (!finite(q.x) || !finite(q.y)) { fix({ x: right + 20, y: 0 }); right += 20 + w; }
    if (typeof q.name !== 'string') fix({ name: 'Page' });
    if (q.role !== undefined && !isPageRole(q.role)) { const { role: _r, ...rest } = q; q = rest; }
    if (q.excludeFromOutline !== undefined && q.excludeFromOutline !== true) { const { excludeFromOutline: _o, ...rest } = q; q = rest; }
    if (q.excludeFromNumbering !== undefined && q.excludeFromNumbering !== true) { const { excludeFromNumbering: _n, ...rest } = q; q = rest; }
    if (q !== p) repaired++;
    return q;
  });
  const p1 = doc.page1;
  const p1NeedsFix = Boolean(
    p1 && (
      (p1.x !== undefined && !finite(p1.x))
      || (p1.y !== undefined && !finite(p1.y))
      || (p1.role !== undefined && !isPageRole(p1.role))
      || (p1.excludeFromOutline !== undefined && p1.excludeFromOutline !== true)
      || (p1.excludeFromNumbering !== undefined && p1.excludeFromNumbering !== true)
    ),
  );
  const page1 = p1NeedsFix && p1
    ? {
        ...(typeof p1.name === 'string' ? { name: p1.name } : {}),
        ...(finite(p1.x) ? { x: p1.x } : {}),
        ...(finite(p1.y) ? { y: p1.y } : {}),
        ...(isPageRole(p1.role) ? { role: p1.role } : {}),
        ...(p1.excludeFromOutline === true ? { excludeFromOutline: true } : {}),
        ...(p1.excludeFromNumbering === true ? { excludeFromNumbering: true } : {}),
      }
    : p1;
  const pagesChanged = doc.pages !== undefined && (!raw || pages!.length !== raw.length || pages!.some((p, i) => p !== raw[i]));
  const ids = new Set([PAGE_1_ID, ...(pages ?? []).map((p) => p.id)]);
  const activeBad = doc.activePageId !== undefined && !ids.has(doc.activePageId);
  if (!sizeBad && !pagesChanged && page1 === p1 && !activeBad) return doc;
  if (repaired) onRepaired?.(repaired);
  return { ...doc, width, height, page1, pages: pages?.length ? pages : undefined, activePageId: activeBad ? undefined : doc.activePageId };
}

