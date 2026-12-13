import type { Seg } from './pathNodes';

export type Bounds = { left: number; top: number; right: number; bottom: number };

/** Box of every point (nodes and handles) of a path, in page coordinates. */
export function segsBounds(segs: Seg[]): Bounds {
  const b = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const g of segs) for (const p of g.p) { b.left = Math.min(b.left, p[0]); b.right = Math.max(b.right, p[0]); b.top = Math.min(b.top, p[1]); b.bottom = Math.max(b.bottom, p[1]); }
  return b;
}

/**
 * Inkscape/Figma convention: a click without drag on empty space (outside every edited path's box, `margin` page px
 * of slack) leaves node editing. Callers only ask for a click (a drag is a marquee and never exits). A click with Shift
 * or Ctrl/Cmd held never exits: those keys add to or toggle the node selection, so a slip must not drop the edit.
 */
export function clickExitsNodeEdit(point: { x: number; y: number }, boxes: Bounds[], margin = 0, mods?: { shift?: boolean; ctrl?: boolean }): boolean {
  if (mods?.shift || mods?.ctrl) return false;
  return !boxes.some((b) => point.x >= b.left - margin && point.x <= b.right + margin && point.y >= b.top - margin && point.y <= b.bottom + margin);
}
