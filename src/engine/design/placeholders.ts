import type { DesignDoc, ShapeSpec, TextStyle } from '../types';
import { newTextLayer, shapeBox, touch } from './doc';

export type PlaceholderKind = NonNullable<ShapeSpec['placeholder']>['kind'];

export interface PlaceholderRef {
  layerId: string;
  shapeId: string;
  kind: PlaceholderKind;
  label: string;
}

/** Mark a vector shape as a Canva-style template placeholder (image or text slot). */
export function markPlaceholder(
  doc: DesignDoc,
  layerId: string,
  shapeId: string,
  kind: PlaceholderKind,
  label?: string,
  fit: 'cover' | 'contain' = 'cover',
): DesignDoc {
  const layers = doc.layers.map((l) => {
    if (l.id !== layerId || l.type !== 'vector') return l;
    return {
      ...l,
      shapes: l.shapes.map((s) =>
        s.id === shapeId ? { ...s, placeholder: { kind, ...(label?.trim() ? { label: label.trim() } : {}), fit } } : s,
      ),
    };
  });
  return touch({ ...doc, layers });
}

/** Clear placeholder metadata from a shape without deleting the shape. */
export function clearPlaceholder(doc: DesignDoc, layerId: string, shapeId: string): DesignDoc {
  const layers = doc.layers.map((l) => {
    if (l.id !== layerId || l.type !== 'vector') return l;
    return {
      ...l,
      shapes: l.shapes.map((s) => (s.id === shapeId ? { ...s, placeholder: undefined } : s)),
    };
  });
  return touch({ ...doc, layers });
}

/** List every template placeholder in the document. */
export function listPlaceholders(doc: DesignDoc): PlaceholderRef[] {
  const out: PlaceholderRef[] = [];
  for (const l of doc.layers) {
    if (l.type !== 'vector') continue;
    for (const s of l.shapes) {
      if (!s.placeholder) continue;
      out.push({
        layerId: l.id,
        shapeId: s.id,
        kind: s.placeholder.kind,
        label: s.placeholder.label || s.name || (s.placeholder.kind === 'image' ? 'Image slot' : 'Text slot'),
      });
    }
  }
  return out;
}

/** Fill a text placeholder by placing a styled TextLayer inside its bounding box and removing the placeholder frame. */
export function fillTextPlaceholder(
  doc: DesignDoc,
  layerId: string,
  shapeId: string,
  text: string,
  style: Partial<TextStyle> = {},
): DesignDoc {
  const layer = doc.layers.find((l) => l.id === layerId && l.type === 'vector');
  const shape = layer?.type === 'vector' ? layer.shapes.find((s) => s.id === shapeId) : undefined;
  if (!shape) return doc;
  const box = shapeBox(shape);
  const textLayer = newTextLayer(
    shape.placeholder?.label || 'Text',
    text,
    { x: box.x, y: box.y, width: Math.max(40, box.w) },
    style,
  );
  const layers = doc.layers.map((l) => {
    if (l.id !== layerId || l.type !== 'vector') return l;
    return { ...l, shapes: l.shapes.filter((s) => s.id !== shapeId) };
  });
  return touch({ ...doc, layers: [...layers, textLayer], activeLayerId: textLayer.id });
}
