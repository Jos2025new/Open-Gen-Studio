import { uid } from '../../lib/id';
import type { TokenRef } from '../libraryTypes';
import type { DesignDoc, GlobalColor, Layer, VectorShape } from '../types';
import { touch } from './doc';
import { mutateDoc } from './docActions';
import type { ObjectPick } from './objectSelection';

const GLOBAL_COLOR_KIT = 'doc-global';

export function globalTokenRef(colorId: string, value = ''): TokenRef {
  return { kit: GLOBAL_COLOR_KIT, token: colorId, value };
}

function isGlobalRef(ref: TokenRef | undefined, colorId: string): boolean {
  return Boolean(ref && ref.kit === GLOBAL_COLOR_KIT && ref.token === colorId);
}

/** Add a live global color swatch to the document. */
export function addGlobalColor(doc: DesignDoc, name: string, value: string): { doc: DesignDoc; color: GlobalColor } {
  const color: GlobalColor = { id: uid('gc'), name: name.trim() || 'Color', value };
  return { doc: touch({ ...doc, globalColors: [...(doc.globalColors ?? []), color] }), color };
}

/** Bind a shape's fill or stroke to a global color (immediately applying its current value). */
export function bindShapeGlobalColor(
  doc: DesignDoc,
  layerId: string,
  shapeId: string,
  side: 'fill' | 'stroke',
  colorId: string,
): DesignDoc {
  const gc = doc.globalColors?.find((c) => c.id === colorId);
  if (!gc) return doc;
  const ref = globalTokenRef(gc.id, gc.value);
  const layers = doc.layers.map((l) => {
    if (l.id !== layerId || l.type !== 'vector') return l;
    const shapes = l.shapes.map((s) => {
      if (s.id !== shapeId) return s;
      return side === 'fill'
        ? { ...s, fill: gc.value, fillToken: ref }
        : { ...s, stroke: gc.value, strokeToken: ref };
    });
    return { ...l, shapes };
  });
  return touch({ ...doc, layers });
}

/** Bind a text layer's color to a global color. */
export function bindTextGlobalColor(doc: DesignDoc, layerId: string, colorId: string): DesignDoc {
  const gc = doc.globalColors?.find((c) => c.id === colorId);
  if (!gc) return doc;
  const ref = globalTokenRef(gc.id, gc.value);
  const layers = doc.layers.map((l) =>
    l.id === layerId && l.type === 'text' ? { ...l, color: gc.value, colorToken: ref } : l,
  );
  return touch({ ...doc, layers });
}

function propagateShape(s: VectorShape, colorId: string, value: string): VectorShape {
  const hitFill = isGlobalRef(s.fillToken, colorId);
  const hitStroke = isGlobalRef(s.strokeToken, colorId);
  if (!hitFill && !hitStroke) return s;
  const ref = globalTokenRef(colorId, value);
  return {
    ...s,
    ...(hitFill ? { fill: value, fillToken: ref } : {}),
    ...(hitStroke ? { stroke: value, strokeToken: ref } : {}),
  };
}

/** Update a global color's value and propagate live to every bound shape, text layer, and document background. */
export function updateGlobalColor(doc: DesignDoc, colorId: string, nextValue: string, nextName?: string): DesignDoc {
  const list = doc.globalColors;
  if (!list?.some((c) => c.id === colorId)) return doc;
  const globalColors = list.map((c) =>
    c.id === colorId ? { ...c, value: nextValue, ...(nextName?.trim() ? { name: nextName.trim() } : {}) } : c,
  );
  const ref = globalTokenRef(colorId, nextValue);
  const bgBound = isGlobalRef(doc.backgroundToken, colorId);
  const background = bgBound ? nextValue : doc.background;
  const backgroundToken = bgBound ? ref : doc.backgroundToken;
  const layers: Layer[] = doc.layers.map((l) => {
    if (l.type === 'vector') {
      let changed = false;
      const shapes = l.shapes.map((s) => {
        const next = propagateShape(s, colorId, nextValue);
        if (next !== s) changed = true;
        return next;
      });
      return changed ? { ...l, shapes } : l;
    }
    if (l.type === 'text' && isGlobalRef(l.colorToken, colorId)) {
      return { ...l, color: nextValue, colorToken: ref };
    }
    return l;
  });
  return touch({ ...doc, background, backgroundToken, globalColors, layers });
}

/** Delete a global color swatch and unlink references while preserving current visual colors. */
export function deleteGlobalColor(doc: DesignDoc, colorId: string): DesignDoc {
  const nextList = (doc.globalColors ?? []).filter((c) => c.id !== colorId);
  const backgroundToken = isGlobalRef(doc.backgroundToken, colorId) ? undefined : doc.backgroundToken;
  const layers: Layer[] = doc.layers.map((l) => {
    if (l.type === 'vector') {
      const shapes = l.shapes.map((s) => {
        const dropFill = isGlobalRef(s.fillToken, colorId);
        const dropStroke = isGlobalRef(s.strokeToken, colorId);
        if (!dropFill && !dropStroke) return s;
        return {
          ...s,
          ...(dropFill ? { fillToken: undefined } : {}),
          ...(dropStroke ? { strokeToken: undefined } : {}),
        };
      });
      return { ...l, shapes };
    }
    if (l.type === 'text' && isGlobalRef(l.colorToken, colorId)) {
      return { ...l, colorToken: undefined };
    }
    return l;
  });
  return touch({ ...doc, backgroundToken, globalColors: nextList.length ? nextList : undefined, layers });
}

/** Which colour of the selection «Bind» links: shapes' fill or stroke, or text layers' colour. */
export type GlobalBindPart = 'fill' | 'stroke' | 'text';

/**
 * Bind the selection to a global colour: the picked shapes' fill or stroke, or the picked text layers' colour (the
 * active text layer when nothing is picked). Locked or hidden layers are left alone.
 */
export function bindSelectionGlobalColor(doc: DesignDoc, picks: readonly ObjectPick[], colorId: string, part: GlobalBindPart): DesignDoc {
  let next = doc;
  const editable = (id: string) => doc.layers.some((l) => l.id === id && !l.locked && l.visible !== false);
  if (part === 'text') {
    const picked = picks.filter((p) => p.ids.includes(p.layerId)).map((p) => p.layerId);
    const ids = picks.some((p) => p.ids.length) ? picked : doc.activeLayerId ? [doc.activeLayerId] : [];
    for (const id of ids) if (editable(id)) next = bindTextGlobalColor(next, id, colorId);
    return next;
  }
  for (const p of picks) {
    const layer = doc.layers.find((l) => l.id === p.layerId);
    if (!layer || layer.locked || layer.visible === false || layer.type !== 'vector') continue;
    for (const id of p.ids) {
      const sh = layer.shapes.find((s) => s.id === id);
      if (!sh || sh.locked || sh.hidden) continue;
      next = bindShapeGlobalColor(next, p.layerId, id, part, colorId);
    }
  }
  return next;
}

/**
 * One drag of the colour picker = one undo step. A pointer gesture (pointer-down … pointer-up anywhere, captured on
 * the window, which the picker's plane, sliders and swatches all go through) opens the step on its first change and
 * closes it on release; each key press is its own step. Two drags give two steps, a slow drag one.
 */
let gesture = 0;
let lastEdit = { key: '', gesture: -1 };
/** Ends the current colour gesture (pointer-up / commit); the next change starts a new undo step. */
function endColorGesture(): void { gesture++; }
if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown'] as const) window.addEventListener(type, endColorGesture, true);
}

/** The palette's global colour picker: update and propagate, one undo step per gesture. */
export function editGlobalColor(sessionId: string, docId: string, colorId: string, value: string): void {
  const key = `${docId}:${colorId}`, first = lastEdit.key !== key || lastEdit.gesture !== gesture;
  lastEdit = { key, gesture };
  mutateDoc(sessionId, docId, (d) => updateGlobalColor(d, colorId, value), { record: first });
}
