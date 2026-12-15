import type { DesignDoc, Layer } from '../types';
import { hasCameraTransform, screenToDocument, type View } from './viewCoordinates';
import { equalSpacing, snapBox, snapNow, snapTolerance, MIN_GRID_PX, type Measure, type SnapOptions } from './snap';
import { layerBox } from './render';
import { pagesBounds, pagesOf } from './pages';
import { layoutGridBands } from './layoutGrid';

/*
 * One snapping session per drag (Inkscape's SnapManager::setup and its candidate search, snap.cpp:696-992): the lines
 * to stick to are collected once, when the drag starts, and only for what is on screen (capped at MAX_LINES; the grid
 * is not listed: its nearest line to each edge is `round(v / g) * g`, found on each move, so the whole visible edge snaps). Each
 * move scores their alignment coordinates; bounded visible candidates avoid rebuilding geometry on every drag move.
 */

export const MAX_LINES = 200;
type Line = { v: number; lo: number; hi: number; source: 'page' | 'guide' | 'grid' | 'layer'; box?: Box };
type Box = { x: number; y: number; w: number; h: number };
type ActiveSnap = { kind: 'line'; line: Line } | { kind: 'spacing'; measures: Measure[] };
export interface AlignmentGuide { a: [number, number]; b: [number, number] }
export interface SessionStep { dx: number; dy: number; gx?: number; gy?: number; measures?: Measure[]; alignments?: AlignmentGuide[]; viewGuides?: { x?: number; y?: number }; /** The axes whose view guide is a grid line (drawn apart from guides and page edges). */ grid?: { x?: true; y?: true } }

export class SnapSession {
  private xs: Line[] = [];
  private ys: Line[] = [];
  private last: { x: number; y: number; t: number } | null = null;
  private lastMove = 0;
  private boxes: Box[] = [];
  private grid: { g: number; x0: number; x1: number; y0: number; y1: number } | null = null;
  private activeX: ActiveSnap | null = null;
  private activeY: ActiveSnap | null = null;

  constructor(doc: Pick<DesignDoc, 'width' | 'height' | 'layers' | 'guides'> & Partial<Pick<DesignDoc, 'background' | 'page1' | 'pages' | 'grid' | 'layoutGrids'>>, movingId: string, private opts: SnapOptions, private zoom: number, view: { x0: number; y0: number; x1: number; y1: number }) {
    const always = { lo: -Infinity, hi: Infinity };
    const pages = pagesOf({ background: null, ...doc });
    if (opts.page) {
      for (const pg of pages) {
        for (const v of [pg.x, pg.x + pg.width / 2, pg.x + pg.width]) this.xs.push({ v, ...always, source: 'page' });
        for (const v of [pg.y, pg.y + pg.height / 2, pg.y + pg.height]) this.ys.push({ v, ...always, source: 'page' });
      }
    }
    if (opts.guides !== false) {
      for (const v of doc.guides?.x ?? []) this.xs.push({ v, ...always, source: 'guide' });
      for (const v of doc.guides?.y ?? []) this.ys.push({ v, ...always, source: 'guide' });
      for (const lg of (doc.layoutGrids ?? []).filter((g) => g.visible !== false)) {
        for (const pg of pages) {
          if (pg.x + pg.width < view.x0 || pg.x > view.x1 || pg.y + pg.height < view.y0 || pg.y > view.y1) continue;
          for (const band of layoutGridBands(lg, pg)) {
            if (lg.kind === 'columns') { this.xs.push({ v: band.x, ...always, source: 'guide' }, { v: band.x + band.w, ...always, source: 'guide' }); }
            else { this.ys.push({ v: band.y, ...always, source: 'guide' }, { v: band.y + band.h, ...always, source: 'guide' }); }
          }
        }
      }
    }
    // Only when the lines are far enough apart on screen to aim at (the same 4 px floor as the drawn grid).
    // The user's snap-to-grid toggle (opts.grid > 0) decides; doc.grid only supplies the size. Its `visible: false`
    // hides the drawn grid, not the snap the user turned on.
    const gridStep = opts.grid ? (doc.grid?.size && doc.grid.size > 0 ? doc.grid.size : opts.grid) : 0;
    if (gridStep > 0 && gridStep * zoom >= MIN_GRID_PX) {
      const b = pagesBounds({ background: null, ...doc });
      this.grid = { g: gridStep, x0: Math.max(b.x, view.x0), x1: Math.min(b.x + b.w, view.x1), y0: Math.max(b.y, view.y0), y1: Math.min(b.y + b.h, view.y1) };
    }
    if (opts.layers) {
      const seen: Array<{ b: Box; d: number }> = [];
      const cx = (view.x0 + view.x1) / 2, cy = (view.y0 + view.y1) / 2;
      for (const l of doc.layers as Layer[]) {
        if (l.id === movingId || !l.visible) continue;
        const b = layerBox(l);
        if (!b) continue;
        // On screen only, with a margin of one view: a layer far off the view cannot be aimed at anyway.
        if (b.x + b.w < view.x0 || b.x > view.x1 || b.y + b.h < view.y0 || b.y > view.y1) continue;
        seen.push({ b, d: Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy) });
      }
      // Nearest to the view centre first; layer lines have their own cap so multi-page layoutGrids never starve layer snapping.
      seen.sort((a, c) => a.d - c.d);
      let layerLines = 0;
      for (const { b } of seen) {
        if (layerLines + 6 > 2 * MAX_LINES) break; // a layer adds six lines
        layerLines += 6;
        this.boxes.push(b);
        for (const v of [b.x, b.x + b.w / 2, b.x + b.w]) this.xs.push({ v, lo: b.y, hi: b.y + b.h, source: 'layer', box: b });
        for (const v of [b.y, b.y + b.h / 2, b.y + b.h]) this.ys.push({ v, lo: b.x, hi: b.x + b.w, source: 'layer', box: b });
      }
    }
  }

  /** The grid line nearest to each of `vs` on an axis, when it falls on the visible part of the page (no list, no cap). */
  private gridLines(axis: 'x' | 'y', vs: number[]): Line[] {
    const gr = this.grid;
    if (!gr) return [];
    const lo = axis === 'x' ? gr.x0 : gr.y0, hi = axis === 'x' ? gr.x1 : gr.y1, out: Line[] = [];
    for (const v of vs) {
      const at = Math.round(v / gr.g) * gr.g;
      if (at >= lo && at <= hi && !out.some((l) => l.v === at)) out.push({ v: at, lo: -Infinity, hi: Infinity, source: 'grid' });
    }
    return out;
  }

  /** Every line of the session, without bands (for handles that snap a single coordinate); with `near`, the grid line nearest to that point too. */
  targets(near?: { x: number; y: number }): { xs: number[]; ys: number[] } {
    return { xs: [...this.xs.map((l) => l.v), ...this.gridLines('x', near ? [near.x] : []).map((l) => l.v)], ys: [...this.ys.map((l) => l.v), ...this.gridLines('y', near ? [near.y] : []).map((l) => l.v)] };
  }

  /**
   * One move: the box at `box`, the pointer at page point `p` and screen point `screen` at time `t` (ms). Returns no
   * new snap while the pointer is fast; an acquired relation stays active while it remains within tolerance.
   */
  step(box: Box, p: { x: number; y: number }, screen: { x: number; y: number }, t: number): SessionStep {
    let speed = 0;
    if (this.last) {
      const dist = Math.hypot(screen.x - this.last.x, screen.y - this.last.y);
      speed = dist / Math.max(1, t - this.last.t);
      if (dist > 0) this.lastMove = t;
    } else this.lastMove = t;
    this.last = { x: screen.x, y: screen.y, t };
    const ready = snapNow(speed, t - this.lastMove);
    const tol = snapTolerance(this.zoom);
    const r: SessionStep = { dx: 0, dy: 0 };
    let xLines: Line[] = [], yLines: Line[] = [];
    let nextX: ActiveSnap | null = null, nextY: ActiveSnap | null = null;
    let spacingX: Measure[] | null = null, spacingY: Measure[] | null = null;
    const sameMeasures = (a: Measure[], b: Measure[]) => a.length === b.length && a.every((m, i) => {
      const n = b[i];
      return Math.abs(m.label - n.label) < 1e-6 && Math.abs(m.a[0] - n.a[0]) < 1e-6 && Math.abs(m.a[1] - n.a[1]) < 1e-6 && Math.abs(m.b[0] - n.b[0]) < 1e-6 && Math.abs(m.b[1] - n.b[1]) < 1e-6;
    });
    const runAxis = (axis: 'x' | 'y', lines: Line[]) => snapBox(box, axis === 'x' ? { xs: lines.map((l) => l.v), ys: [] } : { xs: [], ys: lines.map((l) => l.v) }, tol, p);
    for (const axis of ['x', 'y'] as const) {
      const active = axis === 'x' ? this.activeX : this.activeY;
      const allLines = axis === 'x' ? this.xs : this.ys;
      const applyLine = (lines: Line[]) => {
        const candidate = runAxis(axis, lines);
        const at = axis === 'x' ? candidate.gx : candidate.gy;
        if (at == null) return false;
        if (axis === 'x') { r.dx = candidate.dx; r.gx = at; xLines = lines; }
        else { r.dy = candidate.dy; r.gy = at; yLines = lines; }
        const line = lines.find((l) => l.v === at && l.source === 'layer') ?? lines.find((l) => l.v === at);
        if (line) { if (axis === 'x') nextX = { kind: 'line', line }; else nextY = { kind: 'line', line }; }
        return true;
      };
      if (active?.kind === 'line' && applyLine([active.line])) continue;
      if (active?.kind === 'spacing') {
        const sp = this.opts.equalSpacing !== false ? equalSpacing(box, this.boxes, tol, axis) : null;
        if (sp && sameMeasures(sp.measures, active.measures)) {
          if (axis === 'x') { r.dx = sp.d; spacingX = sp.measures; nextX = { kind: 'spacing', measures: sp.measures }; }
          else { r.dy = sp.d; spacingY = sp.measures; nextY = { kind: 'spacing', measures: sp.measures }; }
          continue;
        }
      }
      if (!ready) continue;
      const anchors = axis === 'x' ? [box.x, box.x + box.w / 2, box.x + box.w] : [box.y, box.y + box.h / 2, box.y + box.h];
      if (applyLine(this.grid ? [...allLines, ...this.gridLines(axis, anchors)] : allLines)) continue;
      const sp = this.opts.equalSpacing !== false ? equalSpacing(box, this.boxes, tol, axis) : null;
      if (sp) {
        if (axis === 'x') { r.dx = sp.d; spacingX = sp.measures; nextX = { kind: 'spacing', measures: sp.measures }; }
        else { r.dy = sp.d; spacingY = sp.measures; nextY = { kind: 'spacing', measures: sp.measures }; }
      }
    }
    this.activeX = nextX;
    this.activeY = nextY;
    const layerWinner = (lines: Line[], at: number) => lines.find((l) => l.v === at && l.source === 'layer' && l.box);
    const makeGuide = (axis: 'x' | 'y', at: number, target: Line): AlignmentGuide | null => {
      const sourceBox = { ...box, x: box.x + r.dx, y: box.y + r.dy };
      const targetBox = target.box!;
      const own = axis === 'x'
        ? [sourceBox.x, sourceBox.x + sourceBox.w / 2, sourceBox.x + sourceBox.w]
        : [sourceBox.y, sourceBox.y + sourceBox.h / 2, sourceBox.y + sourceBox.h];
      const other = axis === 'x'
        ? [targetBox.x, targetBox.x + targetBox.w / 2, targetBox.x + targetBox.w]
        : [targetBox.y, targetBox.y + targetBox.h / 2, targetBox.y + targetBox.h];
      const onGuide = (v: number) => Math.abs(v - at) < 1e-6;
      const ownIndex = own.findIndex(onGuide), otherIndex = other.findIndex(onGuide);
      if (ownIndex < 0 || otherIndex < 0) return null;
      const sourceCross = axis === 'x'
        ? [sourceBox.y, sourceBox.y + sourceBox.h / 2, sourceBox.y + sourceBox.h]
        : [sourceBox.x, sourceBox.x + sourceBox.w / 2, sourceBox.x + sourceBox.w];
      const targetCross = axis === 'x'
        ? [targetBox.y, targetBox.y + targetBox.h / 2, targetBox.y + targetBox.h]
        : [targetBox.x, targetBox.x + targetBox.w / 2, targetBox.x + targetBox.w];
      // A center-to-center winner should use the centers as its endpoints; other matches keep the nearest real anchors.
      if (ownIndex === 1 && otherIndex === 1) {
        return axis === 'x'
          ? { a: [at, sourceCross[1]], b: [at, targetCross[1]] }
          : { a: [sourceCross[1], at], b: [targetCross[1], at] };
      }
      let best: AlignmentGuide | null = null, distance = Infinity;
      for (const a of sourceCross) for (const b of targetCross) {
        const d = Math.abs(a - b);
        if (d > 0 && d < distance) {
          distance = d;
          best = axis === 'x' ? { a: [at, a], b: [at, b] } : { a: [a, at], b: [b, at] };
        }
      }
      return best;
    };
    const alignments: AlignmentGuide[] = [];
    const viewGuides: { x?: number; y?: number } = {};
    if (r.gx != null) {
      const target = layerWinner(xLines, r.gx);
      const guide = target && makeGuide('x', r.gx, target);
      if (target) { if (guide) alignments.push(guide); }
      else { viewGuides.x = r.gx; if (xLines.find((l) => l.v === r.gx)?.source === 'grid') (r.grid ??= {}).x = true; }
    }
    if (r.gy != null) {
      const target = layerWinner(yLines, r.gy);
      const guide = target && makeGuide('y', r.gy, target);
      if (target) { if (guide) alignments.push(guide); }
      else { viewGuides.y = r.gy; if (yLines.find((l) => l.v === r.gy)?.source === 'grid') (r.grid ??= {}).y = true; }
    }
    if (alignments.length) r.alignments = alignments;
    if (viewGuides.x != null || viewGuides.y != null) r.viewGuides = viewGuides;
    // Equal spacing applies on an axis where no line snapped the box (a line snap keeps its edge on the line).
    const measures = [...(spacingX ?? []), ...(spacingY ?? [])];
    if (measures.length) r.measures = measures;
    return r;
  }

  /** Alt/free movement drops held candidates; the next snap must satisfy the normal speed/idle gate. */
  clear(): void { this.activeX = null; this.activeY = null; }
}

const sessions = new WeakMap<object, SnapSession>();

/** The session of one drag, created on its first use; the key is the drag object (it lives for the whole gesture). */
export function snapSessionFor(key: object, make: () => SnapSession): SnapSession {
  let s = sessions.get(key);
  if (!s) { s = make(); sessions.set(key, s); }
  return s;
}

/** The session of drag `key`: every layer but `ids` is a candidate; `movingId` is the layer whose box moves ('' for a handle). */
export function snapSessionOf(key: object, doc: DesignDoc, ids: Set<string>, movingId: string, opts: SnapOptions, view: View, size: { w: number; h: number }): SnapSession {
  return snapSessionFor(key, () => new SnapSession({ ...doc, layers: doc.layers.filter((l) => !ids.has(l.id)) }, movingId, opts, view.zoom, visibleDocRect(view, size)));
}

/** The part of the page on screen, in document units, for a view and a screen size (origin at the top-left). */
export function visibleDocRect(view: View, size: { w: number; h: number }): { x0: number; y0: number; x1: number; y1: number } {
  if (!hasCameraTransform(view)) {
    return { x0: -view.x / view.zoom, y0: -view.y / view.zoom, x1: (size.w - view.x) / view.zoom, y1: (size.h - view.y) / view.zoom };
  }
  const origin = { left: 0, top: 0, width: size.w, height: size.h };
  const corners = [
    screenToDocument({ x: 0, y: 0 }, view, origin),
    screenToDocument({ x: size.w, y: 0 }, view, origin),
    screenToDocument({ x: size.w, y: size.h }, view, origin),
    screenToDocument({ x: 0, y: size.h }, view, origin),
  ];
  return {
    x0: Math.min(corners[0].x, corners[1].x, corners[2].x, corners[3].x),
    y0: Math.min(corners[0].y, corners[1].y, corners[2].y, corners[3].y),
    x1: Math.max(corners[0].x, corners[1].x, corners[2].x, corners[3].x),
    y1: Math.max(corners[0].y, corners[1].y, corners[2].y, corners[3].y),
  };
}

/**
 * The watchdog of the delayed snap (Inkscape's snap timer, tool-base.cpp): while the pointer is fast a snap is
 * postponed, and this timer fires once SNAP_IDLE_MS have passed, so the snap happens even if no slower motion event
 * follows. The clock is injected, so the timing is tested with a simulated one.
 */
export class SnapWatchdog {
  private timer: unknown = null;
  constructor(private schedule: (fn: () => void, ms: number) => unknown, private cancelTimer: (h: unknown) => void) {}
  /** Arm (or re-arm) the timer: `fn` runs after `ms`, unless `arm` is called again or `cancel` first. */
  arm(ms: number, fn: () => void): void {
    this.cancel();
    this.timer = this.schedule(() => { this.timer = null; fn(); }, ms);
  }
  cancel(): void {
    if (this.timer != null) this.cancelTimer(this.timer);
    this.timer = null;
  }
  get armed(): boolean { return this.timer != null; }
}
