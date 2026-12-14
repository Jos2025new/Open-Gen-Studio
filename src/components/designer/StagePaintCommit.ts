import type { DesignDoc, Layer, RasterLayer, RasterStroke } from '../../engine/types';
import type { LiveStroke } from '../../engine/design/raster';
import { commitEdit, getRasterSurface } from '../../engine/design/raster';
import { activeLayer } from '../../engine/design/doc';
import { pageAtPoint } from '../../engine/design/pages';
import { isProtectedImage } from '../../engine/design/rules';
import { endBrushStroke } from '../../engine/design/brushStroke';
import { getDoc } from '../../engine/design/actions';
import { consumeRasterPaintApproval, requestRasterPaintApproval, requiresRasterPaintApproval, shouldFlattenRasterPaint } from '../../engine/design/rasterLimit';
import type { RasterPaintLimits } from '../../engine/design/rasterLimit';
import { setObjectPick } from '../../engine/design/objectSelection';
import type { BrushOptions } from '../../engine/design/brushEngine';
import { setDoc, toast } from '../../store/store';
import { applyDrawingChoice, drawingPreference, justClosedChoice, requestDrawingChoice } from '../../engine/design/drawingChoice';
import { hasEditableStrokes, paintModeOf } from '../../engine/design/paintMode';
import { pixelsNotReady } from '../../engine/design/rasterMissing';
import { lastPaintPoint, rememberPaintEnd } from '../../engine/design/paintLastPoint';
import { activeRuler, beginRulerStroke } from '../../engine/design/strokeRuler';

/** The raster layer a brush stroke would land on (matching ensurePaintLayer), or null. */
export function paintCandidate(doc: DesignDoc, erase: boolean, at?: { x: number; y: number }): RasterLayer | null {
  const selected = activeLayer(doc);
  if (erase) return selected?.type === 'raster' && !selected.locked && selected.visible ? selected : null;
  const paintable = (item: Layer | null | undefined): item is RasterLayer => !!item && item.type === 'raster' && !item.locked && item.visible && !isProtectedImage(item);
  const hitPg = at ? pageAtPoint(doc, at.x, at.y) : null;
  const covers = (l: RasterLayer): boolean => !hitPg || !at || (
    at.x >= l.x && at.x <= l.x + l.width && at.y >= l.y && at.y <= l.y + l.height
  );
  if (paintable(selected) && covers(selected)) return selected;
  const above = selected ? doc.layers[doc.layers.indexOf(selected) + 1] : undefined;
  if (paintable(above) && !above.sourceAssetId && covers(above)) return above;
  if (hitPg) return [...doc.layers].reverse().find((l): l is RasterLayer => paintable(l) && !l.sourceAssetId && covers(l)) ?? null;
  return null;
}

/** Where a brush press paints from (`p0`) and where the stroke continues (`p1`): Shift+click is a straight line from the last stroke's end on this layer, unless a ruler is on. */
export function paintStart(doc: DesignDoc, layerId: string, erase: boolean, shift: boolean, p: { x: number; y: number }) {
  const from = activeRuler(doc.id) ? null : lastPaintPoint(doc, layerId, erase, shift);
  const p0 = beginRulerStroke(doc.id, from ?? p);
  return { p0, p1: from ? p : p0 };
}

export function prepareStagePaint(doc: DesignDoc, erase: boolean, at?: { x: number; y: number }): boolean {
  const candidate = paintCandidate(doc, erase, at);
  if (candidate && (!getRasterSurface(candidate.id) || (!candidate.paintFlattened && candidate.paintBaseId && !getRasterSurface(candidate.paintBaseId)))) {
    toast(pixelsNotReady([candidate.id, candidate.paintBaseId]), 'error');
    return false;
  }
  if (candidate && requiresRasterPaintApproval(candidate) && !consumeRasterPaintApproval(candidate.id)) {
    requestRasterPaintApproval(candidate.id);
    return false;
  }
  return true;
}

export interface StagePaintGesture {
  kind: 'paint';
  live: LiveStroke;
  stroke: RasterStroke;
  layerId: string;
  last: { x: number; y: number };
  control: { x: number; y: number };
  time: number;
  erase: boolean;
  /** Drawing mode: the stroke lands in the pixels only, with no entry in the layer's editable strokes (ADR 0016). */
  direct?: boolean;
}

export function commitStagePaintGesture(args: {
  sessionId: string;
  docId: string;
  gesture: StagePaintGesture;
  brush: BrushOptions;
  limits?: RasterPaintLimits;
  clipped: boolean;
  flushFrame: () => void;
}): void {
  const { sessionId, docId, gesture, brush } = args;
  const doc = getDoc(sessionId, docId);
  const layer = doc?.layers.find((item): item is RasterLayer => item.id === gesture.layerId && item.type === 'raster');
  const pixels = getRasterSurface(gesture.layerId)?.canvas;
  if (!doc || !layer) return;
  rememberPaintEnd(docId, gesture.layerId, gesture.erase, gesture.last);

  if (pixels) endBrushStroke(gesture.stroke, gesture.live, pixels, layer, brush);
  args.flushFrame();
  commitEdit(gesture.layerId);
  if (gesture.direct) {
    setDoc(sessionId, docId, (current) => ({
      ...current,
      updatedAt: Date.now(),
      layers: current.layers.map((item) => (item.id === gesture.layerId && item.type === 'raster' ? { ...item, rev: item.rev + 1 } : item)),
    }));
    return;
  }

  const nextStrokes = [...(layer.paintStrokes ?? []), gesture.stroke];
  const shouldFlatten = !args.clipped && (layer.paintFlattened || shouldFlattenRasterPaint({ ...layer, paintStrokes: nextStrokes }, args.limits));
  const flattenNow = shouldFlatten && !layer.paintFlattened;
  // Painting inside a selection also drops the editable strokes (the clipped branch below): same notice.
  const lostStrokes = args.clipped && !!layer.paintStrokes?.length;
  if (!gesture.erase && !args.clipped && !shouldFlatten && !layer.paintFlattened) {
    setObjectPick(docId, { layerId: gesture.layerId, ids: [gesture.stroke.id] });
  }
  setDoc(sessionId, docId, (current) => ({
    ...current,
    updatedAt: Date.now(),
    layers: current.layers.map((item) => {
      if (item.id !== gesture.layerId || item.type !== 'raster') return item;
      const rev = item.rev + 1;
      if (args.clipped) return { ...item, rev, paintBaseId: undefined, paintStrokes: undefined };
      if (item.paintFlattened) return { ...item, rev, paintBaseId: undefined, paintStrokes: undefined };
      if (flattenNow) return { ...item, rev, paintFlattened: true, paintBaseId: undefined, paintStrokes: undefined };
      return { ...item, rev, paintStrokes: nextStrokes };
    }),
  }));
  if (flattenNow || lostStrokes) toast('Strokes flattened to pixels. Undo restores editable strokes.', 'info');
}

/**
 * Drawing on a layer with editable strokes (ADR 0016): the stroke is refused before anything is recorded. Asks, or applies
 * the saved choice. True when the stroke was handled here (refused), so the caller stops.
 */
export function drawingChoiceFirst(sessionId: string, docId: string, doc: DesignDoc, erase: boolean, at?: { x: number; y: number }): boolean {
  const candidate = paintCandidate(doc, erase);
  if (!candidate || paintModeOf(doc) !== 'drawing' || !hasEditableStrokes(candidate)) return false;
  if (justClosedChoice()) return true;
  const pref = drawingPreference();
  if (pref === 'ask') requestDrawingChoice(candidate.id, at);
  else { const message = applyDrawingChoice(sessionId, docId, candidate.id, pref); if (message) toast(message, 'info'); }
  return true;
}
export { pixelsNotReady };
