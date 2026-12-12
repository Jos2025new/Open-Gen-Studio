import type { DesignDoc, VectorLayer, VectorShape } from '../types';
import { uid } from '../../lib/id';
import { getDoc, mutateDoc } from './docActions';
import { newVectorLayer, shapeBox, unionBox, type Box } from './doc';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { commitLayers } from './objectOps';
import { shapeSvg, n } from './export';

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
export function shapesToSvg(shapes: readonly VectorShape[]): string | null {
  const box = picksBox(shapes);
  if (!box) return null;
  const moved = shapes.map((s) => ({ ...s, x: s.x - box.x, y: s.y - box.y }) as VectorShape);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(box.w)}" height="${n(box.h)}" viewBox="0 0 ${n(box.w)} ${n(box.h)}">${moved.map((s) => shapeSvg(s)).join('')}</svg>`;
}

// ------------------------------------------------------------------ objects

let held: { shapes: VectorShape[]; at: number; pastes: number; svg: string | null } | null = null;

/** When the object clipboard was last filled (0 = never); the image clipboard wins when it is newer. */
export const objectClipboardTime = (): number => held?.at ?? 0;
export const hasObjectClipboard = (): boolean => Boolean(held);
/** True when this system-clipboard text is what the last object copy wrote (so a Ctrl+V of other text is left alone). */
export const isHeldSvg = (text: string): boolean => Boolean(held && (!text || text === held.svg));
export function clearObjectClipboard(): void { held = null; }

/** Copy the picked shapes into the internal object clipboard. Returns the SVG text for the system clipboard, null when nothing was copied. */
export function copyObjects(sessionId: string, docId: string): string | null {
  const doc = getDoc(sessionId, docId);
  const shapes = doc ? pickedVectorShapes(doc, objectPicks(docId)).map((x) => structuredClone(x.shape)) : [];
  if (!shapes.length) return null;
  const svg = shapesToSvg(shapes);
  held = { shapes, at: Date.now(), pastes: 0, svg };
  return svg;
}

/** The held shapes with fresh ids, offset, keeping clip links among themselves; groups are not kept (each paste starts loose). */
export function freshCopies(shapes: readonly VectorShape[], dx: number, dy: number): VectorShape[] {
  const ids = new Map(shapes.map((s) => [s.id, uid('shp')]));
  return shapes.map((s) => {
    const { groupId: _g, clipBy, ...rest } = structuredClone(s) as VectorShape;
    return { ...rest, id: ids.get(s.id)!, x: s.x + dx, y: s.y + dy, ...(clipBy && ids.has(clipBy) ? { clipBy: ids.get(clipBy) } : {}) } as VectorShape;
  });
}

/** Paste the held shapes on top of the active vector layer (a new layer when the active one is not an unlocked vector layer). One undo step; the copies end up picked. */
export function pasteObjects(sessionId: string, docId: string): string[] | null {
  const doc = getDoc(sessionId, docId);
  if (!doc || !held) return null;
  held.pastes += 1;
  const off = 12 * held.pastes;
  const copies = freshCopies(held.shapes, off, off);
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
export const STYLE_KEYS = [
  'fill', 'fillColor', 'fillToken', 'fillGradient', 'fillOpacity', 'fillRule',
  'stroke', 'strokeColor', 'strokeToken', 'strokeGradient', 'strokeWidth', 'widthToken', 'strokeOpacity', 'strokeAlign',
  'join', 'cap', 'miter', 'dash', 'dashOffset', 'paintOrder', 'blur', 'markerStart', 'markerEnd', 'scaleStroke',
] as const;
export type ShapeStyle = Partial<Pick<VectorShape, (typeof STYLE_KEYS)[number]>>;

let style: ShapeStyle | null = null;
export const hasCopiedStyle = (): boolean => Boolean(style);
export function clearCopiedStyle(): void { style = null; }

/** The look of a shape: only the fields it has set. */
export function styleOf(s: VectorShape): ShapeStyle {
  const out: Record<string, unknown> = {};
  for (const k of STYLE_KEYS) if (s[k] !== undefined) out[k] = structuredClone(s[k]);
  return out as ShapeStyle;
}

/** Give a shape a look: fields the look lacks are cleared (so the target does not keep an older gradient or dash). */
export function withStyle(s: VectorShape, look: ShapeStyle): VectorShape {
  const next = { ...s } as Record<string, unknown>;
  for (const k of STYLE_KEYS) delete next[k];
  for (const [k, v] of Object.entries(look)) next[k] = structuredClone(v);
  // Lines and open paths have no fill to take or give: keep their own when the look is a fill-less one.
  return next as unknown as VectorShape;
}

/** Remember the look of the first picked shape. False when nothing is picked. */
export function copyStyle(sessionId: string, docId: string): boolean {
  const doc = getDoc(sessionId, docId);
  const first = doc && pickedVectorShapes(doc, objectPicks(docId))[0];
  if (!first) return false;
  style = styleOf(first.shape);
  return true;
}

/** Apply the remembered look to every picked shape (every layer), one undo step. Returns how many changed. */
export function pasteStyle(sessionId: string, docId: string): number {
  const doc = getDoc(sessionId, docId);
  if (!doc || !style) return 0;
  const hit = pickedVectorShapes(doc, objectPicks(docId)).filter((x) => !x.layer.locked);
  if (!hit.length) return 0;
  const look = style, ids = new Set(hit.map((x) => x.shape.id));
  const layers = [...new Set(hit.map((x) => x.layer.id))].map((id) => {
    const l = doc.layers.find((q) => q.id === id) as VectorLayer;
    return { ...l, shapes: l.shapes.map((s) => (ids.has(s.id) ? withStyle(s, look) : s)) };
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
