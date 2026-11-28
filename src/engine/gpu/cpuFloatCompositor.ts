import { ALPHA_CONVENTION, BLEND_POLICY, blendPixelLinear } from '../color/linearPipeline';
import { BoundedTileCache, TILE_SIZE, TiledBuffer } from '../color/tiledBuffer';
import { editorCacheBudget } from '../design/cacheBudget';
import type {
  CompositeOptions,
  CompositorCapabilities,
  CompositorFx,
  CompositorLayerInput,
  GpuCompositor,
} from './backend';

/* Deterministic tiled Float32Array reference compositor (T4: Node/Vitest, headless export & 32-bit master path). */

function applyFxInPlace(tile: Float32Array, w: number, h: number, fx: CompositorFx): void {
  const gain = fx.exposureEv ? 2 ** fx.exposureEv : 1;
  const sat = fx.saturation ?? 1;
  if (gain !== 1 || sat !== 1) {
    for (let ly = 0; ly < h; ly++) {
      for (let lx = 0; lx < w; lx++) {
        const i = (ly * TILE_SIZE + lx) * 4;
        const a = tile[i + 3];
        if (a <= 0) continue;
        let r = (tile[i] / a) * gain;
        let g = (tile[i + 1] / a) * gain;
        let b = (tile[i + 2] / a) * gain;
        if (sat !== 1) {
          const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          r = y + (r - y) * sat;
          g = y + (g - y) * sat;
          b = y + (b - y) * sat;
        }
        tile[i] = r * a;
        tile[i + 1] = g * a;
        tile[i + 2] = b * a;
      }
    }
  }
  const rad = fx.blurRadius ? Math.min(8, Math.max(0, Math.round(fx.blurRadius))) : 0;
  if (rad > 0) {
    const tmp = new Float32Array(tile.length);
    const inv = 1 / (rad * 2 + 1);
    for (let ly = 0; ly < h; ly++) {
      for (let lx = 0; lx < w; lx++) {
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let k = -rad; k <= rad; k++) {
          const sx = Math.max(0, Math.min(w - 1, lx + k));
          const o = (ly * TILE_SIZE + sx) * 4;
          sr += tile[o]; sg += tile[o + 1]; sb += tile[o + 2]; sa += tile[o + 3];
        }
        const d = (ly * TILE_SIZE + lx) * 4;
        tmp[d] = sr * inv; tmp[d + 1] = sg * inv; tmp[d + 2] = sb * inv; tmp[d + 3] = sa * inv;
      }
    }
    for (let ly = 0; ly < h; ly++) {
      for (let lx = 0; lx < w; lx++) {
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let k = -rad; k <= rad; k++) {
          const sy = Math.max(0, Math.min(h - 1, ly + k));
          const o = (sy * TILE_SIZE + lx) * 4;
          sr += tmp[o]; sg += tmp[o + 1]; sb += tmp[o + 2]; sa += tmp[o + 3];
        }
        const d = (ly * TILE_SIZE + lx) * 4;
        tile[d] = sr * inv; tile[d + 1] = sg * inv; tile[d + 2] = sb * inv; tile[d + 3] = sa * inv;
      }
    }
  }
}

export function createCpuFloatCompositor(): GpuCompositor {
  const cache = new BoundedTileCache(editorCacheBudget, 'cpu-float-tile:');
  const p = typeof process !== 'undefined' ? (process as unknown as { version?: string; arch?: string }) : undefined;
  const capabilities: CompositorCapabilities = {
    backend: 'cpu-float',
    maxPrecision: '32-bit-float',
    float32Blendable: true,
    textureFormat: 'float32-cpu',
    hardware: p?.version ? `Node ${p.version} (${p.arch ?? 'cpu'})` : 'CPU Float32',
    alphaConvention: ALPHA_CONVENTION,
    blendPolicy: BLEND_POLICY,
  };

  return {
    kind: 'cpu-float',
    capabilities,
    async composite(layers: readonly CompositorLayerInput[], opts: CompositeOptions): Promise<TiledBuffer> {
      const out = new TiledBuffer(opts.width, opts.height, opts.precision);
      const visible = layers.filter((l) => l.visible && l.opacity > 0);
      const acc = new Float32Array(TILE_SIZE * TILE_SIZE * 4);
      const srcTile = new Float32Array(TILE_SIZE * TILE_SIZE * 4);
      const bg = opts.background;

      for (let ty = 0; ty < out.tilesY; ty++) {
        for (let tx = 0; tx < out.tilesX; tx++) {
          const { x: ox, y: oy, w, h } = out.tileDims(tx, ty);
          if (bg && bg[3] > 0) {
            for (let ly = 0; ly < h; ly++) {
              for (let lx = 0; lx < w; lx++) {
                const i = (ly * TILE_SIZE + lx) * 4;
                acc[i] = bg[0] * bg[3];
                acc[i + 1] = bg[1] * bg[3];
                acc[i + 2] = bg[2] * bg[3];
                acc[i + 3] = bg[3];
              }
            }
          } else {
            acc.fill(0);
          }

          for (const layer of visible) {
            const lx0 = Math.round(layer.x);
            const ly0 = Math.round(layer.y);
            if (lx0 >= ox + w || ly0 >= oy + h || lx0 + layer.buffer.width <= ox || ly0 + layer.buffer.height <= oy) {
              continue;
            }
            const aligned = lx0 === 0 && ly0 === 0;
            let hasPixels = false;
            if (aligned) {
              hasPixels = layer.buffer.readTileFloat(tx, ty, srcTile);
            } else {
              srcTile.fill(0);
              for (let ly = 0; ly < h; ly++) {
                const py = oy + ly - ly0;
                if (py < 0 || py >= layer.buffer.height) continue;
                for (let lx = 0; lx < w; lx++) {
                  const px = ox + lx - lx0;
                  if (px < 0 || px >= layer.buffer.width) continue;
                  const [r, g, b, a] = layer.buffer.getPixel(px, py);
                  if (a !== 0 || r !== 0 || g !== 0 || b !== 0) {
                    const d = (ly * TILE_SIZE + lx) * 4;
                    srcTile[d] = r; srcTile[d + 1] = g; srcTile[d + 2] = b; srcTile[d + 3] = a;
                    hasPixels = true;
                  }
                }
              }
            }
            if (!hasPixels) continue;
            if (layer.fx) applyFxInPlace(srcTile, w, h, layer.fx);

            for (let ly = 0; ly < h; ly++) {
              for (let lx = 0; lx < w; lx++) {
                const i = (ly * TILE_SIZE + lx) * 4;
                blendPixelLinear(
                  acc[i], acc[i + 1], acc[i + 2], acc[i + 3],
                  srcTile[i], srcTile[i + 1], srcTile[i + 2], srcTile[i + 3],
                  layer.blend,
                  layer.opacity,
                  acc,
                  i,
                );
              }
            }
          }

          out.writeTileFloat(tx, ty, acc);
          cache.put(`${opts.width}x${opts.height}:${tx},${ty}`, acc.slice());
        }
      }
      return out;
    },
    dispose(): void {
      cache.clear();
    },
  };
}
