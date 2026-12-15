import type { VectorShape } from '../types';
import { booleanShapes } from './shapeBoolean';

export type LiveBoolOp = 'union' | 'subtract' | 'intersect' | 'exclude';

/**
 * Create a non-destructive live boolean compound shape: the computed outline renders and exports
 * identically to a plain path, while `liveBoolean.sources` remain editable and recompute on change.
 */
export function createLiveBoolean(op: LiveBoolOp, sources: VectorShape[]): VectorShape | string {
  if (sources.some((s) => s.isClip)) return 'Cannot combine a clipping mask shape into a live boolean: release the clip first.';
  const clipGroups = new Set(sources.map((s) => s.clipBy ?? ''));
  if (clipGroups.size > 1) return 'Cannot combine shapes from different clipping masks.';
  const res = booleanShapes(op, sources);
  if (typeof res === 'string') return res;
  const base = res.shapes[0];
  const cleanSources = sources.map((s) => ({ ...s, liveBoolean: undefined }));
  return {
    ...base,
    name: `${op[0].toUpperCase()}${op.slice(1)} (Live)`,
    liveBoolean: { op, sources: cleanSources },
  };
}

/** Recompute a live boolean shape from its stored sources and op. */
function recomputeLiveBoolean(shape: VectorShape): VectorShape | string {
  const live = shape.liveBoolean;
  if (!live) return shape;
  const res = booleanShapes(live.op, live.sources as VectorShape[]);
  if (typeof res === 'string') return res;
  const computed = res.shapes[0];
  return {
    ...computed,
    id: shape.id,
    name: shape.name,
    groupId: shape.groupId,
    ...(shape.clipBy !== undefined ? { clipBy: shape.clipBy } : {}),
    ...(shape.clipInverted !== undefined ? { clipInverted: shape.clipInverted } : {}),
    liveBoolean: live,
  };
}

/** Edit one source shape inside a live boolean (e.g. move or resize) and recompute the compound path. */
export function updateLiveBooleanSource(
  shape: VectorShape,
  sourceId: string,
  patch: Partial<VectorShape>,
): VectorShape | string {
  if (!shape.liveBoolean) return 'Shape is not a live boolean.';
  const sources = shape.liveBoolean.sources.map((s) => (s.id === sourceId ? { ...s, ...patch } : s));
  return recomputeLiveBoolean({ ...shape, liveBoolean: { ...shape.liveBoolean, sources } });
}

/** Change the boolean operation of a live boolean shape and recompute its outline. */
export function setLiveBooleanOp(shape: VectorShape, op: LiveBoolOp): VectorShape | string {
  if (!shape.liveBoolean) return 'Shape is not a live boolean.';
  return recomputeLiveBoolean({ ...shape, liveBoolean: { ...shape.liveBoolean, op } });
}

/** Bake a live boolean into a plain path (drops `liveBoolean`, keeps computed geometry). */
export function expandLiveBoolean(shape: VectorShape): VectorShape {
  const { liveBoolean: _lb, ...plain } = shape;
  return plain;
}

/** Release a live boolean back into its original editable source shapes. */
export function releaseLiveBoolean(shape: VectorShape): VectorShape[] {
  if (!shape.liveBoolean) return [shape];
  return shape.liveBoolean.sources.map((s) => ({
    ...(s as VectorShape),
    groupId: shape.groupId,
    ...(shape.clipBy !== undefined ? { clipBy: shape.clipBy } : {}),
    ...(shape.clipInverted !== undefined ? { clipInverted: shape.clipInverted } : {}),
  }));
}
