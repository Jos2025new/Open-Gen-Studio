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
});
