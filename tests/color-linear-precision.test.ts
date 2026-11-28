import { describe, expect, it } from 'vitest';
import '../src/engine/commands/index';
import { run } from '../src/engine/commands/run';
import { CacheBudget } from '../src/engine/design/cacheBudget';
import {
  ALPHA_CONVENTION,
  BLEND_POLICY,
  precisionUsesLinear,
} from '../src/engine/color/linearPipeline';
import { BoundedTileCache, TiledBuffer } from '../src/engine/color/tiledBuffer';
import {
  deleteHighPrecisionBuffer,
  getHighPrecisionBuffer,
  projectTiledToRgba8,
  setHighPrecisionBuffer,
  tiledBufferFromRgba8,
} from '../src/engine/color/highPrecisionStore';
import { createCompositor } from '../src/engine/gpu/createCompositor';
import { WEBGPU_COMPOSITE_WGSL } from '../src/engine/gpu/webgpuCompositor';
import { WEBGL2_COMPOSITE_FS } from '../src/engine/gpu/webgl2Compositor';
import { runT4LinearBench } from '../bench/engines/t4-linear-bench';

describe('T4 linear high-precision compositor, tiled buffers, and bounded caches', () => {
  it('16-bit ramp retains > 256 unique intermediate values through a real composite edit', async () => {
    const W = 1024, H = 8;
    const ramp = new TiledBuffer(W, H, '16-bit');
    for (let x = 0; x < W; x++) {
      const v = x / (W - 1);
      for (let y = 0; y < H; y++) ramp.setPixel(x, y, v, v, v, 1);
    }

    // Overlay a subtle 20% linear tint layer over the 16-bit ramp.
    const overlay = new TiledBuffer(W, H, '16-bit');
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) overlay.setPixel(x, y, 0.25, 0.25, 0.25, 0.25);
    }

    const comp = await createCompositor();
    try {
      const out = await comp.composite(
        [
          { id: 'ramp', x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer: ramp },
          { id: 'tint', x: 0, y: 0, opacity: 0.8, blend: 'normal', visible: true, buffer: overlay },
        ],
        { width: W, height: H, precision: '16-bit' },
      );

      const distinct = new Set<number>();
      for (let x = 0; x < W; x++) {
        const [r] = out.getPixel(x, 0);
        distinct.add(Math.round(r * 65535));
      }
      // 8-bit collapse would cap at <= 256 unique values; 16-bit preserves ~820+ distinct levels.
      expect(distinct.size).toBeGreaterThan(500);
    } finally {
      comp.dispose();
    }
  });

  it('32-bit float master retains differences finer than fp16 (1e-5) and HDR > 1.0 values through a real edit', async () => {
    const base = new TiledBuffer(16, 4, '32-bit-float');
    // At 1.0, fp16 ULP is 2^-10 (~0.000977). A 1e-5 delta would be completely lost in fp16!
    base.setPixel(0, 0, 1.0, 0.5, 0.25, 1.0);
    base.setPixel(1, 0, 1.00001, 0.5, 0.25, 1.0);
    // HDR scene-linear highlight above 1.0 (prepares for T5 RAW/EXR).
    base.setPixel(2, 0, 2.5, 1.75, 1.25, 1.0);

    const comp = await createCompositor();
    try {
      const out = await comp.composite(
        [
          { id: 'master', x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer: base, fx: { exposureEv: 0 } },
        ],
        { width: 16, height: 4, precision: '32-bit-float' },
      );
      const [r0] = out.getPixel(0, 0);
      const [r1] = out.getPixel(1, 0);
      const [r2, g2, b2] = out.getPixel(2, 0);

      expect(Math.abs((r1 - r0) - 1e-5)).toBeLessThan(1e-6);
      expect(r1).toBeGreaterThan(r0);
      expect(r2).toBeCloseTo(2.5, 5);
      expect(g2).toBeCloseTo(1.75, 5);
      expect(b2).toBeCloseTo(1.25, 5);
    } finally {
      comp.dispose();
    }
  });

  it('matches reference math for normal, transparent, multiply and FX layers + legacy 8-bit round-trip parity', async () => {
    // Legacy 8-bit round-trip parity: sRGB RGBA8 -> linear TiledBuffer -> composite -> sRGB RGBA8.
    const src8 = new Uint8ClampedArray([
      255, 0, 0, 255,
      54, 69, 79, 255,
      128, 192, 64, 128,
      255, 255, 255, 255,
    ]);
    const buf = tiledBufferFromRgba8(src8, 2, 2, '16-bit', 'builtin:srgb');
    setHighPrecisionBuffer('lyr_test', buf);
    expect(getHighPrecisionBuffer('lyr_test')).toBe(buf);

    const comp = await createCompositor('cpu-float');
    try {
      const composed = await comp.composite(
        [{ id: 'lyr_test', x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer: buf }],
        { width: 2, height: 2, precision: '16-bit', workingProfile: 'builtin:srgb' },
      );
      const back8 = projectTiledToRgba8(composed, 'builtin:srgb');
      for (let i = 0; i < src8.length; i++) {
        expect(Math.abs(back8[i] - src8[i])).toBeLessThanOrEqual(1);
      }

      // Linear multiply + exposure +1 EV FX reference check.
      const a = new TiledBuffer(4, 4, '32-bit-float');
      const b = new TiledBuffer(4, 4, '32-bit-float');
      a.setPixel(0, 0, 0.5, 0.25, 0.1, 1.0);
      b.setPixel(0, 0, 0.25, 0.5, 0.5, 1.0);
      const mult = await comp.composite(
        [
          { id: 'a', x: 0, y: 0, opacity: 1, blend: 'normal', visible: true, buffer: a },
          { id: 'b', x: 0, y: 0, opacity: 1, blend: 'multiply', visible: true, buffer: b, fx: { exposureEv: 1 } },
        ],
        { width: 4, height: 4, precision: '32-bit-float' },
      );
      // b with +1 EV => [0.5, 1.0, 1.0]; multiply with a [0.5, 0.25, 0.1] => [0.25, 0.25, 0.1].
      const [mr, mg, mb, ma] = mult.getPixel(0, 0);
      expect(mr).toBeCloseTo(0.25, 4);
      expect(mg).toBeCloseTo(0.25, 4);
      expect(mb).toBeCloseTo(0.1, 4);
      expect(ma).toBeCloseTo(1.0, 4);
    } finally {
      comp.dispose();
      deleteHighPrecisionBuffer('lyr_test');
    }
  });

  it('bounds derived tile cache via CacheBudget LRU eviction without losing sparse source tiles', () => {
    // Allow at most 2 tiles (2 * 1024 B = 2048 B).
    const budget = new CacheBudget(2048);
    const cache = new BoundedTileCache(budget, 'test-tile:');
    cache.put('t0', new Float32Array(256)); // 1024 B
    cache.put('t1', new Float32Array(256)); // 1024 B
    cache.get('t0'); // touch t0 so t1 becomes LRU
    cache.put('t2', new Float32Array(256)); // evicts t1
    expect(cache.size).toBe(2);
    expect(cache.get('t1')).toBeUndefined();
    expect(cache.get('t0')).toBeDefined();
    expect(cache.get('t2')).toBeDefined();
    expect(budget.usedBytes).toBeLessThanOrEqual(2048);
    cache.clear();
    expect(budget.usedBytes).toBe(0);
  });

  it('exposes designer.compositor.info command and valid WebGPU/WebGL2 proof-LUT shaders', async () => {
    expect(precisionUsesLinear('8-bit')).toBe(false);
    expect(precisionUsesLinear('16-bit')).toBe(true);
    expect(precisionUsesLinear('32-bit-float')).toBe(true);
    expect(WEBGPU_COMPOSITE_WGSL).toContain('texture_3d<f32>');
    expect(WEBGL2_COMPOSITE_FS).toContain('sampler3D u_proofLut');

    const res = await run({ cmd: 'designer.compositor.info' }, { caller: 'agent' });
    expect(res.ok).toBe(true);
    const info = res.results[0] as Record<string, unknown>;
    expect(info.alpha_convention).toBe(ALPHA_CONVENTION);
    expect(info.blend_policy).toEqual(BLEND_POLICY);
    expect(info.backend).toBeNull();
    expect(['webgpu', 'webgl2', 'cpu-float']).toContain(info.available_backend);
  });

  it('passes 2048x2048 x 13-layer tiled 16-bit benchmark + 1:1 export well under 1,800 MB RSS', async () => {
    const report = await runT4LinearBench();
    console.log('T4_BENCH_REPORT', JSON.stringify(report));
    expect(report.under_cap).toBe(true);
    expect(report.peak_rss_mb).toBeLessThan(1800);
    expect(report.export_png_bytes).toBeGreaterThan(1000);
  });
});
