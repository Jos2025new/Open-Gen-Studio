import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { injectPngPhys } from './pngPhys.mjs';

/* High-precision server-side image encoder (PNG 16-bit, TIFF 16-bit RGB, CMYK TIFF, lossless AVIF, WebP) (T6). */

const PREFIX = '/x/io/encode';
const MAX_BODY_BYTES = 512 * 1024 * 1024;
const VALID_TIFF_COMPRESSIONS = new Set(['none', 'lzw', 'deflate', 'jpeg']);

const PROFILE_FILES = {
  'builtin:srgb': 'public/icc/sRGB-v4.icc',
  'builtin:display-p3': 'public/icc/DisplayP3-v4.icc',
  'builtin:rec2020': 'public/icc/Rec2020-v4.icc',
  'builtin:adobe-compat': 'public/icc/AdobeCompat-v4.icc',
  'builtin:prophoto': 'public/icc/ProPhoto-v4.icc',
  'builtin:cmyk-fogra39': 'public/icc/ISOcoated_v2_300_mth.icc',
};

function resolveIccPath(root, profileId) {
  const rel = PROFILE_FILES[profileId];
  if (!rel) return null;
  const full = resolve(root, rel);
  return existsSync(full) ? full : null;
}

// Sharp's ICC operation converts pixels. For already encoded sRGB samples,
// attach the profile as PNG metadata and keep the original IDAT bytes.
function attachPngIcc(png, icc) {
  const nameAndMethod = Buffer.from('sRGB\0\0', 'ascii');
  const data = Buffer.concat([nameAndMethod, deflateSync(icc)]);
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length);
  chunk.write('iCCP', 4, 'ascii');
  data.copy(chunk, 8);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4);
  const endOfHeader = 8 + 12 + png.readUInt32BE(8);
  return Buffer.concat([png.subarray(0, endOfHeader), chunk, png.subarray(endOfHeader)]);
}

/**
 * Encodes raw RGBA16 (Uint16Array / Buffer) into PNG 16-bit, TIFF 16-bit RGB, CMYK TIFF, lossless AVIF, or WebP.
 * Returns { buffer, mime, ext, depth, colorSpace, embeddedProfile, capabilityNote, compression? }.
 */
export async function encodeHighPrecisionBuffer({
  rawRgba16,
  width,
  height,
  format,
  destinationProfile = 'builtin:srgb',
  embedProfile = true,
  dpi,
  compression = 'lzw',
  quality = 85,
  root = process.cwd(),
}) {
  if (!rawRgba16 || rawRgba16.byteLength !== width * height * 8) {
    throw new Error(`Expected RGBA16 buffer of ${width * height * 8} bytes.`);
  }
  if (dpi !== undefined && (typeof dpi !== 'number' || !Number.isFinite(dpi) || dpi < 1 || dpi > 2400)) {
    throw new Error('Invalid DPI (expected 1..2400).');
  }
  if (!VALID_TIFF_COMPRESSIONS.has(compression)) {
    throw new Error(`Unsupported TIFF compression: ${compression}`);
  }
  if (compression === 'jpeg' && (typeof quality !== 'number' || !Number.isFinite(quality) || quality < 1 || quality > 100)) {
    throw new Error('Invalid JPEG quality (expected 1..100).');
  }
  // Sharp infers raw input depth from the typed array, not raw.depth.
  // Copy an unaligned byte view before creating the 16-bit view.
  const bytes = rawRgba16.byteOffset % 2 === 0
    ? rawRgba16
    : Uint8Array.from(new Uint8Array(rawRgba16.buffer, rawRgba16.byteOffset, rawRgba16.byteLength));
  const samples = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);

  let pipeline = sharp(samples, {
    raw: { width, height, channels: 4 },
  });

  const iccPath = embedProfile ? resolveIccPath(root, destinationProfile) : null;

  if (format === 'png16') {
    pipeline = pipeline.pipelineColorspace('rgb16').toColorspace('rgb16');
    const attachSrgb = iccPath && destinationProfile === 'builtin:srgb';
    if (iccPath && !attachSrgb) pipeline = pipeline.withIccProfile(iccPath);
    const out = await pipeline.png({ compressionLevel: 6 }).toBuffer();
    const withIcc = attachSrgb ? attachPngIcc(out, await readFile(iccPath)) : out;
    const rawBuf = dpi !== undefined ? injectPngPhys(withIcc, dpi) : withIcc;
    const finalBuf = Buffer.isBuffer(rawBuf) ? rawBuf : Buffer.from(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
    return {
      buffer: finalBuf,
      mime: 'image/png',
      ext: 'png',
      depth: '16-bit',
      colorSpace: 'RGB',
      embeddedProfile: Boolean(iccPath),
      capabilityNote: '16-bit lossless RGBA PNG',
    };
  }

  const tiffDpiOpts = dpi !== undefined ? { xres: dpi / 25.4, yres: dpi / 25.4, resolutionUnit: 'inch' } : {};

  if (format === 'tiff16') {
    if (compression === 'jpeg') {
      throw new Error('JPEG compression is only supported for 8-bit CMYK TIFF, not 16-bit RGB TIFF.');
    }
    pipeline = pipeline.pipelineColorspace('rgb16').toColorspace('rgb16');
    if (iccPath) pipeline = pipeline.withIccProfile(iccPath);
    const out = await pipeline.tiff({ compression, ...tiffDpiOpts }).toBuffer();
    return {
      buffer: out,
      mime: 'image/tiff',
      ext: 'tiff',
      depth: '16-bit',
      colorSpace: 'RGB',
      embeddedProfile: Boolean(iccPath),
      compression,
      capabilityNote: `16-bit ${compression.toUpperCase()} RGBA TIFF`,
    };
  }

  if (format === 'tiff-cmyk') {
    const cmykIcc = resolveIccPath(root, destinationProfile === 'builtin:srgb' ? 'builtin:cmyk-fogra39' : destinationProfile)
      ?? resolveIccPath(root, 'builtin:cmyk-fogra39');
    pipeline = pipeline.removeAlpha().pipelineColorspace('rgb16').toColorspace('cmyk');
    if (embedProfile && cmykIcc) pipeline = pipeline.withIccProfile(cmykIcc);
    const out = await pipeline.tiff({
      compression,
      ...(compression === 'jpeg' ? { quality: Math.round(quality) } : {}),
      ...tiffDpiOpts,
    }).toBuffer();
    return {
      buffer: out,
      mime: 'image/tiff',
      ext: 'tiff',
      depth: '8-bit',
      colorSpace: 'CMYK',
      embeddedProfile: Boolean(embedProfile && cmykIcc),
      compression,
      capabilityNote: `CMYK ${compression.toUpperCase()} TIFF (alpha flattened${embedProfile && cmykIcc ? '; ICC FOGRA39 embedded' : ''})`,
    };
  }

  if (format === 'avif-lossless') {
    if (iccPath) pipeline = pipeline.withIccProfile(iccPath);
    const out = await pipeline.avif({ lossless: true, bitdepth: 12, chromaSubsampling: '4:4:4' }).toBuffer();
    return {
      buffer: out,
      mime: 'image/avif',
      ext: 'avif',
      depth: '12-bit',
      colorSpace: 'RGB',
      embeddedProfile: Boolean(iccPath),
      capabilityNote: '12-bit 4:4:4 lossless AVIF (libheif/aom)',
    };
  }

  if (format === 'webp') {
    if (iccPath) pipeline = pipeline.withIccProfile(iccPath);
    const out = await pipeline.webp({ lossless: true }).toBuffer();
    return {
      buffer: out,
      mime: 'image/webp',
      ext: 'webp',
      depth: '8-bit',
      colorSpace: 'RGB',
      embeddedProfile: Boolean(iccPath),
      capabilityNote: '8-bit lossless RGBA WebP',
    };
  }

  throw new Error(`Unsupported server high-precision format: ${format}`);
}

export function createColorIoMiddleware({ port, root = process.cwd() } = {}) {
  return async function colorIoMiddleware(req, res, next) {
    if (req.url?.split('?', 1)[0] !== PREFIX) return next();
    const localPort = port ?? req.socket.localPort;
    const names = port ? ['127.0.0.1'] : ['127.0.0.1', 'localhost', '[::1]'];
    const host = req.headers.host;
    const origin = `http://${host}`;
    const localPeer = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!localPeer || req.headersDistinct.host?.length !== 1 ||
        !names.some(name => host === `${name}:${localPort}`) || req.headers.origin !== origin) {
      res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, error: { code: 'forbidden', message: 'Expected loopback same-origin request.' } }));
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, error: { code: 'method', message: 'Expected POST.' } }));
      return;
    }
    try {
      const url = new URL(req.url, origin);
      const format = url.searchParams.get('format') || 'png16';
      const width = Number(url.searchParams.get('width'));
      const height = Number(url.searchParams.get('height'));
      const destinationProfile = url.searchParams.get('profile') || 'builtin:srgb';
      const embedProfile = url.searchParams.get('embed') !== '0';
      const dpiParam = url.searchParams.get('dpi');
      const dpi = dpiParam !== null && dpiParam !== '' ? Number(dpiParam) : undefined;
      const compression = url.searchParams.get('compression') || 'lzw';
      const qualityParam = url.searchParams.get('quality');
      const quality = qualityParam !== null && qualityParam !== '' ? Number(qualityParam) : 85;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 16384 || height > 16384) {
        throw new Error('Invalid image dimensions.');
      }
      const expectedBytes = width * height * 8;
      const contentLength = Number(req.headers['content-length']);
      if (expectedBytes > MAX_BODY_BYTES || (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES)) {
        req.resume();
        res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: { code: 'too_large', message: 'Payload exceeds 512 MiB.' } }));
        return;
      }
      if (dpi !== undefined && (!Number.isFinite(dpi) || dpi < 1 || dpi > 2400)) {
        throw new Error('Invalid DPI (expected 1..2400).');
      }
      if (!VALID_TIFF_COMPRESSIONS.has(compression)) {
        throw new Error(`Unsupported TIFF compression: ${compression}`);
      }
      if (format === 'tiff-cmyk' && compression === 'jpeg' && (!Number.isFinite(quality) || quality < 1 || quality > 100)) {
        throw new Error('Invalid JPEG quality (expected 1..100).');
      }
      const rawRgba16 = Buffer.allocUnsafe(expectedBytes);
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        if (size + chunk.length > MAX_BODY_BYTES) {
          req.resume();
          res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: { code: 'too_large', message: 'Payload exceeds 512 MiB.' } }));
          return;
        }
        if (size + chunk.length <= expectedBytes) {
          chunk.copy(rawRgba16, size);
        }
        size += chunk.length;
      }
      if (size !== expectedBytes) {
        throw new Error(`Expected RGBA16 buffer of ${expectedBytes} bytes.`);
      }
      const encoded = await encodeHighPrecisionBuffer({
        rawRgba16,
        width,
        height,
        format,
        destinationProfile,
        embedProfile,
        dpi,
        compression,
        quality,
        root,
      });
      res.writeHead(200, {
        'Content-Type': encoded.mime,
        'Content-Length': String(encoded.buffer.byteLength),
        'X-OGS-Depth': encoded.depth,
        'X-OGS-Colorspace': encoded.colorSpace,
        'X-OGS-Embedded-Profile': encoded.embeddedProfile ? '1' : '0',
        ...(encoded.compression ? { 'X-OGS-Compression': encoded.compression } : {}),
        'Cache-Control': 'no-store',
      });
      res.end(encoded.buffer);
    } catch (error) {
      if (!res.headersSent) {
        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: { code: 'encode_failed', message: error instanceof Error ? error.message : 'Encode failed.' } }));
      }
    }
  };
}

export const localColorIo = {
  name: 'local-color-io',
  configureServer(server) { server.middlewares.use(createColorIoMiddleware()); },
  configurePreviewServer(server) { server.middlewares.use(createColorIoMiddleware()); },
};
