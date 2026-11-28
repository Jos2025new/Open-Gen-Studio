import { uid } from '../../lib/id';
import type { DesignDoc, TextLayer, VectorLayer, VectorShape } from '../types';
import type { GradientPaint, GradientStop } from '../shapeSpec';
import { getDoc, mutateDoc } from './actions';
import * as D from './doc';
import {
  DEFAULT_CMYK_PROFILE,
  colorValueToDisplayHex,
  inspectColorChannels,
  normalizeColorValue,
  type InspectedColorChannels,
} from '../color/paint';
import {
  CMYK_SEPARATION_POLICY,
  type ColorValue,
  type PaintTarget,
  type TextRun,
} from '../color/paintTypes';
import { isValidProfileId, resolveDocColor } from '../color/profiles';
import type { ProfileId } from '../color/types';

/* Per-object paint listing, inspection and exact ColorValue updates by stable ID (T2). */

export interface ObjectPaintRecord extends InspectedColorChannels {
  target: PaintTarget;
  opacity: number;
  separation_policy: typeof CMYK_SEPARATION_POLICY;
}

export interface SetObjectPaintPatch {
  color_value?: ColorValue;
  hex?: string;
  opacity?: number;
  /** Optional character range when creating or updating a named text run (`slot: 'text'`, `run`). */
  run_range?: { start: number; end: number };
  destination_profile?: ProfileId;
}

function resolveStopIndex(stops: readonly GradientStop[], target: PaintTarget): number {
  if (target.stop_id) {
    const idx = stops.findIndex((s) => s.id === target.stop_id);
    if (idx < 0) throw new Error(`No gradient stop "${target.stop_id}" on shape "${target.shape}".`);
    return idx;
  }
  const idx = target.stop_index ?? 0;
  if (idx < 0 || idx >= stops.length) {
    throw new Error(`Gradient stop index ${idx} is out of range (0..${Math.max(0, stops.length - 1)}).`);
  }
  return idx;
}

function findShape(layer: VectorLayer, shapeId?: string): VectorShape {
  if (!shapeId) {
    if (layer.shapes.length === 1) return layer.shapes[0];
    throw new Error(`Specify "shape" id for vector layer "${layer.id}" (${layer.shapes.length} shapes).`);
  }
  const shape = layer.shapes.find((s) => s.id === shapeId);
  if (!shape) throw new Error(`No shape "${shapeId}" in layer "${layer.id}".`);
  return shape;
}

function summarizeStops(grad?: GradientPaint) {
  return grad?.stops.map((s, index) => ({
    id: s.id ?? `stop_${index}`,
    index,
    offset: s.offset,
    color: s.color,
    alpha: s.alpha,
    ...(s.colorValue ? { color_value: s.colorValue } : {}),
  }));
}

/** Lists every addressable paint object (shapes, gradient stops, text layers & runs) with stable IDs. */
export function listDocObjects(doc: DesignDoc) {
  const color = resolveDocColor(doc);
  return {
    doc: doc.id,
    working_profile: color.workingProfile,
    separation_policy: CMYK_SEPARATION_POLICY,
    layers: doc.layers.map((layer) => {
      if (layer.type === 'text') {
        return {
          id: layer.id,
          name: layer.name,
          type: 'text' as const,
          color: layer.color,
          opacity: layer.colorOpacity ?? 1,
          ...(layer.colorValue ? { color_value: layer.colorValue } : {}),
          runs: (layer.runs ?? []).map((r) => ({
            id: r.id,
            start: r.start,
            end: r.end,
            color: r.color ?? layer.color,
            opacity: r.colorOpacity ?? layer.colorOpacity ?? 1,
            ...(r.colorValue ? { color_value: r.colorValue } : {}),
          })),
        };
      }
      if (layer.type === 'vector') {
        return {
          id: layer.id,
          name: layer.name,
          type: 'vector' as const,
          shapes: layer.shapes.map((s) => ({
            id: s.id,
            type: s.type,
            ...(s.name ? { name: s.name } : {}),
            fill: s.fill,
            ...(s.fillColor ? { fill_color: s.fillColor } : {}),
            fill_opacity: s.fillOpacity ?? 1,
            stroke: s.stroke,
            ...(s.strokeColor ? { stroke_color: s.strokeColor } : {}),
            stroke_opacity: s.strokeOpacity ?? 1,
            ...(s.fillGradient ? { fill_stops: summarizeStops(s.fillGradient) } : {}),
            ...(s.strokeGradient ? { stroke_stops: summarizeStops(s.strokeGradient) } : {}),
          })),
        };
      }
      return { id: layer.id, name: layer.name, type: layer.type };
    }),
  };
}

/** Inspects exact paint values (model, channels, Lab, ICC-derived CMYK) for a stable object target. */
export async function inspectObjectPaint(
  doc: DesignDoc,
  target: PaintTarget,
  destinationProfile: ProfileId = DEFAULT_CMYK_PROFILE,
): Promise<ObjectPaintRecord> {
  if (!isValidProfileId(destinationProfile)) throw new Error(`Unknown destination profile "${destinationProfile}".`);
  const docColor = resolveDocColor(doc);
  const layer = doc.layers.find((l) => l.id === target.layer);
  if (!layer) throw new Error(`No layer "${target.layer}" in this document.`);

  let hex: string | null = null;
  let cv: ColorValue | undefined;
  let opacity = 1;
  const resolvedTarget: PaintTarget = { ...target };

  if (target.slot === 'text') {
    if (layer.type !== 'text') throw new Error(`Layer "${layer.id}" is not a text layer.`);
    if (target.run) {
      const run = (layer.runs ?? []).find((r) => r.id === target.run);
      if (!run) throw new Error(`No text run "${target.run}" in layer "${layer.id}".`);
      hex = run.color ?? layer.color;
      cv = run.colorValue ?? layer.colorValue;
      opacity = run.colorOpacity ?? layer.colorOpacity ?? 1;
    } else {
      hex = layer.color;
      cv = layer.colorValue;
      opacity = layer.colorOpacity ?? 1;
    }
  } else {
    if (layer.type !== 'vector') throw new Error(`Layer "${layer.id}" is not a vector layer.`);
    const shape = findShape(layer, target.shape);
    resolvedTarget.shape = shape.id;
    if (target.slot === 'fill') {
      hex = shape.fill;
      cv = shape.fillColor;
      opacity = shape.fillOpacity ?? 1;
    } else if (target.slot === 'stroke') {
      hex = shape.stroke;
      cv = shape.strokeColor;
      opacity = shape.strokeOpacity ?? 1;
    } else {
      const grad = target.slot === 'fill_stop' ? shape.fillGradient : shape.strokeGradient;
      if (!grad?.stops?.length) throw new Error(`Shape "${shape.id}" has no ${target.slot === 'fill_stop' ? 'fill' : 'stroke'} gradient.`);
      const idx = resolveStopIndex(grad.stops, target);
      const stop = grad.stops[idx];
      resolvedTarget.stop_index = idx;
      if (stop.id) resolvedTarget.stop_id = stop.id;
      hex = stop.color;
      cv = stop.colorValue;
      opacity = stop.alpha;
    }
  }

  if (!hex || hex === 'none') {
    throw new Error(`Target "${target.slot}" on layer "${layer.id}" has no active color.`);
  }

  const channels = await inspectColorChannels(
    hex,
    cv,
    docColor.workingProfile,
    destinationProfile,
    docColor.intent,
    docColor.bpc,
  );
  return {
    target: resolvedTarget,
    ...channels,
    opacity,
    separation_policy: CMYK_SEPARATION_POLICY,
  };
}

/** Sets an exact ColorValue or hex on a named text layer/run, shape fill/stroke, or gradient stop in 1 undo step. */
export async function setObjectPaint(
  sessionId: string,
  docId: string,
  target: PaintTarget,
  patch: SetObjectPaintPatch,
): Promise<ObjectPaintRecord> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('That document is not in this session.');
  const docColor = resolveDocColor(doc);
  const layer = doc.layers.find((l) => l.id === target.layer);
  if (!layer) throw new Error(`No layer "${target.layer}" in this document.`);

  let nextCv: ColorValue | undefined;
  let nextHex: string | undefined = patch.hex?.trim().toLowerCase();

  if (patch.color_value) {
    const normalized = normalizeColorValue(patch.color_value, docColor.workingProfile);
    const displayHex = await colorValueToDisplayHex(normalized, docColor.workingProfile, docColor.intent, docColor.bpc);
    nextCv = { ...normalized, hex: displayHex };
    nextHex = displayHex;
  } else if (nextHex) {
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(nextHex)) {
      throw new Error('Expected a 3- or 6-digit hex color (#RGB or #RRGGBB).');
    }
  }

  const nextOpacity = patch.opacity !== undefined ? Math.max(0, Math.min(1, patch.opacity)) : undefined;
  const resolvedTarget: PaintTarget = { ...target };

  if (target.slot === 'text') {
    if (layer.type !== 'text') throw new Error(`Layer "${layer.id}" is not a text layer.`);
    mutateDoc(sessionId, docId, (d) => D.updateLayer<TextLayer>(d, layer.id, (() => {
      if (target.run || patch.run_range) {
        const runId = target.run ?? uid('run');
        resolvedTarget.run = runId;
        const existingRuns = layer.runs ?? [];
        const idx = existingRuns.findIndex((r) => r.id === runId);
        const cur = idx >= 0 ? existingRuns[idx] : undefined;
        const start = patch.run_range?.start ?? cur?.start ?? 0;
        const end = patch.run_range?.end ?? cur?.end ?? layer.text.length;
        const updated: TextRun = {
          id: runId,
          start: Math.max(0, Math.min(layer.text.length, start)),
          end: Math.max(0, Math.min(layer.text.length, end)),
          ...(nextHex !== undefined ? { color: nextHex } : cur?.color ? { color: cur.color } : {}),
          ...(nextCv !== undefined ? { colorValue: nextCv } : nextHex !== undefined ? {} : cur?.colorValue ? { colorValue: cur.colorValue } : {}),
          ...(nextOpacity !== undefined ? { colorOpacity: nextOpacity } : cur?.colorOpacity !== undefined ? { colorOpacity: cur.colorOpacity } : {}),
        };
        const runs = idx >= 0 ? existingRuns.map((r, i) => (i === idx ? updated : r)) : [...existingRuns, updated];
        return { runs };
      }
      return {
        ...(nextHex !== undefined ? { color: nextHex } : {}),
        ...(nextCv !== undefined ? { colorValue: nextCv } : nextHex !== undefined ? { colorValue: undefined } : {}),
        ...(nextOpacity !== undefined ? { colorOpacity: nextOpacity < 1 ? nextOpacity : undefined } : {}),
      };
    })()));
  } else {
    if (layer.type !== 'vector') throw new Error(`Layer "${layer.id}" is not a vector layer.`);
    const shape = findShape(layer, target.shape);
    resolvedTarget.shape = shape.id;

    mutateDoc(sessionId, docId, (d) => D.updateLayer<VectorLayer>(d, layer.id, {
      shapes: layer.shapes.map((s) => {
        if (s.id !== shape.id) return s;
        if (target.slot === 'fill') {
          return {
            ...s,
            ...(nextHex !== undefined ? { fill: nextHex } : {}),
            ...(nextCv !== undefined ? { fillColor: nextCv } : nextHex !== undefined ? { fillColor: undefined } : {}),
            ...(nextOpacity !== undefined ? { fillOpacity: nextOpacity < 1 ? nextOpacity : undefined } : {}),
          };
        }
        if (target.slot === 'stroke') {
          return {
            ...s,
            ...(nextHex !== undefined ? { stroke: nextHex } : {}),
            ...(nextCv !== undefined ? { strokeColor: nextCv } : nextHex !== undefined ? { strokeColor: undefined } : {}),
            ...(nextOpacity !== undefined ? { strokeOpacity: nextOpacity < 1 ? nextOpacity : undefined } : {}),
          };
        }
        const gradKey = target.slot === 'fill_stop' ? 'fillGradient' : 'strokeGradient';
        const grad = s[gradKey];
        if (!grad?.stops?.length) throw new Error(`Shape "${s.id}" has no ${gradKey}.`);
        const idx = resolveStopIndex(grad.stops, target);
        resolvedTarget.stop_index = idx;
        const stops = grad.stops.map((st, i) => {
          if (i !== idx) return st;
          const stopId = st.id ?? target.stop_id ?? `stop_${i}`;
          resolvedTarget.stop_id = stopId;
          return {
            ...st,
            id: stopId,
            ...(nextHex !== undefined ? { color: nextHex } : {}),
            ...(nextCv !== undefined ? { colorValue: nextCv } : nextHex !== undefined ? { colorValue: undefined } : {}),
            ...(nextOpacity !== undefined ? { alpha: nextOpacity } : {}),
          };
        });
        return { ...s, [gradKey]: { ...grad, stops } };
      }),
    }));
  }

  const dest = patch.destination_profile ?? (nextCv?.model === 'cmyk' ? (nextCv.profile ?? DEFAULT_CMYK_PROFILE) : DEFAULT_CMYK_PROFILE);
  return inspectObjectPaint(getDoc(sessionId, docId)!, resolvedTarget, dest);
}
