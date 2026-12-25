import type { DesignDoc, Layer } from '../../engine/types';
import type { Stroke } from '../../engine/strokeTypes';
import { getDoc, patchLayer } from '../../engine/design/actions';
import { bakeStroke } from '../../engine/design/strokes';
import { editStrokes } from '../../engine/design/strokeEdit';
import { tokenPatch, tokenOf } from '../../engine/design/tokenBind';
import { InlineColor, InlineSlider, useHistoryDrag } from './InlineControls';

/* The selection strip of picked Lineart strokes (colour, size, Edit nodes); their edit row is NodeModeButtons + NodeDoneButton (ContextStrip). */

/** Modes of the stroke edit row: Lasso (node selection) and More (node operations) are for paths. */
export const STROKE_MODES = ['move', 'bend', 'cut', 'erase'] as const;

export const strokePageScale = (s: Stroke) => (s.size ? bakeStroke(s).size / s.size : 1);

export function restyleStrokes(sessionId: string, doc: DesignDoc, layerId: string, ids: string[], patch: Partial<Stroke>): void {
  const l = (getDoc(sessionId, doc.id) ?? doc).layers.find((x) => x.id === layerId);
  if (l?.type !== 'vector' || l.locked) return;
  // Size is shown and set as drawn on the page: a stroke scaled by its matrix keeps that scale.
  patchLayer(sessionId, doc.id, layerId, { strokes: l.strokes?.map((s) => (ids.includes(s.id) ? { ...s, ...patch, ...(patch.size !== undefined && { size: patch.size / strokePageScale(s) }) } : s)) } as Partial<Layer>);
}

export function StrokeStripFields({ sessionId, doc, layerId, strokes }: { sessionId: string; doc: DesignDoc; layerId: string; strokes: Stroke[] }) {
  const ids = strokes.map((s) => s.id), first = strokes[0];
  const drag = useHistoryDrag(doc.id);
  return <>
    <InlineColor label="Color" value={first.color} alpha={{ value: first.opacity, onChange: (opacity) => restyleStrokes(sessionId, doc, layerId, ids, { opacity }) }} token={tokenOf(first, 'color')} {...drag} onChange={(c, t, p) => restyleStrokes(sessionId, doc, layerId, ids, tokenPatch('color', c, t, p, 'opacity'))} />
    <InlineSlider label="Size" unit="px" min={0.5} max={200} step={0.5} allowManualOverflow value={Math.round(first.size * strokePageScale(first) * 10) / 10} {...drag} onChange={(size) => restyleStrokes(sessionId, doc, layerId, ids, { size })} />
    <button type="button" className="opt" data-tip="Move, bend, cut or erase part of the stroke" onClick={() => editStrokes(doc.id, layerId, ids)}>Edit nodes</button>
  </>;
}
