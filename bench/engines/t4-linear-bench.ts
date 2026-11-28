import os from 'node:os';
import sharp from 'sharp';
import { TiledBuffer } from '../../src/engine/color/tiledBuffer';
import { projectTiledToRgba8 } from '../../src/engine/color/highPrecisionStore';
import { createCpuFloatCompositor } from '../../src/engine/gpu/cpuFloatCompositor';
import type { CompositorLayerInput } from '../../src/engine/gpu/backend';

/*
 * T4 1,800 MB RSS benchmark: 2048x2048 professional document with 13 sparse tiled 16-bit linear layers
 * + 3 compositor passes + 1:1 PNG export via sharp. Reports latency, peak RSS and hardware.
 */

const W = 2048, H = 2048, LAYERS = 13, RSS_CAP_MB = 1800;

function rssMb(): number {
  const mem = (process as unknown as { memoryUsage?: () => { rss: number } }).memoryUsage?.();
  return mem ? +(mem.rss / (1024 * 1024)).toFixed(1) : 0;
}

export async function runT4LinearBench() {
  let peakRss = rssMb();
  const sampleRss = () => { const cur = rssMb(); if (cur > peakRss) peakRss = cur; };

  const layers: CompositorLayerInput[] = [];
  for (let i = 0; i < LAYERS; i++) {
    const buf = new TiledBuffer(W, H, '16-bit');
    const ox = i === 0 ? 0 : (i * 120) % (W - 512);
    const oy = i === 0 ? 0 : (i * 96) % (H - 512);
    const spanX = i === 0 ? W : 512;
    const spanY = i === 0 ? H : 512;
    for (let y = oy; y < oy + spanY; y += 4) {
      for (let x = ox; x < ox + spanX; x += 4) {
        buf.setPixel(x, y, (i + 1) / 16, 0.4, 0.25, i === 0 ? 1 : 0.7);
      }
    }
    layers.push({
      id: `lyr_${i}`,
      x: 0,
      y: 0,
      opacity: i === 0 ? 1 : 0.85,
      blend: i % 3 === 0 ? 'multiply' : 'normal',
      visible: true,
      buffer: buf,
      ...(i === 5 ? { fx: { exposureEv: 0.25, saturation: 1.1 } } : {}),
    });
    sampleRss();
  }

  const compositor = createCpuFloatCompositor();
  const frameTimes: number[] = [];
  let lastOut!: TiledBuffer;
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    lastOut = await compositor.composite(layers, { width: W, height: H, precision: '16-bit' });
    frameTimes.push(+(performance.now() - t0).toFixed(1));
    sampleRss();
  }

  const exp0 = performance.now();
  const rgba8 = projectTiledToRgba8(lastOut, 'builtin:srgb');
  const png = await sharp(rgba8, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
  const exportMs = +(performance.now() - exp0).toFixed(1);
  sampleRss();
  compositor.dispose();

  const osExt = os as unknown as { cpus?: () => Array<{ model: string }>; totalmem?: () => number };
  const cpus = osExt.cpus?.() ?? [];
  const totalGb = osExt.totalmem ? (osExt.totalmem() / 1073741824).toFixed(1) : '?';
  const sorted = [...frameTimes].sort((a, b) => a - b);
  return {
    doc: `${W}x${H} x ${LAYERS} sparse tiled 16-bit layers`,
    backend: compositor.kind,
    hardware: `${cpus[0]?.model ?? 'unknown'} (${cpus.length} cores, ${totalGb} GB RAM)`,
    frame_ms: frameTimes,
    p50_ms: sorted[Math.floor(sorted.length / 2)],
    p95_ms: sorted[sorted.length - 1],
    export_png_ms: exportMs,
    export_png_bytes: png.byteLength,
    peak_rss_mb: peakRss,
    rss_cap_mb: RSS_CAP_MB,
    under_cap: peakRss < RSS_CAP_MB,
  };
}
