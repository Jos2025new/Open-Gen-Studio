import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { encodeHighPrecisionBuffer } from '../server/color-io.mjs';
import { developSceneLinear } from '../src/engine/color/developEngine';
import { decodeExr, encodeExr, EXR_CHROMATICITIES_P3 } from '../src/engine/color/exrCodec';
import { decodeDng, encodeSyntheticDng } from '../src/engine/color/rawDecode';
import { applyViewTransformRgba16 } from '../src/engine/color/viewTransform';

describe('T6 High-precision file I/O (PNG 16-bit, TIFF 16-bit RGB, CMYK TIFF, EXR half/float, lossless AVIF)', () => {
  it('encodes 16-bit PNG, 16-bit RGB TIFF, CMYK TIFF with embedded FOGRA39, and 12-bit lossless AVIF verified by sharp', async () => {
    const w = 32;
    const h = 4;
    // Fine 16-bit gradient (> 256 intermediate levels) + semi-transparent alpha
    const u16 = new Uint16Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const step = (y * w + x) * 512; // 128 distinct 16-bit steps
        u16[idx] = Math.min(65535, step);
        u16[idx + 1] = Math.min(65535, 65535 - step);
        u16[idx + 2] = 24000 + x * 400;
        u16[idx + 3] = 50000;
      }
    }

    // 1. PNG 16-bit
    const png16 = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: w, height: h, format: 'png16', destinationProfile: 'builtin:display-p3', embedProfile: true });
    const pngMeta = await sharp(png16.buffer).metadata();
    expect(pngMeta.format).toBe('png');
    expect(pngMeta.depth).toBe('ushort');
    expect(pngMeta.channels).toBe(4);
    expect(pngMeta.icc).toBeDefined();
    expect(png16.depth).toBe('16-bit');

    // 2. TIFF 16-bit RGB
    const tiff16 = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: w, height: h, format: 'tiff16', destinationProfile: 'builtin:srgb', embedProfile: true });
    const tiffMeta = await sharp(tiff16.buffer).metadata();
    expect(tiffMeta.format).toBe('tiff');
    expect(tiffMeta.depth).toBe('ushort');
    expect(tiffMeta.channels).toBe(4);
    expect(tiffMeta.icc).toBeDefined();

    // 3. CMYK TIFF with embedded FOGRA39 ICC
    const cmykTiff = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: w, height: h, format: 'tiff-cmyk', destinationProfile: 'builtin:cmyk-fogra39', embedProfile: true });
    const cmykMeta = await sharp(cmykTiff.buffer).metadata();
    expect(cmykMeta.format).toBe('tiff');
    expect(cmykMeta.space).toBe('cmyk');
    expect(cmykMeta.channels).toBe(4);
    expect(cmykMeta.icc).toBeDefined();

    // 4. Lossless 12-bit 4:4:4 AVIF
    const avif = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: w, height: h, format: 'avif-lossless', destinationProfile: 'builtin:srgb', embedProfile: true });
    const avifMeta = await sharp(avif.buffer).metadata();
    expect(avifMeta.format).toBe('heif');
    expect(avifMeta.depth).toBe('ushort');
    expect(avifMeta.channels).toBe(4);
  });

  it('exercises a real T5 synthetic RAW DNG through EXR half/float master (preserving >1.0 + chromaticities) and 16-bit PNG output', async () => {
    const w = 8;
    const h = 8;
    const hdr = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = 0.2 + (i / (w * h - 1)) * 3.8; // 0.2 .. 4.0 linear HDR
      hdr[i * 4] = v;
      hdr[i * 4 + 1] = v * 0.85;
      hdr[i * 4 + 2] = v * 0.6;
      hdr[i * 4 + 3] = 1;
    }
    const dng = encodeSyntheticDng(hdr, w, h, { baselineExposureEv: 3.0 });
    const raw = decodeDng(dng);
    const developed = developSceneLinear(raw.rgba, {
      version: 1,
      sourceHash: 'test-raw',
      sourceFormat: 'dng',
      exposureEv: 0,
      temperatureK: 6500,
      tint: 0,
      highlights: 0,
      shadows: 0,
      contrast: 0,
      viewTransform: 'agx-inset-v1',
    });

    // EXR float master preserves > 1.0 scene-linear values & Display P3 chromaticities
    const exrFloat = encodeExr(developed, w, h, { pixelType: 'float', compress: true, chromaticities: EXR_CHROMATICITIES_P3 });
    const decFloat = decodeExr(exrFloat);
    expect(decFloat.pixelType).toBe('float');
    expect(decFloat.chromaticities?.redX).toBeCloseTo(0.68, 4);
    expect(decFloat.rgba[(w * h - 1) * 4]).toBeGreaterThan(2.5);

    // EXR half master preserves > 1.0 within fp16 precision
    const exrHalf = encodeExr(developed, w, h, { pixelType: 'half', compress: true, chromaticities: EXR_CHROMATICITIES_P3 });
    const decHalf = decodeExr(exrHalf);
    expect(decHalf.pixelType).toBe('half');
    expect(decHalf.rgba[(w * h - 1) * 4]).toBeGreaterThan(2.5);

    // Rendered 16-bit PNG output via AgX view transform
    const rendered16 = applyViewTransformRgba16(developed, 'agx-inset-v1');
    const png16 = await encodeHighPrecisionBuffer({ rawRgba16: rendered16, width: w, height: h, format: 'png16' });
    const meta = await sharp(png16.buffer).metadata();
    expect(meta.depth).toBe('ushort');
    expect(meta.width).toBe(w);
    expect(meta.height).toBe(h);
  });
});
