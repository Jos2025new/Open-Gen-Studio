import sharp from 'sharp';
import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createColorIoMiddleware, encodeHighPrecisionBuffer } from '../server/color-io.mjs';
import { injectPngPhys, readPngPhysDpi } from '../server/pngPhys.mjs';
import { developSceneLinear } from '../src/engine/color/developEngine';
import { decodeExr, encodeExr, EXR_CHROMATICITIES_P3 } from '../src/engine/color/exrCodec';
import { decodeDng, encodeSyntheticDng } from '../src/engine/color/rawDecode';
import { applyViewTransformRgba16 } from '../src/engine/color/viewTransform';

describe('T6 High-precision file I/O (PNG 16-bit, TIFF 16-bit RGB, CMYK TIFF, EXR half/float, lossless AVIF)', () => {
  it('embeds sRGB in PNG16 without changing the encoded samples', async () => {
    const rawRgba16 = new Uint16Array([4112, 10794, 17219, 65535]);
    const input = { rawRgba16, width: 1, height: 1, format: 'png16' as const };
    const untagged = await encodeHighPrecisionBuffer({ ...input, embedProfile: false });
    const tagged = await encodeHighPrecisionBuffer({ ...input, embedProfile: true });
    const metadata = await sharp(tagged.buffer).metadata();
    expect(tagged.embeddedProfile).toBe(true);
    expect(metadata.icc?.length).toBeGreaterThan(0);
    const png = tagged.buffer;
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const offset = 8 + 12 + view.getUint32(8);
    expect(new TextDecoder().decode(png.subarray(offset + 4, offset + 8))).toBe('iCCP');
    const end = offset + 12 + view.getUint32(offset);
    expect(png.subarray(0, offset)).toEqual(untagged.buffer.subarray(0, offset));
    expect(png.subarray(end)).toEqual(untagged.buffer.subarray(offset));
  });

  it('preserves every RGBA16 channel for typed and HTTP inputs', async () => {
    const pixels = new Uint16Array([65535, 0, 0, 65535, 0, 65535, 0, 65535]);
    const expected = Array.from(pixels);
    const samples = async (image: Uint8Array) => {
      const decoded = await sharp(image).pipelineColorspace('rgb16').toColorspace('rgb16').raw({ depth: 'ushort' }).toBuffer();
      return Array.from(new Uint16Array(decoded.buffer, decoded.byteOffset, decoded.byteLength / 2));
    };
    const encoded = await encodeHighPrecisionBuffer({ rawRgba16: pixels, width: 2, height: 1, format: 'png16', embedProfile: false });
    expect(await samples(encoded.buffer)).toEqual(expected);

    let middleware: ReturnType<typeof createColorIoMiddleware>;
    const server = createServer((req, res) => { void middleware(req, res, () => { res.statusCode = 404; res.end(); }); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP address');
      middleware = createColorIoMiddleware({ port: address.port });
      const origin = `http://127.0.0.1:${address.port}`;
      const response = await fetch(`${origin}/x/io/encode?width=2&height=1&format=png16&embed=0`, {
        method: 'POST', headers: { origin }, body: pixels.buffer,
      });
      expect(response.status).toBe(200);
      expect(await samples(new Uint8Array(await response.arrayBuffer()))).toEqual(expected);
    } finally {
      await new Promise<void>(resolve => server.close(resolve));
    }
  });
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

  it('injects and replaces PNG pHYs DPI metadata cleanly and ignores invalid inputs', async () => {
    const rawRgba16 = new Uint16Array([65535, 0, 0, 65535]);
    const base = await encodeHighPrecisionBuffer({ rawRgba16, width: 1, height: 1, format: 'png16', embedProfile: true, dpi: 150 });
    expect(Math.round(readPngPhysDpi(base.buffer) ?? 0)).toBe(150);
    expect((await sharp(base.buffer).metadata()).density).toBe(150);

    const replaced = injectPngPhys(base.buffer, 300);
    expect(Math.round(readPngPhysDpi(replaced) ?? 0)).toBe(300);
    const meta300 = await sharp(replaced).metadata();
    expect(meta300.density).toBe(300);
    expect(meta300.icc?.length).toBeGreaterThan(0);

    const notPng = new Uint8Array([1, 2, 3, 4]);
    expect(injectPngPhys(notPng, 300)).toBe(notPng);
    expect(injectPngPhys(base.buffer, 0)).toBe(base.buffer);
    expect(injectPngPhys(base.buffer, NaN)).toBe(base.buffer);
  });

  it('encodes TIFF16 & TIFF-CMYK with compression + xres/yres DPI and rejects JPEG on TIFF16', async () => {
    const u16 = new Uint16Array(4 * 4 * 4).fill(32768);
    for (const compression of ['none', 'lzw', 'deflate'] as const) {
      const t16 = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff16', dpi: 300, compression });
      const meta = await sharp(t16.buffer).metadata();
      expect(meta.depth).toBe('ushort');
      expect(meta.channels).toBe(4);
      expect(meta.density).toBe(300);
      expect(t16.compression).toBe(compression);
    }
    await expect(
      encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff16', compression: 'jpeg' }),
    ).rejects.toThrow(/8-bit CMYK TIFF/);

    const cmykJpeg = await encodeHighPrecisionBuffer({
      rawRgba16: u16, width: 4, height: 4, format: 'tiff-cmyk', dpi: 300, compression: 'jpeg', quality: 80,
    });
    const cmykMeta = await sharp(cmykJpeg.buffer).metadata();
    expect(cmykMeta.space).toBe('cmyk');
    expect(cmykMeta.channels).toBe(4);
    expect(cmykMeta.icc).toBeDefined();
    expect(cmykMeta.density).toBe(300);
    expect(cmykJpeg.compression).toBe('jpeg');

    let middleware: ReturnType<typeof createColorIoMiddleware>;
    const server = createServer((req, res) => { void middleware(req, res, () => { res.statusCode = 404; res.end(); }); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP address');
      middleware = createColorIoMiddleware({ port: address.port });
      const origin = `http://127.0.0.1:${address.port}`;
      const okRes = await fetch(`${origin}/x/io/encode?width=4&height=4&format=tiff16&dpi=300&compression=deflate`, {
        method: 'POST', headers: { origin }, body: u16.buffer,
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('x-ogs-compression')).toBe('deflate');
      const badRes = await fetch(`${origin}/x/io/encode?width=4&height=4&format=tiff16&compression=jpeg`, {
        method: 'POST', headers: { origin }, body: u16.buffer,
      });
      expect(badRes.status).toBe(400);
    } finally {
      await new Promise<void>(resolve => server.close(resolve));
    }
  });
});
