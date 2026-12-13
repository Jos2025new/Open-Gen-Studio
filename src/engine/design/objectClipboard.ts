import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import { getDoc, mutateDoc } from './docActions';
import { freshShapeIds, newVectorLayer, shapeBox, unionBox, type Box } from './doc';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { commitLayers } from './objectOps';
import { shapeSvg, n } from './export';
import { allClosed, outlineOf } from './shapeBoolean';

/*
 * Copy, paste and "copy properties" of picked vector shapes, plus the pure geometry the object menu needs (fit a
 * replacement image into the box of the picked objects, the shapes of a pick). The internal clipboard lives in memory
 * only: copying never saves. Text for the system clipboard is SVG (shapeSvg, as export.ts writes it).
 */

/** The shapes of the picks, in layer order then stacking order; locked and non-vector layers are skipped. */
export function pickedVectorShapes(doc: DesignDoc, picks: readonly ObjectPick[]): Array<{ layer: VectorLayer; shape: VectorShape }> {
  const out: Array<{ layer: VectorLayer; shape: VectorShape }> = [];
  for (const layer of doc.layers) {
    const pick = picks.find((p) => p.layerId === layer.id);
    if (layer.type !== 'vector' || !pick) continue;
    for (const shape of layer.shapes) if (pick.ids.includes(shape.id)) out.push({ layer, shape });
  }
  return out;
}

/** Joint box of the picked shapes (null when none). */
export function picksBox(shapes: readonly VectorShape[]): Box | null {
  return unionBox(shapes.map(shapeBox));
}

/** SVG text for the system clipboard: the shapes at their page position, cropped to their joint box. */
function shapesToSvg(shapes: readonly VectorShape[]): string | null {
  const box = picksBox(shapes);
  if (!box) return null;
  const moved = shapes.map((s) => ({ ...s, x: s.x - box.x, y: s.y - box.y }) as VectorShape);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(box.w)}" height="${n(box.h)}" viewBox="0 0 ${n(box.w)} ${n(box.h)}">${moved.map((s) => shapeSvg(s)).join('')}</svg>`;
}

// ------------------------------------------------------------------ objects

let held: { shapes: VectorShape[]; pastes: number; svg: string | null } | null = null;


export const hasObjectClipboard = (): boolean => Boolean(held);
/** True when this system-clipboard text is what the last object copy wrote (so a Ctrl+V of other text is left alone). */
export const isHeldSvg = (text: string): boolean => Boolean(held && text === held.svg);
export function clearObjectClipboard(): void { held = null; }

/** Copy the picked shapes into the internal object clipboard. Returns the SVG text for the system clipboard, null when nothing was copied. */
export function copyObjects(sessionId: string, docId: string): string | null {
  const doc = getDoc(sessionId, docId);
  const shapes = doc ? pickedVectorShapes(doc, objectPicks(docId)).map((x) => structuredClone(x.shape)) : [];
  if (!shapes.length) return null;
  const svg = shapesToSvg(shapes);
  held = { shapes, pastes: 0, svg };
  return svg;
}

/** Paste the held shapes on top of the active vector layer (a new layer when the active one is not an unlocked vector layer). One undo step; the copies end up picked. */
export function pasteObjects(sessionId: string, docId: string): string[] | null {
  const doc = getDoc(sessionId, docId);
  if (!doc || !held) return null;
  held.pastes += 1;
  const off = 12 * held.pastes;
  const copies = freshShapeIds(held.shapes.map((x) => structuredClone(x)), (x) => ({ groupId: undefined, x: x.x + off, y: x.y + off })); // groups are not kept: each paste starts loose
  const active = doc.layers.find((l) => l.id === doc.activeLayerId);
  const into = active?.type === 'vector' && !active.locked && active.visible ? active.id : null;
  const layer = into ? null : newVectorLayer('Pasted shapes');
  const layerId = into ?? layer!.id;
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    layers: layer ? [...d.layers, { ...layer, shapes: copies }] : d.layers.map((l) => (l.id === into && l.type === 'vector' ? { ...l, shapes: [...l.shapes, ...copies] } : l)),
    activeLayerId: layerId,
  }));
  setObjectPicks(docId, [{ layerId, ids: copies.map((s) => s.id) }]);
  return copies.map((s) => s.id);
}

// ------------------------------------------------------------------ properties

/** The look fields «Paste properties» carries (SVG-ish: fills, stroke, opacity, blur, dash, caps). Geometry never moves. */
const STYLE_KEYS = [
  'fill', 'fillColor', 'fillToken', 'fillGradient', 'fillOpacity', 'fillRule',
  'stroke', 'strokeColor', 'strokeToken', 'strokeGradient', 'strokeWidth', 'widthToken', 'strokeOpacity', 'strokeAlign',
  'join', 'cap', 'miter', 'dash', 'dashOffset', 'paintOrder', 'blur', 'markerStart', 'markerEnd', 'scaleStroke',
] as const;
export type ShapeStyle = Partial<Pick<VectorShape, (typeof STYLE_KEYS)[number]>>;

let style: { look: ShapeStyle; givesFill: boolean } | null = null;
export const hasCopiedStyle = (): boolean => Boolean(style);
export function clearCopiedStyle(): void { style = null; }

/** The look of a shape: only the fields it has set. */
function styleOf(s: VectorShape): ShapeStyle {
  const out: Record<string, unknown> = {};
  for (const k of STYLE_KEYS) if (s[k] !== undefined) out[k] = structuredClone(s[k]);
  return out as ShapeStyle;
}

/** A line has no fill to take or give. */
const LINE_NO_FILL = new Set<string>(['fill', 'fillGradient', 'fillOpacity', 'fillRule', 'fillToken', 'fillColor']);
/** Has the shape a fill to give? Not a line, nor an open path without fill (its look says nothing about a fill). */
function givesFill(s: VectorShape): boolean {
  if (s.type === 'line') return false;
  if (s.type !== 'path' || s.fillGradient || (s.fill && s.fill !== 'none' && s.fill !== 'transparent')) return true;
  return allClosed(outlineOf(s));
}
const admits = (fill: boolean, k: string): boolean => fill || !LINE_NO_FILL.has(k);

/**
 * Give a shape a copied look: the fields the source can have are replaced (cleared when the look lacks them, so the target
 * does not keep an older gradient or dash); fill fields of a source with no fill to give (a line, an open path without fill)
 * stay as the target had them, and a line target takes no fill.
 */
function withStyle(s: VectorShape, look: ShapeStyle, sourceFill: boolean): VectorShape {
  const next = { ...s } as Record<string, unknown>;
  for (const k of STYLE_KEYS) {
    if (!admits(sourceFill, k) || !admits(s.type !== 'line', k)) continue;
    const v = (look as Record<string, unknown>)[k];
    if (v === undefined) delete next[k]; else next[k] = structuredClone(v);
  }
  return next as unknown as VectorShape;
}

/** Remember the look of the first picked shape. False when nothing is picked. */
export function copyStyle(sessionId: string, docId: string): boolean {
  const doc = getDoc(sessionId, docId);
  const first = doc && pickedVectorShapes(doc, objectPicks(docId))[0];
  if (!first) return false;
  style = { look: styleOf(first.shape), givesFill: givesFill(first.shape) };
  return true;
}

/** Apply the remembered look to every picked shape (every layer), one undo step. Returns how many changed. */
export function pasteStyle(sessionId: string, docId: string): number {
  const doc = getDoc(sessionId, docId);
  if (!doc || !style) return 0;
  const hit = pickedVectorShapes(doc, objectPicks(docId)).filter((x) => !x.layer.locked);
  if (!hit.length) return 0;
  const { look, givesFill: sourceFill } = style, ids = new Set(hit.map((x) => x.shape.id));
  const layers = [...new Set(hit.map((x) => x.layer.id))].map((id) => {
    const l = doc.layers.find((q) => q.id === id) as VectorLayer;
    return { ...l, shapes: l.shapes.map((s) => (ids.has(s.id) ? withStyle(s, look, sourceFill) : s)) };
  });
  commitLayers(sessionId, docId, layers);
  return hit.length;
}

// ------------------------------------------------------------------ replace

/** Where an image of `w`×`h` goes to fill `box` without distortion: centered, as large as fits (bounding-box fit). */
export function fitInBox(box: Box, w: number, h: number): { x: number; y: number; width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { x: box.x, y: box.y, width: box.w, height: box.h };
  const s = Math.min(box.w / w, box.h / h), width = w * s, height = h * s;
  return { x: box.x + (box.w - width) / 2, y: box.y + (box.h - height) / 2, width, height };
}
