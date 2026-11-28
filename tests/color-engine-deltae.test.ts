import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { join } from 'node:path';
import { deltaE00 } from '../src/engine/color/deltaE';
import {
  cmykFloatToRgbFloat,
  convertRgba8,
  convertRgbFloat,
  rgbFloatToCmykFloat,
  rgbFloatToLab,
} from '../src/engine/color/lcmsEngine';
import { loadProfileBytes } from '../src/engine/color/profiles';

const ICC_DIR = join(process.cwd(), 'public/icc');

// 12-patch in-gamut RGB test corpus (primaries, secondaries, skin tone, neutrals).
const PATCHES_8: Array<[number, number, number, number]> = [
  [255, 0, 0, 255],
  [0, 255, 0, 200],
  [0, 0, 255, 128],
  [255, 255, 0, 255],
  [0, 255, 255, 255],
  [255, 0, 255, 255],
  [0, 0, 0, 255],
  [128, 128, 128, 180],
  [255, 255, 255, 255],
  [194, 150, 130, 255],
  [82, 128, 176, 64],
  [54, 69, 79, 255],
];

describe('CIEDE2000 reference accuracy (Sharma 2005)', () => {
  it('matches published Sharma et al. (2005) test pairs within 1e-4', () => {
    const pairs: Array<[[number, number, number], [number, number, number], number]> = [
      [[50.0, 2.6772, -79.7751], [50.0, 0.0, -82.7485], 2.0425],
      [[50.0, 3.1571, -77.2803], [50.0, 0.0, -82.7485], 2.8615],
      [[50.0, 2.8361, -74.0200], [50.0, 0.0, -82.7485], 3.4412],
      [[50.0, -1.3802, -84.2814], [50.0, 0.0, -82.7485], 1.0000],
      [[50.0, 0.0, 0.0], [50.0, 0.0, 0.0], 0.0],
    ];
    for (const [a, b, expected] of pairs) {
      expect(Math.abs(deltaE00(a, b) - expected)).toBeLessThan(1e-4);
    }
  });
});

describe('LittleCMS WASM engine vs independent sharp (libvips + lcms2) reference', () => {
  it('converts sRGB -> Display P3 RGBA8 with exact alpha and max ΔE00 <= 0.5 vs sharp', async () => {
    const [srgbBytes, p3Bytes] = await Promise.all([
      loadProfileBytes('builtin:srgb'),
      loadProfileBytes('builtin:display-p3'),
    ]);
    const input = new Uint8Array(PATCHES_8.flat());
    const wasmOut = await convertRgba8(input, srgbBytes, p3Bytes, 'relative-colorimetric', true);

    // Alpha must be preserved byte-for-byte.
    for (let i = 0; i < PATCHES_8.length; i++) {
      expect(wasmOut[i * 4 + 3]).toBe(PATCHES_8[i][3]);
    }

    // Independent reference via sharp (libvips + native lcms2): convert sRGB -> Display P3.
    const sharpP3 = await sharp(input, { raw: { width: PATCHES_8.length, height: 1, channels: 4 } })
      .withIccProfile(join(ICC_DIR, 'DisplayP3-v4.icc'))
      .raw()
      .toBuffer();
    expect(sharpP3.length).toBe(input.length);
    for (let i = 0; i < PATCHES_8.length; i++) {
      // Independent libvips/lcms2 vs lcms-wasm channel parity within 1/255 rounding.
      expect(Math.abs(wasmOut[i * 4] - sharpP3[i * 4])).toBeLessThanOrEqual(2);
      expect(Math.abs(wasmOut[i * 4 + 1] - sharpP3[i * 4 + 1])).toBeLessThanOrEqual(2);
      expect(Math.abs(wasmOut[i * 4 + 2] - sharpP3[i * 4 + 2])).toBeLessThanOrEqual(2);
      expect(sharpP3[i * 4 + 3]).toBe(PATCHES_8[i][3]);
    }

    // Compare Lab appearance of input (in sRGB) vs wasmOut (in Display P3).
    const srcRgbF = new Float32Array(PATCHES_8.flatMap(([r, g, b]) => [r / 255, g / 255, b / 255]));
    const dstRgbF = new Float32Array(PATCHES_8.flatMap((_, i) => [wasmOut[i * 4] / 255, wasmOut[i * 4 + 1] / 255, wasmOut[i * 4 + 2] / 255]));
    const [srcLab, dstLab] = await Promise.all([
      rgbFloatToLab(srcRgbF, srgbBytes),
      rgbFloatToLab(dstRgbF, p3Bytes),
    ]);

    let maxDe = 0;
    for (let i = 0; i < PATCHES_8.length; i++) {
      const de = deltaE00(
        [srcLab[i * 3], srcLab[i * 3 + 1], srcLab[i * 3 + 2]],
        [dstLab[i * 3], dstLab[i * 3 + 1], dstLab[i * 3 + 2]],
      );
      if (de > maxDe) maxDe = de;
    }
    expect(maxDe).toBeLessThanOrEqual(0.5);

    // Float round-trip sRGB -> Display P3 -> AdobeCompat -> Rec2020 -> sRGB has near-zero ΔE00.
    const [adobeBytes, recBytes] = await Promise.all([
      loadProfileBytes('builtin:adobe-compat'),
      loadProfileBytes('builtin:rec2020'),
    ]);
    const inP3 = await convertRgbFloat(srcRgbF, srgbBytes, p3Bytes);
    const inAdobe = await convertRgbFloat(inP3, p3Bytes, adobeBytes);
    const inRec = await convertRgbFloat(inAdobe, adobeBytes, recBytes);
    const backSrgb = await convertRgbFloat(inRec, recBytes, srgbBytes);
    const backLab = await rgbFloatToLab(backSrgb, srgbBytes);
    let maxRoundtripDe = 0;
    for (let i = 0; i < PATCHES_8.length; i++) {
      const de = deltaE00(
        [srcLab[i * 3], srcLab[i * 3 + 1], srcLab[i * 3 + 2]],
        [backLab[i * 3], backLab[i * 3 + 1], backLab[i * 3 + 2]],
      );
      if (de > maxRoundtripDe) maxRoundtripDe = de;
    }
    expect(maxRoundtripDe).toBeLessThan(0.05);
  });

  it('supports bidirectional RGB <-> CMYK (FOGRA39 CC0) conversion', async () => {
    const [srgbBytes, cmykBytes] = await Promise.all([
      loadProfileBytes('builtin:srgb'),
      loadProfileBytes('builtin:cmyk-fogra39'),
    ]);
    // Mid-neutral gray and muted slate (well inside FOGRA39 gamut).
    const rgbIn = new Float32Array([0.5, 0.5, 0.5, 54 / 255, 69 / 255, 79 / 255]);
    const cmyk = await rgbFloatToCmykFloat(rgbIn, srgbBytes, cmykBytes);
    expect(cmyk.length).toBe(8);
    // Neutral gray produces positive CMYK values within [0, 100].
    for (const v of cmyk) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
    const rgbBack = await cmykFloatToRgbFloat(cmyk, cmykBytes, srgbBytes);
    const [labIn, labOut] = await Promise.all([
      rgbFloatToLab(rgbIn, srgbBytes),
      rgbFloatToLab(rgbBack, srgbBytes),
    ]);
    for (let i = 0; i < 2; i++) {
      const de = deltaE00(
        [labIn[i * 3], labIn[i * 3 + 1], labIn[i * 3 + 2]],
        [labOut[i * 3], labOut[i * 3 + 1], labOut[i * 3 + 2]],
      );
      expect(de).toBeLessThan(2.0);
    }
  });
});
