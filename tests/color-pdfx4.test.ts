import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import '../src/engine/commands/index';
import { run } from '../src/engine/commands/run';
import { useStore } from '../src/store/store';
import { createDoc, newRasterLayer, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc } from '../src/engine/design/actions';
import { addPage } from '../src/engine/design/pageOps';
import { exportDocToPdfX4 } from '../src/engine/color/pdfx4';

const interFont = new Uint8Array(
  readFileSync(join(process.cwd(), 'node_modules/@fontsource/inter/files/inter-latin-400-normal.woff')),
);

describe('T7 PDF/X-4 press export, K-only separations, Ghostscript & Poppler validation', () => {
  const sessionId = () => useStore.getState().activeSessionId;

  it('produces K-only single-plate text verified by Ghostscript inkcov (C=0, M=0, Y=0, K>0)', async () => {
    const doc = createDoc('K-Only Press', 400, 200, null);
    const kText = newTextLayer('K-only', 'K100 PRESS', { x: 40, y: 60, width: 320 }, {
      fontSize: 42,
      color: '#1b1b19',
      colorValue: { model: 'cmyk', channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' },
    });
    doc.layers = [kText];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 3,
      cropMarks: false,
      fontBytes: interFont,
    });
    expect(res.preflight.ok).toBe(true);
    expect(JSON.parse(res.preflightJson).standard).toBe('PDF/X-4 (ISO 15930-7)');

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-k-'));
    try {
      const pdfPath = join(dir, res.filename);
      writeFileSync(pdfPath, res.pdf);

      const inkOut = execFileSync('gs', ['-q', '-o', '-', '-sDEVICE=inkcov', pdfPath]).toString();
      const m = /([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+CMYK OK/.exec(inkOut);
      expect(m, `unexpected inkcov output: ${inkOut}`).not.toBeNull();
      const [c, mag, y, k] = [Number(m![1]), Number(m![2]), Number(m![3]), Number(m![4])];
      expect(c).toBe(0);
      expect(mag).toBe(0);
      expect(y).toBe(0);
      expect(k).toBeGreaterThan(0);

      // Poppler pdffonts: 0 unembedded fonts (all text outlined cleanly).
      const fontsOut = execFileSync('pdffonts', [pdfPath]).toString().trim().split('\n');
      expect(fontsOut.length).toBeLessThanOrEqual(2);

      // Poppler pdfinfo -box: MediaBox, BleedBox, TrimBox all present.
      const infoOut = execFileSync('pdfinfo', ['-box', pdfPath]).toString();
      expect(infoOut).toContain('MediaBox:');
      expect(infoOut).toContain('BleedBox:');
      expect(infoOut).toContain('TrimBox:');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('distinguishes K-only vs 4-ink black + transparent gradient + CMYK image on Ghostscript tiffsep plates', async () => {
    const doc = createDoc('Full Press Sheet', 400, 400, null);
    // Top half (y: 40..120): K-only [0,0,0,1] text
    const kText = newTextLayer('K-only top', 'K ONLY', { x: 40, y: 40, width: 320 }, {
      fontSize: 48,
      color: '#1b1b19',
      colorValue: { model: 'cmyk', channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' },
    });
    // Bottom half (y: 230..330): 4-ink rich black [0.6,0.4,0.4,1] rect + transparent overlay gradient + raster image
    const richBox = {
      ...newVectorLayer('Rich + Gradient', [
        {
          type: 'rect', x: 40, y: 230, w: 120, h: 100, radius: 0,
          fill: '#000706',
          fillColor: { model: 'cmyk', channels: [0.6, 0.4, 0.4, 1], profile: 'builtin:cmyk-fogra39' },
          stroke: null, strokeWidth: 0,
        },
        {
          type: 'rect', x: 180, y: 230, w: 100, h: 100, radius: 0,
          fill: null, stroke: null, strokeWidth: 0,
          fillGradient: {
            kind: 'linear', x1: 180, y1: 230, x2: 280, y2: 330,
            stops: [
              { offset: 0, color: '#ff0000', alpha: 0.8 },
              { offset: 1, color: '#0000ff', alpha: 0.4 },
            ],
          },
        },
      ]),
      opacity: 0.9,
      blend: 'multiply' as const,
    };

    const imgLayer = newRasterLayer('Photo', { x: 300, y: 230, width: 64, height: 64 }, { width: 8, height: 8 });
    const imgRgba = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < 64; i++) { imgRgba[i * 4] = 220; imgRgba[i * 4 + 1] = 60; imgRgba[i * 4 + 2] = 40; imgRgba[i * 4 + 3] = 255; }
    doc.layers = [kText, richBox, imgLayer];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 3,
      cropMarks: false,
      fontBytes: interFont,
      rasterRgba: (l) => (l.id === imgLayer.id ? { width: 8, height: 8, data: imgRgba } : null),
    });
    expect(res.preflight.ok).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-sep-'));
    try {
      const pdfPath = join(dir, res.filename);
      const outPrefix = join(dir, 'plate.tif');
      writeFileSync(pdfPath, res.pdf);

      // Ghostscript tiffsep writes plate(Cyan|Magenta|Yellow|Black).tif (255 = no ink, 0 = 100% ink).
      execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=tiffsep', '-r72', `-sOutputFile=${outPrefix}`, pdfPath]);
      // Poppler pdftoppm visual render smoke check.
      execFileSync('pdftoppm', ['-r', '72', '-png', '-singlefile', pdfPath, join(dir, 'preview')]);

      const readHalfMin = async (plateSuffix: string, half: 'top' | 'bottom') => {
        const { data, info } = await sharp(join(dir, `plate(${plateSuffix}).tif`)).greyscale().raw().toBuffer({ resolveWithObject: true });
        const yStart = half === 'top' ? 0 : Math.floor(info.height * 0.55);
        const yEnd = half === 'top' ? Math.floor(info.height * 0.45) : info.height;
        let minVal = 255;
        for (let y = yStart; y < yEnd; y++) {
          for (let x = 0; x < info.width; x++) {
            const v = data[(y * info.width + x) * info.channels];
            if (v < minVal) minVal = v;
          }
        }
        return minVal; // < 255 means ink is present on this plate
      };

      // Top half (K-only text): zero ink (255) on C, M, Y plates; ink (< 200) on Black plate!
      expect(await readHalfMin('Cyan', 'top')).toBe(255);
      expect(await readHalfMin('Magenta', 'top')).toBe(255);
      expect(await readHalfMin('Yellow', 'top')).toBe(255);
      expect(await readHalfMin('Black', 'top')).toBeLessThan(100);

      // Bottom half (4-ink rich black + gradient + CMYK image): ink on ALL FOUR plates!
      expect(await readHalfMin('Cyan', 'bottom')).toBeLessThan(200);
      expect(await readHalfMin('Magenta', 'bottom')).toBeLessThan(200);
      expect(await readHalfMin('Yellow', 'bottom')).toBeLessThan(200);
      expect(await readHalfMin('Black', 'bottom')).toBeLessThan(100);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports managed ICCBased mode and ADR 0030 designer.export.pdfx4 command', async () => {
    const doc = createDoc('Managed PDFX4', 320, 240, '#ffffff');
    doc.layers = [
      newVectorLayer('Swatch', [{ type: 'rect', x: 20, y: 20, w: 100, h: 100, radius: 0, fill: '#ff0000', stroke: null, strokeWidth: 0 }]),
    ];
    addDoc(sessionId(), doc);

    const res = await run({
      cmd: 'designer.export.pdfx4',
      on: { session: sessionId(), doc: doc.id },
      args: { color_mode: 'managed', bleed_mm: 3, crop_marks: true },
    }, { caller: 'agent' });

    expect(res.ok).toBe(true);
    const out = res.results[0] as { filename: string; preflight_filename: string; bytes: number; sha256: string; preflight: { ok: boolean } };
    expect(out.filename).toMatch(/\.pdf$/);
    expect(out.preflight_filename).toMatch(/\.preflight\.json$/);
    expect(out.bytes).toBeGreaterThan(500);
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(out.preflight.ok).toBe(true);
  });

  it('exports active Page 2 and multi-page PDF/X-4 (allPages) with per-page boxes, offsets, and ink verification (D76)', async () => {
    const base = createDoc('MultiPress', 400, 200, '#ffffff');
    const added = addPage(base, { name: 'Page 2', x: 500, y: 40, width: 300, height: 500, background: null });
    const p1Shape = {
      type: 'rect' as const, x: 20, y: 20, w: 120, h: 80, radius: 0,
      fill: '#00aeef', fillColor: { model: 'cmyk' as const, channels: [1, 0, 0, 0], profile: 'builtin:cmyk-fogra39' as const },
      stroke: null, strokeWidth: 0,
    };
    const p2Shape = {
      type: 'rect' as const, x: 540, y: 80, w: 120, h: 120, radius: 0,
      fill: '#1b1b19', fillColor: { model: 'cmyk' as const, channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' as const },
      stroke: null, strokeWidth: 0,
    };
    const p2Translucent = {
      ...newVectorLayer('P2 Soft', [{
        type: 'rect', x: 540, y: 240, w: 100, h: 80, radius: 0,
        fill: '#1b1b19', fillColor: { model: 'cmyk', channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' },
        stroke: null, strokeWidth: 0,
      }]),
      opacity: 0.75,
    };
    const doc = {
      ...added.doc,
      activePageId: added.page.id,
      layers: [newVectorLayer('Shapes', [p1Shape, p2Shape]), p2Translucent],
    };

    // 1. Default (activePageId = Page 2): 1 page sized to Page 2 (300×500 px = 225×375 pt) with K-only ink on Page 2.
    const single = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 3,
      cropMarks: false,
      fontBytes: interFont,
    });
    expect(single.preflight.ok).toBe(true);

    // 2. allPages: true -> 2 pages with distinct MediaBox/TrimBox dimensions.
    const multi = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 3,
      cropMarks: true,
      allPages: true,
      fontBytes: interFont,
    });
    expect(multi.preflight.ok).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-multi-'));
    try {
      const singlePath = join(dir, 'page2.pdf');
      const multiPath = join(dir, 'all.pdf');
      writeFileSync(singlePath, single.pdf);
      writeFileSync(multiPath, multi.pdf);

      const singleInfo = execFileSync('pdfinfo', ['-box', singlePath]).toString();
      expect(singleInfo).toMatch(/Pages:\s+1\b/);
      // TrimBox for 300×500 px at 72/96 pt/px = 225 × 375 pt (with ~8.5 pt bleed margin -> ~233.5 × 383.5)
      const trimMatch = /TrimBox:\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(singleInfo);
      expect(trimMatch).not.toBeNull();
      const trimW = Number(trimMatch![3]) - Number(trimMatch![1]);
      const trimH = Number(trimMatch![4]) - Number(trimMatch![2]);
      expect(Math.round(trimW)).toBe(225);
      expect(Math.round(trimH)).toBe(375);

      // Inkcov on Page 2: K > 0 and C = 0 (Page 1 cyan rect clipped out, Page 2 K-only shapes projected into view).
      const inkSingle = execFileSync('gs', ['-q', '-o', '-', '-sDEVICE=inkcov', singlePath]).toString();
      const inkM = /([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+CMYK OK/.exec(inkSingle);
      expect(inkM).not.toBeNull();
      expect(Number(inkM![1])).toBe(0);
      expect(Number(inkM![4])).toBeGreaterThan(0);

      // Multi-page PDF/X-4: 2 pages with distinct page sizes.
      const multiInfo = execFileSync('pdfinfo', ['-box', '-f', '1', '-l', '2', multiPath]).toString();
      expect(multiInfo).toMatch(/Pages:\s+2\b/);
      expect(multiInfo).toContain('Page    1 TrimBox:');
      expect(multiInfo).toContain('Page    2 TrimBox:');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // 3. ADR 0030 command with all_pages: true.
    addDoc(sessionId(), doc);
    const cmdRes = await run({
      cmd: 'designer.export.pdfx4',
      on: { session: sessionId(), doc: doc.id },
      args: { color_mode: 'managed', all_pages: true, bleed_mm: 3 },
    }, { caller: 'agent' });
    expect(cmdRes.ok).toBe(true);
    expect((cmdRes.results[0] as { preflight: { ok: boolean } }).preflight.ok).toBe(true);
  });
});
