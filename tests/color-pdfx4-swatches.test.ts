import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { exportDocToPdfX4, type PdfX4ColorMode } from '../src/engine/color/pdfx4';

const interFont = new Uint8Array(
  readFileSync(join(process.cwd(), 'node_modules/@fontsource/inter/files/inter-latin-400-normal.woff')),
);

const SWATCHES: Array<{ name: string; hex: string; check: (r: number, g: number, b: number) => void }> = [
  { name: 'red', hex: '#FF0000', check: (r, g, b) => { expect(r).toBeGreaterThan(170); expect(g).toBeLessThan(80); expect(b).toBeLessThan(80); } },
  { name: 'green', hex: '#00FF00', check: (r, g, b) => { expect(g).toBeGreaterThan(140); expect(r).toBeLessThan(110); expect(b).toBeLessThan(110); } },
  { name: 'blue', hex: '#0000FF', check: (r, g, b) => { expect(b).toBeGreaterThan(130); expect(r).toBeLessThan(90); expect(g).toBeLessThan(90); } },
  { name: 'cyan', hex: '#00FFFF', check: (r, g, b) => { expect(g).toBeGreaterThan(180); expect(b).toBeGreaterThan(180); expect(g - r).toBeGreaterThan(45); expect(b - r).toBeGreaterThan(40); } },
  { name: 'magenta', hex: '#FF00FF', check: (r, g, b) => { expect(r).toBeGreaterThan(150); expect(b).toBeGreaterThan(110); expect(g).toBeLessThan(100); } },
  { name: 'yellow', hex: '#FFFF00', check: (r, g, b) => { expect(r).toBeGreaterThan(190); expect(g).toBeGreaterThan(180); expect(b).toBeLessThan(70); } },
];

const NEUTRALS = ['#000000', '#2b2b2b', '#555555', '#808080', '#aaaaaa', '#d5d5d5', '#ffffff'];

async function renderAndSample(mode: PdfX4ColorMode) {
  const doc = createDoc(`Swatches ${mode}`, 720, 260, '#ffffff');
  const swatchShapes = SWATCHES.map((s, i) => ({
    type: 'rect' as const, x: 30 + i * 110, y: 20, w: 100, h: 100, radius: 0,
    fill: s.hex, stroke: null, strokeWidth: 0,
  }));
  const neutralShapes = NEUTRALS.map((hex, i) => ({
    type: 'rect' as const, x: 30 + i * 94, y: 140, w: 90, h: 90, radius: 0,
    fill: hex, stroke: null, strokeWidth: 0,
  }));
  doc.layers = [newVectorLayer('Swatches', swatchShapes), newVectorLayer('Neutrals', neutralShapes)];

  const res = await exportDocToPdfX4(doc, {
    colorMode: mode,
    destinationProfile: 'builtin:cmyk-fogra39',
    bleedMm: 0,
    cropMarks: false,
    fontBytes: interFont,
  });
  expect(res.preflight.ok).toBe(true);

  const dir = mkdtempSync(join(tmpdir(), `ogs-pdfx4-swatches-${mode}-`));
  try {
    const pdfPath = join(dir, res.filename);
    const pngBase = join(dir, 'render');
    writeFileSync(pdfPath, res.pdf);
    execFileSync('pdftoppm', ['-r', '96', '-png', '-singlefile', pdfPath, pngBase]);
    const { data, info } = await sharp(`${pngBase}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });

    const sampleAt = (x: number, y: number): [number, number, number] => {
      const cx = Math.min(info.width - 1, Math.max(0, Math.round((x / doc.width) * info.width)));
      const cy = Math.min(info.height - 1, Math.max(0, Math.round((y / doc.height) * info.height)));
      const idx = (cy * info.width + cx) * info.channels;
      return [data[idx], data[idx + 1], data[idx + 2]];
    };

    return {
      swatches: SWATCHES.map((s, i) => ({ ...s, rgb: sampleAt(30 + i * 110 + 50, 70) })),
      neutrals: NEUTRALS.map((hex, i) => ({ hex, rgb: sampleAt(30 + i * 94 + 45, 185) })),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('PDF/X-4 rendered swatch and neutral wedge accuracy (pdftoppm + sharp)', () => {
  for (const mode of ['cmyk', 'managed'] as const) {
    it(`renders all 6 RGB+CMY swatches and neutral wedge accurately in ${mode} mode`, async () => {
      const { swatches, neutrals } = await renderAndSample(mode);
      for (const s of swatches) {
        const [r, g, b] = s.rgb;
        try {
          s.check(r, g, b);
        } catch (err) {
          throw new Error(`[${mode}] swatch ${s.name} (${s.hex}) rendered as rgb(${r},${g},${b}): ${(err as Error).message}`);
        }
      }
      // Neutral wedge must stay achromatic (max channel spread <= 25) and increase monotonically in luminance.
      let prevLum = -1;
      for (const n of neutrals) {
        const [r, g, b] = n.rgb;
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        expect(spread, `[${mode}] neutral ${n.hex} rendered tinted as rgb(${r},${g},${b})`).toBeLessThanOrEqual(25);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        expect(lum, `[${mode}] neutral ${n.hex} not monotonic (${lum.toFixed(1)} vs prev ${prevLum.toFixed(1)})`).toBeGreaterThanOrEqual(prevLum - 2);
        prevLum = lum;
      }
    });
  }

  it('honors #RRGGBBAA, #RGBA alpha and CSS rgb() colors instead of dropping alpha or falling back to black', async () => {
    const doc = createDoc('CSS Color Edge Cases', 440, 120, '#ffffff');
    doc.layers = [
      newVectorLayer('Cases', [
        { type: 'rect', x: 10, y: 10, w: 90, h: 100, radius: 0, fill: '#ff000000', stroke: null, strokeWidth: 0 },
        { type: 'rect', x: 110, y: 10, w: 90, h: 100, radius: 0, fill: '#ff000080', stroke: null, strokeWidth: 0 },
        { type: 'rect', x: 210, y: 10, w: 90, h: 100, radius: 0, fill: '#f008', stroke: null, strokeWidth: 0 },
        { type: 'rect', x: 310, y: 10, w: 90, h: 100, radius: 0, fill: 'rgb(0, 255, 0)', stroke: null, strokeWidth: 0 },
      ]),
    ];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'cmyk',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 0,
      cropMarks: false,
      fontBytes: interFont,
    });
    expect(res.preflight.ok).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-css-'));
    try {
      const pdfPath = join(dir, res.filename);
      const pngBase = join(dir, 'render');
      writeFileSync(pdfPath, res.pdf);
      execFileSync('pdftoppm', ['-r', '96', '-png', '-singlefile', pdfPath, pngBase]);
      const { data, info } = await sharp(`${pngBase}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const sampleAt = (x: number, y: number): [number, number, number] => {
        const cx = Math.min(info.width - 1, Math.max(0, Math.round((x / doc.width) * info.width)));
        const cy = Math.min(info.height - 1, Math.max(0, Math.round((y / doc.height) * info.height)));
        const idx = (cy * info.width + cx) * info.channels;
        return [data[idx], data[idx + 1], data[idx + 2]];
      };

      const [tr, tg, tb] = sampleAt(55, 60); // #ff000000 -> white background
      expect(tr).toBeGreaterThan(245);
      expect(tg).toBeGreaterThan(245);
      expect(tb).toBeGreaterThan(245);

      const [hr, hg, hb] = sampleAt(155, 60); // #ff000080 -> 50% red over white (pink)
      expect(hr).toBeGreaterThan(200);
      expect(hg).toBeGreaterThan(95);
      expect(hb).toBeGreaterThan(95);
      expect(hr - hg).toBeGreaterThan(60);

      const [sr, sg, sb] = sampleAt(255, 60); // #f008 -> ~53% red over white (pink)
      expect(sr).toBeGreaterThan(200);
      expect(sg).toBeGreaterThan(90);
      expect(sb).toBeGreaterThan(90);
      expect(sr - sg).toBeGreaterThan(60);

      const [gr, gg, gb] = sampleAt(355, 60); // rgb(0, 255, 0) -> green, not black
      expect(gg).toBeGreaterThan(140);
      expect(gr).toBeLessThan(110);
      expect(gb).toBeLessThan(110);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles transparent, percentage rgb(), translucent backgrounds, and isolates gradient clip/alpha from strokes', async () => {
    const doc = createDoc('Gradient + Transparent Cases', 360, 120, 'transparent');
    doc.layers = [
      newVectorLayer('Cases', [
        // Transparent rect should remain white page background (not black).
        { type: 'rect', x: 10, y: 10, w: 80, h: 100, radius: 0, fill: 'transparent', stroke: null, strokeWidth: 0 },
        // Percentage rgb(100%, 0%, 0%) should render red (not black).
        { type: 'rect', x: 100, y: 10, w: 80, h: 100, radius: 0, fill: 'rgb(100%, 0%, 0%)', stroke: null, strokeWidth: 0 },
        // Translucent gradient + opaque green stroke: outer stroke must not be clipped and must stay opaque green.
        {
          type: 'rect', x: 200, y: 20, w: 80, h: 80, radius: 0,
          fill: null, stroke: '#00ff00', strokeWidth: 20,
          fillGradient: {
            kind: 'linear', x1: 200, y1: 20, x2: 280, y2: 100,
            stops: [{ offset: 0, color: '#ff0000', alpha: 0.5 }, { offset: 1, color: '#0000ff', alpha: 0.5 }],
          },
        },
        // Gradient with #ff000000 stop alpha should remain transparent (white page).
        {
          type: 'rect', x: 300, y: 10, w: 50, h: 100, radius: 0,
          fill: null, stroke: null, strokeWidth: 0,
          fillGradient: {
            kind: 'linear', x1: 300, y1: 10, x2: 350, y2: 110,
            stops: [{ offset: 0, color: '#ff000000', alpha: 1 }, { offset: 1, color: '#ff000000', alpha: 1 }],
          },
        },
      ]),
    ];

    const res = await exportDocToPdfX4(doc, {
      colorMode: 'managed',
      destinationProfile: 'builtin:cmyk-fogra39',
      bleedMm: 0,
      cropMarks: false,
      fontBytes: interFont,
    });
    expect(res.preflight.ok).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdfx4-grad-'));
    try {
      const pdfPath = join(dir, res.filename);
      const gsPng = join(dir, 'gs.png');
      writeFileSync(pdfPath, res.pdf);
      execFileSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=png16m', '-r96', `-sOutputFile=${gsPng}`, pdfPath]);
      const { data, info } = await sharp(gsPng).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const sampleAt = (x: number, y: number): [number, number, number] => {
        const cx = Math.min(info.width - 1, Math.max(0, Math.round((x / doc.width) * info.width)));
        const cy = Math.min(info.height - 1, Math.max(0, Math.round((y / doc.height) * info.height)));
        const idx = (cy * info.width + cx) * info.channels;
        return [data[idx], data[idx + 1], data[idx + 2]];
      };

      // Transparent fill + transparent doc.background -> white paper.
      expect(sampleAt(50, 60)).toEqual([255, 255, 255]);
      // rgb(100%, 0%, 0%) -> pure red in managed mode.
      const [rr, rg, rb] = sampleAt(140, 60);
      expect(rr).toBeGreaterThan(220);
      expect(rg).toBeLessThan(30);
      expect(rb).toBeLessThan(30);
      // Outer edge of stroke (x=194, y=60) and inner edge of stroke (x=205, y=60) -> opaque green (not clipped, no 50% alpha leak).
      const [or, og, ob] = sampleAt(194, 60);
      expect(og).toBeGreaterThan(220);
      expect(or).toBeLessThan(30);
      expect(ob).toBeLessThan(30);
      const [ir, ig, ib] = sampleAt(205, 60);
      expect(ig).toBeGreaterThan(220);
      expect(ir).toBeLessThan(30);
      expect(ib).toBeLessThan(30);
      // Gradient with #ff000000 stops -> white paper.
      expect(sampleAt(325, 60)).toEqual([255, 255, 255]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
