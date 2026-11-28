import { useEffect, useState, useSyncExternalStore } from 'react';
import type { DesignDoc } from '../types';
import { precisionUsesLinear } from '../color/linearPipeline';
import { resolveDocColor } from '../color/profiles';
import { applyViewTransformRgba16 } from '../color/viewTransform';
import { composePrecisionDocument } from './precisionComposition';
import type { CompositorBackendKind } from '../gpu/backend';

type RenderBackend = CompositorBackendKind | 'canvas2d';
export interface RenderInfo { document_id: string; backend: RenderBackend; fallback_reason: string | null }
const rendered = new Map<string, RenderInfo>();
const listeners = new Set<() => void>();
let latest: RenderInfo | null = null;
export function recordPrecisionRender(documentId: string, backend: RenderBackend, reason: string | null = null): void {
  const prev = rendered.get(documentId);
  if (prev && prev.backend === backend && prev.fallback_reason === reason && latest === prev) return;
  latest = { document_id: documentId, backend, fallback_reason: reason };
  rendered.set(documentId, latest);
  for (const fn of listeners) fn();
}
export function precisionRenderInfo(documentId?: string): RenderInfo | null {
  return documentId ? rendered.get(documentId) ?? null : latest;
}
function subscribePrecisionRender(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function usePrecisionRenderInfo(documentId: string): RenderInfo | null {
  return useSyncExternalStore(subscribePrecisionRender, () => rendered.get(documentId) ?? null, () => null);
}

interface Frame { doc: DesignDoc; revision: unknown; hidden: string | null; canvas: HTMLCanvasElement; backend: CompositorBackendKind }
/** A stale asynchronous frame is never painted over a newer edit. */
export function usePrecisionStage(doc: DesignDoc, revision: unknown, hidden: string | null): { frame: Frame | null; error: string | null } {
  const [result, setResult] = useState<{ frame: Frame | null; error: string | null }>({ frame: null, error: null });
  useEffect(() => {
    let cancelled = false;
    if (!precisionUsesLinear(resolveDocColor(doc).precision)) return () => { cancelled = true; };
    void composePrecisionDocument(doc, hidden ?? undefined).then(({ rgba, width, height, backend }) => {
      if (cancelled) return;
      const developed = [...doc.layers].reverse().find((layer) => layer.type === 'raster' && layer.visible && layer.develop);
      const transform = developed?.type === 'raster' ? developed.develop?.viewTransform ?? 'standard-srgb-v1' : 'standard-srgb-v1';
      const display = applyViewTransformRgba16(rgba, transform);
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D is unavailable.');
      const image = ctx.createImageData(width, height);
      for (let i = 0; i < display.length; i++) image.data[i] = Math.round(display[i] / 257);
      ctx.putImageData(image, 0, 0);
      setResult({ frame: { doc, revision, hidden, canvas, backend }, error: null });
    }).catch((error: unknown) => {
      if (!cancelled) setResult({ frame: null, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { cancelled = true; };
  }, [doc, revision, hidden]);
  if (!precisionUsesLinear(resolveDocColor(doc).precision)) return { frame: null, error: null };
  const frame = result.frame;
  return { frame: frame && frame.doc === doc && frame.revision === revision && frame.hidden === hidden ? frame : null, error: result.error };
}
