import type { DesignDoc } from '../types';
import { getDoc, mutateDoc } from './actions';
import { activePageOf } from './pages';
import { useStore } from '../../store/store';

/* Ruler guides of a design: vertical lines (x) and horizontal lines (y) in page units, saved with the document. */

export type GuideAxis = 'x' | 'y';

export function guideCount(doc: Pick<DesignDoc, 'guides'> | null | undefined): number {
  return (doc?.guides?.x.length ?? 0) + (doc?.guides?.y.length ?? 0);
}

/** Add a guide, or move guide `index` to `at`. One undo step. */
export function placeGuide(sessionId: string, docId: string, axis: GuideAxis, at: number, index?: number): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  // Moving an existing guide is blocked while guides are locked (creating a new guide remains allowed, as in Illustrator/Inkscape).
  if (index != null && guidesLocked()) return;
  const g = doc.guides ?? { x: [], y: [] };
  const list = [...g[axis]];
  const v = Math.round(at * 10) / 10;
  if (index == null) list.push(v);
  else list[index] = v;
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), guides: { ...g, [axis]: list } }));
}

/** Lock guides (Guides & rulers): the one check every path that removes or replaces guides goes through (menus, cards, commands). */
export const GUIDES_LOCKED = 'Guides are locked';
export const guidesLocked = (): boolean => !!useStore.getState().ui.lockGuides;
/** For controls: the tip to show while guides are locked (they are disabled then), else undefined. */
export const useGuidesLockTip = (): string | undefined => useStore((st) => (st.ui.lockGuides ? GUIDES_LOCKED : undefined));

/** Remove one guide. Nothing happens while guides are locked. */
export function removeGuide(sessionId: string, docId: string, axis: GuideAxis, index: number): void {
  const doc = getDoc(sessionId, docId);
  const g = doc?.guides;
  if (!g || guidesLocked()) return;
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), guides: { ...g, [axis]: g[axis].filter((_, i) => i !== index) } }));
}

/** Remove every guide. Nothing happens while guides are locked. */
export function clearGuides(sessionId: string, docId: string): void {
  if (!getDoc(sessionId, docId)?.guides || guidesLocked()) return;
  // The guide colour is a document setting, not a guide: it stays.
  mutateDoc(sessionId, docId, (d) => ({ ...d, updatedAt: Date.now(), guides: d.guides?.color ? { x: [], y: [], color: d.guides.color } : undefined }));
}

/** Tick spacing in page units for a zoom: about every 50–100 screen px, on 1/2/5 × 10ⁿ steps. */
export function rulerStep(zoom: number): number {
  const target = 70 / zoom;
  const pow = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= target) ?? 10 * pow;
}

/** Four guides on the active page edges (left, right, top, bottom), skipping ones already there. One undo step. */
export function guidesAroundPage(sessionId: string, docId: string): void {
  const doc = getDoc(sessionId, docId);
  if (!doc) return;
  const g = doc.guides ?? { x: [], y: [] };
  const ap = activePageOf(doc);
  const add = (list: number[], vals: number[]) => [...list, ...vals.filter((v) => !list.includes(v))];
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    guides: { x: add(g.x, [ap.x, ap.x + ap.width]), y: add(g.y, [ap.y, ap.y + ap.height]), ...(g.color ? { color: g.color } : {}) },
  }));
}

/** The guide under a page point (within `px` screen pixels at `zoom`), vertical lines first; null when none. */
export function guideAt(guides: DesignDoc['guides'], p: { x: number; y: number }, zoom: number, px = 4): { axis: GuideAxis; index: number } | null {
  for (const axis of ['x', 'y'] as const) {
    const i = (guides?.[axis] ?? []).findIndex((at) => Math.abs((axis === 'x' ? p.x : p.y) - at) * zoom <= px);
    if (i >= 0) return { axis, index: i };
  }
  return null;
}
