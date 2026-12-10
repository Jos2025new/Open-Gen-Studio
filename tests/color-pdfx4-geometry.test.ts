import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { MAX_EXPORT_PIXELS } from '../src/engine/design/exportLimits';
import { exportDocToPdfX4 } from '../src/engine/color/pdfx4';
import { clampFxScale, fxRasterMargin } from '../src/engine/color/pdfx4Geometry';
import type { FxLayer } from '../src/engine/fx/types';

const interFont = new Uint8Array(
  readFileSync(join(process.cwd(), 'node_modules/@fontsource/inter/files/inter-latin-400-normal.woff')),
);

describe('PDF/X-4 vector paths (evenodd + box0 + rot) and FX rasterization verified by Ghostscript', () => {
  it('exports a compound evenodd path with curves, box0 scaling, and rotation with a true transparent hole (Ghostscript PNG)', async () => {
    const doc = createDoc('Compound Path', 240, 240, '#ffffff');
    // Outer square 0..100 with curved top-left corner + inner hole 30..70, authored in box0 (0..100),
    // scaled 2x to (20, 20, 200, 200) and rotated 45 deg around its center (120, 120).
    const ringD = 'M 10 0 L 100 0 L 100 100 L 0 100 L 0 10 Q 0 0 10 0 Z M 30 30 L 70 30 L 70 70 L 30 70 Z';
    const a = Math.PI / 4;
    const layer = newVectorLayer('Ring', [
      {
        type: 'path',
        x: 20, y: 20, w: 200, h: 200,
        radius: 0,
        box0: { x: 0, y: 0, w: 100, h: 100 },
        d: ringD,
        rot: [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)],
        fill: '#111111',
        fillRule: 'evenodd',
        stroke: null,
        strokeWidth: 0,
      },
    ]);
    doc.layers = [layer];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 0,
      cropMarks: false,
    });
    expect(res.preflight.ok).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-path-'));
    try {
      const pdfPath = join(dir, res.filename);
      const pngPath = join(dir, 'render.png');
      writeFileSync(pdfPath, res.pdf);
      // Render at 96 DPI so 1 PDF px (0.75 pt) == 1 output pixel.
      execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=png16m', '-r96', `-sOutputFile=${pngPath}`, pdfPath]);
      const { data, info } = await sharp(pngPath).raw().toBuffer({ resolveWithObject: true });
      expect(Math.abs(info.width - 240)).toBeLessThanOrEqual(2);
      expect(Math.abs(info.height - 240)).toBeLessThanOrEqual(2);

      const pixelLuma = (x: number, y: number) => {
        const idx = (y * info.width + x) * info.channels;
        return (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      };

      // Center (120, 120) must be white (the evenodd hole, NOT filled by bounding box or nonzero rule).
      expect(pixelLuma(120, 120)).toBeGreaterThan(240);
      // Point on the ring wall (120, 45) must be dark ink.
      expect(pixelLuma(120, 45)).toBeLessThan(80);
      // Top-left corner (25, 25) is outside the 45-deg rotated diamond (would be dark if rot were ignored!).
      expect(pixelLuma(25, 25)).toBeGreaterThan(240);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flattens FX below stack while preserving K-only vector text above on Ghostscript tiffsep plates', async () => {
    const doc = createDoc('FX Below + K-Only Top', 300, 300, null);
    const lowerVec = newVectorLayer('Lower', [
      { type: 'rect', x: 30, y: 170, w: 240, h: 90, radius: 0, fill: '#e04030', stroke: null, strokeWidth: 0 },
    ]);
    const fxBelow: FxLayer = {
      id: 'fx_below_1',
      name: 'Blur Below',
      type: 'fx',
      group: 'filter',
      scope: 'below',
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      ops: [{ id: 'op1', kind: 'blur', enabled: true, params: { radius: 8 } }],
    };
    const kText = newTextLayer('K-only top', 'K100', { x: 40, y: 30, width: 220 }, {
      fontSize: 48,
      color: '#1b1b19',
      colorValue: { model: 'cmyk', channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' },
    });
    doc.layers = [lowerVec, fxBelow, kText];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 0,
      cropMarks: false,
      dpi: 150,
      fontBytes: interFont,
      rasterizeFx: (req) => {
        expect(req.kind).toBe('below');
        const w = Math.max(1, Math.round(req.box.w * req.scale));
        const h = Math.max(1, Math.round(req.box.h * req.scale));
        const data = new Uint8Array(w * h * 4);
        // Paint a soft red glow band in the bottom half (y in 55%..90%) leaving top half transparent.
        for (let y = Math.floor(h * 0.55); y < Math.floor(h * 0.9); y++) {
          for (let x = Math.floor(w * 0.1); x < Math.floor(w * 0.9); x++) {
            const o = (y * w + x) * 4;
            data[o] = 220; data[o + 1] = 60; data[o + 2] = 40; data[o + 3] = 200;
          }
        }
        return { width: w, height: h, data };
      },
    });

    expect(res.preflight.ok).toBe(true);
    expect(res.preflight.warnings.some((w) => w.includes('Blur Below') && w.includes('150 DPI'))).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-fx-'));
    try {
      const pdfPath = join(dir, res.filename);
      const sepBase = join(dir, 'plate.tif');
      writeFileSync(pdfPath, res.pdf);
      execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=tiffsep', '-r96', `-sOutputFile=${sepBase}`, pdfPath]);

      const plateMax = async (suffix: string, topFraction: [number, number]) => {
        const { data, info } = await sharp(join(dir, `plate(${suffix}).tif`)).greyscale().raw().toBuffer({ resolveWithObject: true });
        const y0 = Math.floor(info.height * topFraction[0]);
        const y1 = Math.floor(info.height * topFraction[1]);
        let maxInk = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = 0; x < info.width; x++) {
            const ink = 255 - data[(y * info.width + x) * info.channels];
            if (ink > maxInk) maxInk = ink;
          }
        }
        return maxInk;
      };

      // Top band (0..35%): K-only text above FX below must stay pure K (C=M=Y=0, K>200).
      expect(await plateMax('Cyan', [0, 0.35])).toBe(0);
      expect(await plateMax('Magenta', [0, 0.35])).toBe(0);
      expect(await plateMax('Yellow', [0, 0.35])).toBe(0);
      expect(await plateMax('Black', [0, 0.35])).toBeGreaterThan(200);

      // Bottom band (55..95%): rasterized FX below must carry Magenta/Yellow ink.
      expect(await plateMax('Magenta', [0.55, 0.95])).toBeGreaterThan(50);
      expect(await plateMax('Yellow', [0.55, 0.95])).toBeGreaterThan(50);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expands layer-scoped FX box for shadow/blur margins and clamps huge FX requests to MAX_EXPORT_PIXELS', async () => {
    const fxLayer: FxLayer = {
      id: 'fx_layer_1',
      name: 'Drop Shadow',
      type: 'fx',
      group: 'effect',
      scope: 'layer',
      visible: true,
      locked: false,
      opacity: 1,
      blend: 'normal',
      ops: [{ id: 's1', kind: 'shadow', enabled: true, params: { blur: 10, x: 6, y: 8 } }],
    };
    expect(fxRasterMargin([fxLayer])).toBeGreaterThanOrEqual(38);

    const clamped = clampFxScale(8000, 8000, 600);
    expect(Math.floor(8000 * clamped.scale) * Math.floor(8000 * clamped.scale)).toBeLessThanOrEqual(MAX_EXPORT_PIXELS);

    const doc = createDoc('FX Layer Scope', 200, 200, null);
    const rect = newVectorLayer('Card', [
      { type: 'rect', x: 50, y: 50, w: 100, h: 100, radius: 0, fill: '#3366cc', stroke: null, strokeWidth: 0 },
    ]);
    doc.layers = [rect, fxLayer];

    let capturedBox: { x: number; y: number; w: number; h: number } | null = null;
    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      bleedMm: 0,
      dpi: 150,
      rasterizeFx: (req) => {
        capturedBox = req.box;
        return { width: 4, height: 4, data: new Uint8Array(4 * 4 * 4).fill(128) };
      },
    });
    expect(res.preflight.ok).toBe(true);
    expect(capturedBox).not.toBeNull();
    expect(capturedBox!.w).toBeGreaterThanOrEqual(100 + 38 * 2);
    expect(capturedBox!.h).toBeGreaterThanOrEqual(100 + 38 * 2);
    expect(res.preflight.warnings.some((w) => w.includes('Drop Shadow'))).toBe(true);
  });
});
