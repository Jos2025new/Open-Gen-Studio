import type { RasterSurface } from './rasterSurface';

/*
 * Where drawLayer (render.ts) reads a raster layer's pixels: the global buffers (getRasterSurface), unless a caller
 * draws one synchronous picture from its own surfaces (a Library thumbnail). The override lasts only for that call.
 */
let override: ((layerId: string) => RasterSurface | undefined) | null = null;

/** The surface of a layer: the override's during a thumbnail draw, else `base` (raster.ts's getRasterSurface; passed in so this file stays a leaf). */
export const surfaceFor = (layerId: string, base: (id: string) => RasterSurface | undefined): RasterSurface | undefined => (override ? override(layerId) : base(layerId));

export function withSurfaces<T>(resolve: (layerId: string) => RasterSurface | undefined, draw: () => T): T {
  const before = override;
  override = resolve;
  try { return draw(); } finally { override = before; }
}
