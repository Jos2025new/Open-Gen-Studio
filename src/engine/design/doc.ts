import { multiply, scaleAbout, translation } from './matrix';
import { uid } from '../../lib/id';
import { scaleStroke, translateStroke } from './strokes';
import { scaleLook } from './shapeLook';
import { composeShape, pageBox } from './shapeTransform';
import type { DesignDoc, Layer, Subject, RasterLayer, TextLayer, TextStyle, VectorLayer, VectorShape, ShapeSpec } from '../types';
import { DEFAULT_TEXT_STYLE } from '../storeBindings';
export { DEFAULT_TEXT_STYLE } from '../storeBindings';

/* Pure document/layer operations for the Designer. Layers are ordered bottom → top. */

/** True when a document belongs to the Designer workspace (excludes Studio internal docs). */
export const isDesignDoc = (doc: Pick<DesignDoc, 'view' | 'library'>): boolean =>
  doc.view !== 'studio' && doc.library?.view !== 'studio';

export const FONT_STACKS: Record<string, string> = {
  Inter: "'Inter Variable', Inter, system-ui, sans-serif",
  Grotesk: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  Serif: "Georgia, 'Times New Roman', serif",
  Display: "Impact, 'Arial Black', 'Helvetica Neue', sans-serif",
  Condensed: "'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', sans-serif",
  Mono: "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
};

export const FONT_NAMES = Object.keys(FONT_STACKS);

/** The fonts the entries of the Library name in their tokens or bring as files. */
export const fontNames = (library: readonly Subject[]): string[] => [...new Set(library.flatMap((s) => [...(s.fonts ?? []).map((f) => f.family), ...Object.values(s.tokens ?? {}).flatMap((t) => (t.type === 'fontFamily' && !String(t.value).includes('{') ? [String(t.value).split(',')[0].trim().replace(/^(['"])(.*)\1$/, '$2')] : []))]))].filter((f) => f && !FONT_STACKS[f]);

/** A font the app does not bring is asked for by its name, and Inter shows while it is missing. */
export function fontStack(name: string): string {
  return FONT_STACKS[name] ?? (name ? `'${name.replace(/['"\\<>;{}]/g, '')}', ${FONT_STACKS.Inter}` : FONT_STACKS.Inter);
}

/** `dpi` marks a paper size: its pixels are for that resolution, and a new document keeps it so it prints at real size. */
export interface DocPreset { id: string; label: string; width: number; height: number; dpi?: number }
export const DOC_PRESETS: DocPreset[] = [
  { id: 'square', label: 'Square 1:1', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Portrait 4:5', width: 1080, height: 1350 },
  { id: 'story', label: 'Story 9:16', width: 1080, height: 1920 },
  { id: 'landscape', label: 'Landscape 16:9', width: 1920, height: 1080 },
  { id: 'poster', label: 'Poster 2:3', width: 1200, height: 1800 },
  { id: 'a4', label: 'A4 portrait', width: 2480, height: 3508, dpi: 300 },
];

const MAX_PRESET_SIDE = 8192;

/** A preset's size inside an existing document: paper follows that document's own resolution (150 dpi when it has none). */
export function presetSizeIn(doc: { dpi?: number }, p: DocPreset): { width: number; height: number } {
  const docDpi = typeof doc.dpi === 'number' && Number.isFinite(doc.dpi) && doc.dpi > 0 ? doc.dpi : 150;
  const k = p.dpi ? docDpi / p.dpi : 1;
  const rawW = p.width * k;
  const rawH = p.height * k;
  const peak = Math.max(rawW, rawH);
  const fit = peak > MAX_PRESET_SIDE ? MAX_PRESET_SIDE / peak : 1;
  return {
    width: Math.max(1, Math.round(rawW * fit)),
    height: Math.max(1, Math.round(rawH * fit)),
  };
}

/** The background new documents take, chosen where they are created; none (transparent) until then. */
export const NEW_DOC_BACKGROUND_PREF = 'ogs:new-doc-background';
export function newDocBackground(): string | null {
  try { const raw = localStorage.getItem(NEW_DOC_BACKGROUND_PREF); return raw == null ? null : (JSON.parse(raw) as string | null); } catch { return null; }
}

export function createDoc(name: string, width: number, height: number, background: string | null = null): DesignDoc {
  const now = Date.now();
  // New documents paint in Drawing (ADR 0016); older ones have no saved choice and open by what they contain.
  return { id: uid('doc'), name, width, height, background, layers: [], activeLayerId: null, createdAt: now, updatedAt: now, paintMode: 'drawing' };
}

const base = (name: string) => ({ id: uid('lyr'), name, visible: true, locked: false, opacity: 1, blend: 'normal' as const });

export function newRasterLayer(name: string, rect: { x: number; y: number; width: number; height: number }, px: { width: number; height: number }, sourceAssetId?: string): RasterLayer {
  return {
    ...base(name),
    type: 'raster',
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    pxWidth: Math.max(1, Math.round(px.width)),
    pxHeight: Math.max(1, Math.round(px.height)),
    rev: 0,
    sourceAssetId,
  };
}

export function newVectorLayer(name: string, shapes: ShapeSpec[] = []): VectorLayer {
  return { ...base(name), type: 'vector', shapes: shapes.map((s) => ({ ...s, id: uid('shp') })) };
}

export function newTextLayer(name: string, text: string, pos: { x: number; y: number; width: number }, style: Partial<TextStyle> = {}): TextLayer {
  return { ...base(name), type: 'text', ...DEFAULT_TEXT_STYLE, ...style, fontFamily: style.fontFamily || DEFAULT_TEXT_STYLE.fontFamily, text, x: pos.x, y: pos.y, width: pos.width };
}

export function touch(doc: DesignDoc): DesignDoc {
  return { ...doc, updatedAt: Date.now() };
}

export function activeLayer(doc: DesignDoc | null | undefined): Layer | null {
  if (!doc) return null;
  return doc.layers.find((l) => l.id === doc.activeLayerId) ?? null;
}

/** Insert a layer. 'base' = position 0 (layer 1), 'above' = right above the active layer, 'below' = right under it (last without one), 'top' = last. */
export function insertLayer(doc: DesignDoc, layer: Layer, where: 'base' | 'above' | 'below' | 'top' = 'above'): DesignDoc {
  const layers = [...doc.layers];
  let idx = layers.length;
  if (where === 'base') idx = 0;
  else if (where === 'above' || where === 'below') {
    const a = layers.findIndex((l) => l.id === doc.activeLayerId);
    idx = a >= 0 ? (where === 'above' ? a + 1 : a) : layers.length;
  }
  layers.splice(idx, 0, layer);
  return touch({ ...doc, layers, activeLayerId: layer.id });
}

export function updateLayer<T extends Layer>(doc: DesignDoc, id: string, patch: Partial<T>): DesignDoc {
  return touch({ ...doc, layers: doc.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) });
}

export function removeLayer(doc: DesignDoc, id: string): DesignDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx < 0) return doc;
  const layers = doc.layers.filter((l) => l.id !== id);
  const next = layers[Math.min(idx, layers.length - 1)] ?? null;
  return touch({ ...doc, layers, activeLayerId: doc.activeLayerId === id ? next?.id ?? null : doc.activeLayerId });
}

export function moveLayer(doc: DesignDoc, id: string, dir: 1 | -1): DesignDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  const to = idx + dir;
  if (idx < 0 || to < 0 || to >= doc.layers.length) return doc;
  const layers = [...doc.layers];
  [layers[idx], layers[to]] = [layers[to], layers[idx]];
  return touch({ ...doc, layers });
}

export function reorderLayer(doc: DesignDoc, id: string, toIndex: number): DesignDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx < 0) return doc;
  const layers = [...doc.layers];
  const [l] = layers.splice(idx, 1);
  layers.splice(Math.max(0, Math.min(layers.length, toIndex)), 0, l);
  return touch({ ...doc, layers });
}

/**
 * Drag in the layers list (shown top first): the layer at display row `from`, dropped at gap `slot` (0 = above the
 * top row, n = below the bottom one) → the index to give reorderLayer (layers are stored bottom first). Null = no move.
 */
export function dropIndex(n: number, from: number, slot: number): number | null {
  const to = slot > from ? slot - 1 : slot;
  return to === from ? null : n - 1 - to;
}

/** Copies of shapes with new ids; `clipBy` follows the new id of its clip shape (a clip outside the copy is dropped). */
export function freshShapeIds(shapes: readonly VectorShape[], extra?: (s: VectorShape) => Partial<VectorShape>): VectorShape[] {
  const ids = new Map(shapes.map((s) => [s.id, uid('shp')]));
  return shapes.map((s) => {
    const { clipBy, ...rest } = s;
    return { ...rest, ...(extra?.(s) ?? {}), id: ids.get(s.id)!, ...(clipBy && ids.has(clipBy) ? { clipBy: ids.get(clipBy) } : {}) } as VectorShape;
  });
}

export function cloneLayer(layer: Layer, opts?: { keepPixelIds?: boolean }): Layer {
  const id = uid('lyr');
  if (layer.type === 'vector') {
    // Object groups get new ids too, so a copy never shares <g id> with its source.
    const gids = new Map((layer.objectGroups ?? []).map((g) => [g.id, uid('og')]));
    if (gids.size) layer = { ...layer, objectGroups: layer.objectGroups!.map((g) => ({ ...g, id: gids.get(g.id)!, parentId: g.parentId && gids.get(g.parentId) })), shapes: layer.shapes.map((s) => (s.groupId ? { ...s, groupId: gids.get(s.groupId) } : s)) };
  }
  if (layer.type === 'vector') {
    const codeSpec = layer.codeSpec
      ? { kind: layer.codeSpec.kind, params: { ...(layer.codeSpec.params ?? {}) } }
      : undefined;
    return { ...layer, ...(codeSpec ? { codeSpec } : {}), id, name: `${layer.name} copy`, ...(layer.pixelMask ? { pixelMask: opts?.keepPixelIds ? { ...layer.pixelMask } : { ...layer.pixelMask, id: uid('mask') } } : {}), shapes: freshShapeIds(layer.shapes), ...(layer.strokes ? { strokes: layer.strokes.map((s) => ({ ...s, id: uid('stk') })) } : {}) };
  }
  return { ...layer, id, name: `${layer.name} copy` };
}

function shiftGrad<T extends { x1?: number; y1?: number; x2?: number; y2?: number } | undefined>(g: T, dx: number, dy: number): T {
  if (!g) return g;
  return {
    ...g,
    ...(g.x1 !== undefined ? { x1: g.x1 + dx } : {}),
    ...(g.y1 !== undefined ? { y1: g.y1 + dy } : {}),
    ...(g.x2 !== undefined ? { x2: g.x2 + dx } : {}),
    ...(g.y2 !== undefined ? { y2: g.y2 + dy } : {}),
  };
}

export function translateShape(s: VectorShape, dx: number, dy: number): VectorShape {
  return {
    ...s,
    x: s.x + dx,
    y: s.y + dy,
    ...(s.fillGradient ? { fillGradient: shiftGrad(s.fillGradient, dx, dy) } : {}),
    ...(s.strokeGradient ? { strokeGradient: shiftGrad(s.strokeGradient, dx, dy) } : {}),
    ...(s.liveBoolean
      ? {
          liveBoolean: {
            ...s.liveBoolean,
            sources: s.liveBoolean.sources.map((src) => ({
              ...src,
              x: src.x + dx,
              y: src.y + dy,
              ...(src.fillGradient ? { fillGradient: shiftGrad(src.fillGradient, dx, dy) } : {}),
              ...(src.strokeGradient ? { strokeGradient: shiftGrad(src.strokeGradient, dx, dy) } : {}),
            })),
          },
        }
      : {}),
  };
}

export function translateLayer(layer: Layer, dx: number, dy: number): Layer {
  if (layer.type === 'fx') return layer;
  // A rotated image or text moves its transform, so it moves on the page however it is turned.
  if (layer.transform && layer.type !== 'vector') return { ...layer, transform: multiply(translation(dx, dy), layer.transform) };
  if (layer.type === 'vector') {
    return {
      ...layer,
      ...(layer.pixelMask ? { pixelMask: translateLayer(layer.pixelMask, dx, dy) as RasterLayer } : {}),
      shapes: layer.shapes.map((s) => translateShape(s, dx, dy)),
      ...(layer.strokes ? { strokes: layer.strokes.map((s) => translateStroke(s, dx, dy)) } : {}),
    };
  }
  return { ...layer, x: layer.x + dx, y: layer.y + dy };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function shapeBox(s: ShapeSpec): Box {
  if (s.rot && s.type !== 'line') return pageBox(s);
  const x = Math.min(s.x, s.x + s.w);
  const y = Math.min(s.y, s.y + s.h);
  const pad = s.type === 'line' ? Math.max(4, s.strokeWidth / 2) : 0;
  return { x: x - pad, y: y - pad, w: Math.abs(s.w) + pad * 2, h: Math.abs(s.h) + pad * 2 };
}

/** The box of what a shape paints: its box plus the stroke that falls outside (half; all of it with Outside; × the miter limit with miter joins), the markers and the blur's reach (3σ). Export and «Copy as PNG» crop to it. */
export function paintBox(s: ShapeSpec): Box {
  const b = shapeBox(s);
  const stroked = s.type !== 'line' && (Boolean(s.stroke && s.stroke !== 'none') || Boolean(s.strokeGradient)) && s.strokeWidth > 0;
  // A miter join can reach miterLimit × half the width past a corner; a marker is three stroke widths long (markers.ts).
  const half = s.strokeAlign === 'outside' ? s.strokeWidth : s.strokeAlign === 'inside' ? 0 : s.strokeWidth / 2;
  const marked = (s.markerStart && s.markerStart !== 'none') || (s.markerEnd && s.markerEnd !== 'none');
  const pad = (stroked ? (s.join === 'miter' ? half * (s.miter ?? 4) : half) : 0) + (marked ? 3 * s.strokeWidth : 0) + 3 * Math.max(0, s.blur ?? 0);
  return pad ? { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 } : b;
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  // A loop, not Math.min(...list): spreading 150k+ boxes overflows the call stack.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Scale a layer about an anchor point (used by the transform handles). */
export function scaleLayer(layer: Layer, sx: number, sy: number, ax: number, ay: number): Layer {
  if (layer.type === 'fx') return layer;
  if (layer.transform && layer.type !== 'vector') return { ...layer, transform: multiply(scaleAbout(sx, sy, ax, ay), layer.transform) };
  const fx = (x: number) => ax + (x - ax) * sx;
  const fy = (y: number) => ay + (y - ay) * sy;
  if (layer.type === 'raster') {
    return { ...layer, x: fx(layer.x), y: fy(layer.y), width: Math.max(1, layer.width * sx), height: Math.max(1, layer.height * sy) };
  }
  if (layer.type === 'vector') {
    const k = Math.sqrt(Math.abs(sx * sy));
    return {
      ...layer,
      ...(layer.pixelMask ? { pixelMask: { ...layer.pixelMask, transform: multiply(scaleAbout(sx, sy, ax, ay), layer.pixelMask.transform ?? [1, 0, 0, 1, 0, 0]) } } : {}),
      shapes: layer.shapes.map(function scaled<T extends ShapeSpec>(s: T): T {
        const out = s.rot ? composeShape(s, scaleAbout(sx, sy, ax, ay)) : { ...s, x: fx(s.x), y: fy(s.y), w: s.w * sx, h: s.h * sy, strokeWidth: s.strokeWidth * k, ...scaleLook(s, sx, sy) };
        // Live boolean sources scale with their outline, so Release keeps the current geometry.
        return s.liveBoolean ? { ...out, liveBoolean: { ...s.liveBoolean, sources: s.liveBoolean.sources.map(scaled) } } : out;
      }),
      ...(layer.strokes ? { strokes: layer.strokes.map((s) => scaleStroke(s, sx, sy, ax, ay)) } : {}),
    };
  }
  const k = Math.max(0.05, Math.sqrt(Math.abs(sx * sy)));
  // width 0 = auto width (the box follows the text).
  return { ...layer, x: fx(layer.x), y: fy(layer.y), width: layer.width > 0 ? Math.max(20, layer.width * sx) : 0, fontSize: Math.max(4, layer.fontSize * k) };
}

/** Approximate layer bounding box without canvas measurement or masks (shared by Designer read and component insert). */
export function approxLayerBox(l: Layer): Box | null {
  if (l.type === 'raster') return { x: l.x, y: l.y, w: l.width, h: l.height };
  if (l.type === 'text') return { x: l.x, y: l.y, w: l.width, h: Math.round(l.fontSize * l.lineHeight) };
  if (l.type === 'vector') return unionBox(l.shapes.map(shapeBox));
  return null;
}

/** Fit an image of w×h into the doc: 'cover' fills, 'contain' fits inside, both centered. */
export function fitRect(docW: number, docH: number, w: number, h: number, mode: 'cover' | 'contain'): { x: number; y: number; width: number; height: number } {
  const s = mode === 'cover' ? Math.max(docW / w, docH / h) : Math.min(docW / w, docH / h);
  const width = w * s;
  const height = h * s;
  return { x: (docW - width) / 2, y: (docH - height) / 2, width, height };
}
