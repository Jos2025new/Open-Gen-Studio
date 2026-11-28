import { linearToProfile, profileToLinear } from './linearPipeline';
import { TILE_SIZE, TiledBuffer, type HighPrecisionKind } from './tiledBuffer';
import type { ProfileId } from './types';

/* Sidecar high-precision buffer store keyed by layerId (keeps protected raster.ts untouched). */

const layerBuffers = new Map<string, TiledBuffer>();

export function setHighPrecisionBuffer(layerId: string, buf: TiledBuffer): void {
  layerBuffers.set(layerId, buf);
}

export function getHighPrecisionBuffer(layerId: string): TiledBuffer | undefined {
  return layerBuffers.get(layerId);
}

export function deleteHighPrecisionBuffer(layerId: string): void {
  layerBuffers.delete(layerId);
}

export function highPrecisionStoreBytes(): number {
  let total = 0;
  for (const buf of layerBuffers.values()) total += buf.byteLength;
  return total;
}

/** Builds a high-precision TiledBuffer from an 8-bit sRGB/working-profile RGBA buffer (unpremultiplied -> premultiplied linear). */
export function tiledBufferFromRgba8(
  rgba8: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  precision: HighPrecisionKind,
  workingProfile: ProfileId = 'builtin:srgb',
): TiledBuffer {
  const buf = new TiledBuffer(width, height, precision);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgba8[i + 3] / 255;
      if (a <= 0) continue;
      const r = profileToLinear(rgba8[i] / 255, workingProfile) * a;
      const g = profileToLinear(rgba8[i + 1] / 255, workingProfile) * a;
      const b = profileToLinear(rgba8[i + 2] / 255, workingProfile) * a;
      buf.setPixel(x, y, r, g, b, a);
    }
  }
  return buf;
}

/** Projects a premultiplied-linear TiledBuffer to unpremultiplied 8-bit RGBA encoded in `workingProfile`. */
export function projectTiledToRgba8(
  buf: TiledBuffer,
  workingProfile: ProfileId = 'builtin:srgb',
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(buf.width * buf.height * 4);
  const scratch = new Float32Array(TILE_SIZE * TILE_SIZE * 4);
  for (let ty = 0; ty < buf.tilesY; ty++) {
    for (let tx = 0; tx < buf.tilesX; tx++) {
      if (!buf.readTileFloat(tx, ty, scratch)) continue;
      const { x: ox, y: oy, w, h } = buf.tileDims(tx, ty);
      for (let ly = 0; ly < h; ly++) {
        for (let lx = 0; lx < w; lx++) {
          const s = (ly * TILE_SIZE + lx) * 4;
          const a = Math.max(0, Math.min(1, scratch[s + 3]));
          const d = ((oy + ly) * buf.width + (ox + lx)) * 4;
          if (a <= 0) continue;
          const r = linearToProfile(scratch[s] / a, workingProfile);
          const g = linearToProfile(scratch[s + 1] / a, workingProfile);
          const b = linearToProfile(scratch[s + 2] / a, workingProfile);
          out[d] = Math.max(0, Math.min(255, Math.round(r * 255)));
          out[d + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
          out[d + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
          out[d + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
        }
      }
    }
  }
  return out;
}
