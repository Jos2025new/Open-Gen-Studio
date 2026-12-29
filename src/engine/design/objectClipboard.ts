import type { DesignDoc, TextLayer, VectorLayer, VectorShape } from '../types';
import { getDoc, mutateDoc } from './docActions';
import { cloneLayer, freshShapeIds, newVectorLayer, shapeBox, translateLayer, translateShape, unionBox, type Box } from './doc';
import { objectPicks, setObjectPicks, type ObjectPick } from './objectSelection';
import { toast } from '../../store/store';
import { shapeSvg, n } from './export';
import { allClosed, outlineOf } from './shapeBoolean';
import { importSvg } from './svgImport';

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
  const moved = shapes.map((s) => translateShape(s, -box.x, -box.y));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(box.w)}" height="${n(box.h)}" viewBox="0 0 ${n(box.w)} ${n(box.h)}">${moved.map((s) => shapeSvg(s)).join('')}</svg>`;
}

// ------------------------------------------------------------------ objects

let held: { shapes: VectorShape[]; pastes: number; svg: string | null; pasteDoc: string | null } | null = null;

/** Where a paste goes: `inPlace` keeps the copied position (Ctrl+Shift+V); `view` is the part of the page on screen. */
export interface PasteAt { inPlace?: boolean; view?: Box | null }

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
  held = { shapes, pastes: 0, svg, pasteDoc: docId };
  return svg;
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const centerOn = (box: Box, view: Box): [number, number] => [view.x + view.w / 2 - (box.x + box.w / 2), view.y + view.h / 2 - (box.y + box.h / 2)];

/** Put copies of `shapes` (moved by dx, dy, fresh ids, loose) on top of the active vector layer, or of a new one when it is not an unlocked visible vector layer. One undo step; the copies end up picked. */
function insertShapes(sessionId: string, docId: string, shapes: readonly VectorShape[], dx: number, dy: number): string[] | null {
  const doc = getDoc(sessionId, docId);
  if (!doc || !shapes.length) return null;
  const copies = freshShapeIds(shapes.map((x) => translateShape(structuredClone(x), dx, dy)), () => ({ groupId: undefined })); // groups are not kept: each paste starts loose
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

/**
 * Paste the held shapes (Illustrator, Inkscape): in place with `inPlace`; else the next +12 px step while the original
 * box is on screen, or the centre of the view when it is not. The step count restarts on a new copy and in another document.
 */
export function pasteObjects(sessionId: string, docId: string, at: PasteAt = {}): string[] | null {
  if (!held || !getDoc(sessionId, docId)) return null;
  if (held.pasteDoc !== docId) { held.pasteDoc = docId; held.pastes = 0; }
  const box = picksBox(held.shapes);
  let dx = 0, dy = 0;
  if (!at.inPlace && box && at.view && !overlaps(box, at.view)) [dx, dy] = centerOn(box, at.view);
  else if (!at.inPlace) { held.pastes += 1; dx = dy = 12 * held.pastes; }
  return insertShapes(sessionId, docId, held.shapes, dx, dy);
}

/** Text that is an SVG document (from OGS, Inkscape, Figma, a browser…). */
export const isSvgText = (text: string): boolean => /^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text) && /<\/svg>\s*$/i.test(text);

/**
 * Paste system-clipboard text: the SVG OGS copied takes the fast way (the held shapes, every field); any other SVG goes
 * through the importer (svgImport) and its editable shapes are pasted, centred in the view unless `inPlace`. Text that is
 * not SVG does nothing (null); an SVG the importer refuses throws its reason. Multi-layer SVGs or layers with opacity,
 * blend, hidden state, or object groups are added as layers preserving those properties.
 */
export async function pasteSvgText(sessionId: string, docId: string, text: string, at: PasteAt = {}): Promise<string[] | null> {
  if (isHeldSvg(text)) return pasteObjects(sessionId, docId, at);
  if (!isSvgText(text)) return null;
  const res = await importSvg(text, 'Pasted', async () => null);
  if ('error' in res) throw new Error(`Could not paste the SVG: ${res.error}`);
  const editableLayers = res.doc.layers.filter((l) => (l.type === 'vector' && l.shapes.length > 0) || l.type === 'text');
  if (!editableLayers.length) return null;
  const vecLayers = editableLayers.filter((l): l is VectorLayer => l.type === 'vector');
  const textLayers = editableLayers.filter((l) => l.type === 'text');
  const shapes = vecLayers.flatMap((l) => l.shapes);
  const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  const sBox = picksBox(shapes);
  if (sBox) boxes.push(sBox);
  for (const tl of textLayers) {
    const lines = tl.text.split('\n');
    const maxCols = Math.max(1, ...lines.map((ln) => ln.length));
    const estW = tl.width > 0 ? tl.width : Math.max(tl.fontSize, maxCols * tl.fontSize * 0.56);
    const estH = Math.max(1, lines.length) * tl.fontSize * tl.lineHeight;
    boxes.push({ x: tl.x, y: tl.y, w: estW, h: estH });
  }
  if (!boxes.length) return null;
  const minX = Math.min(...boxes.map((b) => b.x)), minY = Math.min(...boxes.map((b) => b.y));
  const box = { x: minX, y: minY, w: Math.max(...boxes.map((b) => b.x + b.w)) - minX, h: Math.max(...boxes.map((b) => b.y + b.h)) - minY };
  const [dx, dy] = !at.inPlace && at.view ? centerOn(box, at.view) : [0, 0];
  const rich = textLayers.length > 0 || vecLayers.length > 1 || vecLayers.some((l) => l.opacity < 1 || l.blend !== 'normal' || !l.visible || (l.objectGroups?.length ?? 0) > 0 || !!l.codeSpec);
  if (!rich) return insertShapes(sessionId, docId, shapes, dx, dy);
  const idMap = new Map<string, string>();
  const addedLayers = editableLayers.map((src) => {
    const cloned = translateLayer(cloneLayer(src), dx, dy);
    idMap.set(src.id, cloned.id);
    return { ...cloned, name: src.name };
  });
  for (let i = 0; i < addedLayers.length; i++) {
    const src = editableLayers[i];
    const dst = addedLayers[i];
    if (src.type === 'vector' && src.codeSpec?.textLayerId && dst.type === 'vector' && dst.codeSpec) {
      const mapped = idMap.get(src.codeSpec.textLayerId);
      addedLayers[i] = {
        ...dst,
        codeSpec: mapped
          ? { ...dst.codeSpec, textLayerId: mapped }
          : { kind: dst.codeSpec.kind, params: dst.codeSpec.params },
      };
    }
  }
  const picks: ObjectPick[] = addedLayers
    .filter((l): l is VectorLayer => l.type === 'vector')
    .map((l) => ({ layerId: l.id, ids: l.shapes.map((s) => s.id) }));
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    layers: [...d.layers, ...addedLayers],
    activeLayerId: addedLayers[addedLayers.length - 1]?.id ?? d.activeLayerId,
    updatedAt: Date.now(),
  }));
  setObjectPicks(docId, picks);
  return addedLayers.flatMap((l) => (l.type === 'vector' ? l.shapes.map((s) => s.id) : [l.id]));
}

// ------------------------------------------------------------------ duplicate

let lastDup: { docId: string; pairs: Array<[string, string]> } | null = null;

/**
 * Duplicate the picked shapes in their own layers (Ctrl+D). The copies sit 12 px off; when the picked shapes are the
 * last duplicates, the step is how far they now are from their sources, so moving a copy and duplicating again repeats
 * that move (Illustrator, Figma, Affinity). One undo step; the copies end up picked. Null when nothing unlocked is picked.
 */
export function duplicateObjects(sessionId: string, docId: string): string[] | null {
  const doc = getDoc(sessionId, docId);
  const hit = doc ? pickedVectorShapes(doc, objectPicks(docId)).filter((x) => !x.layer.locked) : [];
  if (!doc || !hit.length) return null;
  let dx = 12, dy = 12;
  const ids = new Set(hit.map((x) => x.shape.id));
  if (lastDup?.docId === docId && lastDup.pairs.length === ids.size && lastDup.pairs.every(([, c]) => ids.has(c))) {
    const all = new Map(doc.layers.flatMap((l) => (l.type === 'vector' ? l.shapes.map((s) => [s.id, s] as const) : [])));
    const pair = lastDup.pairs.find(([src]) => all.has(src));
    if (pair) { dx = all.get(pair[1])!.x - all.get(pair[0])!.x; dy = all.get(pair[1])!.y - all.get(pair[0])!.y; }
  }
  const byLayer = new Map<string, VectorShape[]>();
  for (const x of hit) byLayer.set(x.layer.id, [...(byLayer.get(x.layer.id) ?? []), x.shape]);
  const pairs: Array<[string, string]> = [], picks: ObjectPick[] = [], added = new Map<string, VectorShape[]>();
  for (const [layerId, shapes] of byLayer) {
    const copies = freshShapeIds(shapes, (s) => ({ groupId: undefined, x: s.x + dx, y: s.y + dy }));
    copies.forEach((c, i) => pairs.push([shapes[i].id, c.id]));
    added.set(layerId, copies);
    picks.push({ layerId, ids: copies.map((c) => c.id) });
  }
  mutateDoc(sessionId, docId, (d) => ({ ...d, layers: d.layers.map((l) => (l.type === 'vector' && added.has(l.id) ? { ...l, shapes: [...l.shapes, ...added.get(l.id)!] } : l)) }));
  setObjectPicks(docId, picks);
  lastDup = { docId, pairs };
  return pairs.map((p) => p[1]);
}

// ------------------------------------------------------------------ properties

/** The look fields «Paste properties» carries (SVG-ish: fills, stroke, opacity, blur, dash, caps), by part. Geometry never moves. */
const STYLE_PARTS = {
  fill: ['fill', 'fillColor', 'fillToken', 'fillGradient', 'fillOpacity', 'fillRule'],
  stroke: ['stroke', 'strokeColor', 'strokeToken', 'strokeGradient', 'strokeWidth', 'widthToken', 'strokeOpacity', 'strokeAlign',
    'join', 'cap', 'miter', 'dash', 'dashOffset', 'paintOrder', 'markerStart', 'markerEnd', 'scaleStroke'],
  effects: ['blur'],
} as const;
/** «Paste properties» parts: all of them, or only the fill, stroke, effects, or text style. */
export type StylePart = 'all' | keyof typeof STYLE_PARTS | 'text';
const STYLE_KEYS = [...STYLE_PARTS.fill, ...STYLE_PARTS.stroke, ...STYLE_PARTS.effects] as const;
const TEXT_STYLE_KEYS = ['fontFamily', 'fontSize', 'fontWeight', 'italic', 'underline', 'strike', 'textCase', 'align', 'lineHeight', 'letterSpacing', 'color', 'colorOpacity', 'colorToken', 'colorValue'] as const;
export type ShapeStyle = Partial<Pick<VectorShape, (typeof STYLE_KEYS)[number]>>;
export type CopiedTextStyle = Partial<Pick<TextLayer, (typeof TEXT_STYLE_KEYS)[number]>>;

let style: { look?: ShapeStyle; givesFill: boolean; textLook?: CopiedTextStyle } | null = null;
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
function withStyle(s: VectorShape, look: ShapeStyle, sourceFill: boolean, part: StylePart = 'all'): VectorShape {
  if (part === 'text') return s;
  const next = { ...s } as Record<string, unknown>;
  for (const k of part === 'all' ? STYLE_KEYS : STYLE_PARTS[part]) {
    if (!admits(sourceFill, k) || !admits(s.type !== 'line', k)) continue;
    const v = (look as Record<string, unknown>)[k];
    if (v === undefined) delete next[k]; else next[k] = structuredClone(v);
  }
  return next as unknown as VectorShape;
}

/** Remember the look of the first picked shape, or of the active text layer. False when nothing is picked. */
export function copyStyle(sessionId: string, docId: string): boolean {
  const doc = getDoc(sessionId, docId);
  if (!doc) return false;
  const first = pickedVectorShapes(doc, objectPicks(docId))[0];
  if (first) {
    style = { look: styleOf(first.shape), givesFill: givesFill(first.shape) };
    return true;
  }
  const active = doc.layers.find((l) => l.id === doc.activeLayerId);
  if (active?.type === 'text') {
    const textLook: Record<string, unknown> = {};
    for (const k of TEXT_STYLE_KEYS) {
      const v = active[k];
      if (v !== undefined) textLook[k] = structuredClone(v);
    }
    style = { givesFill: false, textLook: textLook as CopiedTextStyle };
    return true;
  }
  return false;
}

/**
 * Apply the remembered look (all of it, or one part), one undo step; returns how many changed. Shapes take the
 * shape look; the text style goes to picked text layers, or to the active text layer only when nothing is picked
 * (never to the active layer while shapes are picked). Nothing to paste onto is told, not silently ignored.
 */
export function pasteStyle(sessionId: string, docId: string, part: StylePart = 'all'): number {
  const doc = getDoc(sessionId, docId);
  if (!doc || !style) return 0;
  const picks = objectPicks(docId), picked = picks.some((p) => p.ids.length);
  const texts = !style.textLook || (part !== 'text' && part !== 'all') ? [] : (picked
    ? doc.layers.filter((l) => l.type === 'text' && picks.some((p) => p.layerId === l.id && p.ids.includes(l.id)))
    : doc.layers.filter((l) => l.id === doc.activeLayerId && l.type === 'text')).filter((l) => !l.locked);
  const hit = style.look && part !== 'text' ? pickedVectorShapes(doc, picks).filter((x) => !x.layer.locked) : [];
  if (!texts.length && !hit.length) {
    toast(part === 'text' ? 'Pick a text layer to paste the text style onto.' : 'Pick shapes or a text layer to paste properties onto.', 'info', 3000);
    return 0;
  }
  const { look, givesFill: sourceFill } = style, ids = new Set(hit.map((x) => x.shape.id)), textIds = new Set(texts.map((l) => l.id));
  const patch = style.textLook ? structuredClone(style.textLook) : {};
  const shapeLayers = new Set(hit.map((x) => x.layer.id));
  mutateDoc(sessionId, docId, (d) => ({
    ...d,
    updatedAt: Date.now(),
    layers: d.layers.map((l) => {
      if (l.type === 'text' && textIds.has(l.id)) return { ...l, ...patch };
      if (l.type === 'vector' && shapeLayers.has(l.id) && look) return { ...l, shapes: l.shapes.map((s) => (ids.has(s.id) ? withStyle(s, look, sourceFill, part) : s)) };
      return l;
    }),
  }));
  return hit.length + texts.length;
}

// ------------------------------------------------------------------ replace

/** Where an image of `w`×`h` goes to fill `box` without distortion: centered, as large as fits (bounding-box fit). */
export function fitInBox(box: Box, w: number, h: number): { x: number; y: number; width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { x: box.x, y: box.y, width: box.w, height: box.h };
  const s = Math.min(box.w / w, box.h / h), width = w * s, height = h * s;
  return { x: box.x + (box.w - width) / 2, y: box.y + (box.h - height) / 2, width, height };
}
