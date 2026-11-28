import { unzlibSync, zlibSync } from 'fflate';

/* Pure-TS OpenEXR 2.0 scanline codec (HALF fp16 & FLOAT fp32 RGBA, NO_COMPRESSION / ZIP, chromaticities) (T5/T6). */

const EXR_MAGIC = 20000630;
const EXR_VERSION_SCANLINE = 2;

export interface ExrChromaticities {
  redX: number; redY: number;
  greenX: number; greenY: number;
  blueX: number; blueY: number;
  whiteX: number; whiteY: number;
}

export const EXR_CHROMATICITIES_SRGB: ExrChromaticities = {
  redX: 0.64, redY: 0.33,
  greenX: 0.30, greenY: 0.60,
  blueX: 0.15, blueY: 0.06,
  whiteX: 0.3127, whiteY: 0.3290,
};

export const EXR_CHROMATICITIES_P3: ExrChromaticities = {
  redX: 0.68, redY: 0.32,
  greenX: 0.265, greenY: 0.69,
  blueX: 0.15, blueY: 0.06,
  whiteX: 0.3127, whiteY: 0.3290,
};

export const EXR_CHROMATICITIES_REC2020: ExrChromaticities = {
  redX: 0.708, redY: 0.292,
  greenX: 0.17, greenY: 0.797,
  blueX: 0.131, blueY: 0.046,
  whiteX: 0.3127, whiteY: 0.3290,
};

export interface ExrImage {
  width: number;
  height: number;
  pixelType: 'half' | 'float';
  /** Interleaved scene-linear Float32 RGBA (preserves HDR values > 1.0). */
  rgba: Float32Array;
  chromaticities?: ExrChromaticities;
}

const f32Buf = new Float32Array(1);
const u32Buf = new Uint32Array(f32Buf.buffer);

/** IEEE 754 float32 -> binary16 (HALF). */
function float32ToHalf(val: number): number {
  f32Buf[0] = val;
  const x = u32Buf[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  let mant = x & 0x007fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x00800000) >>> (1 - exp);
    return sign | ((mant + 0x00001000) >>> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x00001000) >>> 13);
}

/** IEEE 754 binary16 (HALF) -> float32. */
function halfToFloat32(h: number): number {
  const sign = (h & 0x8000) << 16;
  let exp = (h >>> 10) & 0x1f;
  let mant = h & 0x03ff;
  if (exp === 0) {
    if (mant === 0) {
      u32Buf[0] = sign;
      return f32Buf[0];
    }
    while ((mant & 0x0400) === 0) { mant <<= 1; exp--; }
    exp++;
    mant &= ~0x0400;
  } else if (exp === 31) {
    u32Buf[0] = sign | 0x7f800000 | (mant << 13);
    return f32Buf[0];
  }
  u32Buf[0] = sign | ((exp + (127 - 15)) << 23) | (mant << 13);
  return f32Buf[0];
}

function writeCString(out: number[], s: string) {
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
  out.push(0);
}

function writeU32LE(out: number[], v: number) {
  out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
}

function writeI32LE(out: number[], v: number) {
  writeU32LE(out, v | 0);
}

function writeF32LE(out: number[], v: number) {
  f32Buf[0] = v;
  writeU32LE(out, u32Buf[0]);
}

function writeAttr(out: number[], name: string, type: string, payload: number[]) {
  writeCString(out, name);
  writeCString(out, type);
  writeI32LE(out, payload.length);
  for (let i = 0; i < payload.length; i++) out.push(payload[i]);
}

/** Encodes scene-linear Float32 RGBA as a valid OpenEXR 2.0 scanline file (HALF or FLOAT, optional chromaticities). */
export function encodeExr(
  rgba: Float32Array,
  width: number,
  height: number,
  opts: { pixelType?: 'half' | 'float'; compress?: boolean; chromaticities?: ExrChromaticities } = {},
): Uint8Array {
  const pixelType = opts.pixelType ?? 'half';
  const pTypeCode = pixelType === 'float' ? 2 : 1; // 1 = HALF, 2 = FLOAT
  const bytesPerSample = pixelType === 'float' ? 4 : 2;
  const compress = opts.compress ?? false;
  const compressionCode = compress ? 2 : 0; // 0 = NONE, 2 = ZIPS (1 scanline)

  const header: number[] = [];
  writeU32LE(header, EXR_MAGIC);
  writeU32LE(header, EXR_VERSION_SCANLINE);

  // channels attribute (alphabetical order required by EXR spec: A, B, G, R)
  const chPayload: number[] = [];
  for (const ch of ['A', 'B', 'G', 'R']) {
    writeCString(chPayload, ch);
    writeI32LE(chPayload, pTypeCode);
    chPayload.push(0, 0, 0, 0); // pLinear=0 + 3 reserved bytes
    writeI32LE(chPayload, 1); // xSampling
    writeI32LE(chPayload, 1); // ySampling
  }
  chPayload.push(0); // end of channel list
  writeAttr(header, 'channels', 'chlist', chPayload);

  writeAttr(header, 'compression', 'compression', [compressionCode]);

  const box: number[] = [];
  writeI32LE(box, 0); writeI32LE(box, 0); writeI32LE(box, width - 1); writeI32LE(box, height - 1);
  writeAttr(header, 'dataWindow', 'box2i', box);
  writeAttr(header, 'displayWindow', 'box2i', box);
  writeAttr(header, 'lineOrder', 'lineOrder', [0]); // INCREASING_Y

  const aspect: number[] = [];
  writeF32LE(aspect, 1.0);
  writeAttr(header, 'pixelAspectRatio', 'float', aspect);

  const center: number[] = [];
  writeF32LE(center, 0); writeF32LE(center, 0);
  writeAttr(header, 'screenWindowCenter', 'v2f', center);

  const sWidth: number[] = [];
  writeF32LE(sWidth, 1.0);
  writeAttr(header, 'screenWindowWidth', 'float', sWidth);

  if (opts.chromaticities) {
    const c = opts.chromaticities;
    const cp: number[] = [];
    for (const v of [c.redX, c.redY, c.greenX, c.greenY, c.blueX, c.blueY, c.whiteX, c.whiteY]) writeF32LE(cp, v);
    writeAttr(header, 'chromaticities', 'chromaticities', cp);
  }
  header.push(0); // end of header

  // Encode each scanline (channel order A, B, G, R)
  const lineRawSize = width * 4 * bytesPerSample;
  const encodedLines: Uint8Array[] = [];
  const rawLine = new Uint8Array(lineRawSize);
  const rawView = new DataView(rawLine.buffer);

  for (let y = 0; y < height; y++) {
    const rowBase = y * width * 4;
    const chOrder = [3, 2, 1, 0]; // A, B, G, R
    for (let cIdx = 0; cIdx < 4; cIdx++) {
      const srcOff = chOrder[cIdx];
      const dstBase = cIdx * width * bytesPerSample;
      for (let x = 0; x < width; x++) {
        const val = rgba[rowBase + x * 4 + srcOff];
        if (pixelType === 'float') {
          rawView.setFloat32(dstBase + x * 4, val, true);
        } else {
          rawView.setUint16(dstBase + x * 2, float32ToHalf(val), true);
        }
      }
    }
    if (compress) {
      // EXR ZIP predictor + reorder
      const reordered = new Uint8Array(lineRawSize);
      const half = (lineRawSize + 1) >> 1;
      for (let i = 0; i < lineRawSize; i++) {
        const dest = (i & 1) === 0 ? (i >> 1) : half + (i >> 1);
        reordered[dest] = rawLine[i];
      }
      for (let i = lineRawSize - 1; i > 0; i--) {
        reordered[i] = (reordered[i] - reordered[i - 1] + 128) & 0xff;
      }
      const zipped = zlibSync(reordered);
      encodedLines.push(zipped.length < lineRawSize ? zipped : rawLine.slice());
    } else {
      encodedLines.push(rawLine.slice());
    }
  }

  const offsetTableSize = height * 8;
  let dataSize = 0;
  for (const l of encodedLines) dataSize += 8 + l.length;

  const out = new Uint8Array(header.length + offsetTableSize + dataSize);
  out.set(header, 0);
  const view = new DataView(out.buffer);
  let cursor = header.length + offsetTableSize;
  for (let y = 0; y < height; y++) {
    const offPos = header.length + y * 8;
    view.setUint32(offPos, cursor >>> 0, true);
    view.setUint32(offPos + 4, Math.floor(cursor / 0x100000000), true);
    const line = encodedLines[y];
    view.setInt32(cursor, y, true);
    view.setInt32(cursor + 4, line.length, true);
    out.set(line, cursor + 8);
    cursor += 8 + line.length;
  }
  return out;
}

function readCString(bytes: Uint8Array, pos: { i: number }): string {
  let s = '';
  while (pos.i < bytes.length && bytes[pos.i] !== 0) s += String.fromCharCode(bytes[pos.i++]);
  pos.i++; // skip NUL
  return s;
}

/** Decodes an OpenEXR 2.0 scanline file (NONE or ZIPS/ZIP compression, HALF or FLOAT channels) to Float32 RGBA. */
export function decodeExr(bytes: Uint8Array): ExrImage {
  if (bytes.length < 32) throw new Error('EXR buffer too small.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== EXR_MAGIC) throw new Error('Invalid OpenEXR magic header.');

  const pos = { i: 8 };
  const channels: Array<{ name: string; type: number }> = [];
  let compression = 0;
  let width = 0;
  let height = 0;
  let minY = 0;
  let chromaticities: ExrChromaticities | undefined;

  while (pos.i < bytes.length && bytes[pos.i] !== 0) {
    const name = readCString(bytes, pos);
    readCString(bytes, pos); // attr type
    const size = view.getInt32(pos.i, true);
    pos.i += 4;
    const end = pos.i + size;
    if (name === 'channels') {
      const cp = { i: pos.i };
      while (cp.i < end && bytes[cp.i] !== 0) {
        const chName = readCString(bytes, cp);
        const chType = view.getInt32(cp.i, true);
        cp.i += 16;
        channels.push({ name: chName, type: chType });
      }
    } else if (name === 'compression') {
      compression = bytes[pos.i];
    } else if (name === 'dataWindow' && size === 16) {
      const minX = view.getInt32(pos.i, true);
      minY = view.getInt32(pos.i + 4, true);
      const maxX = view.getInt32(pos.i + 8, true);
      const maxY = view.getInt32(pos.i + 12, true);
      width = maxX - minX + 1;
      height = maxY - minY + 1;
    } else if (name === 'chromaticities' && size === 32) {
      chromaticities = {
        redX: view.getFloat32(pos.i, true),
        redY: view.getFloat32(pos.i + 4, true),
        greenX: view.getFloat32(pos.i + 8, true),
        greenY: view.getFloat32(pos.i + 12, true),
        blueX: view.getFloat32(pos.i + 16, true),
        blueY: view.getFloat32(pos.i + 20, true),
        whiteX: view.getFloat32(pos.i + 24, true),
        whiteY: view.getFloat32(pos.i + 28, true),
      };
    }
    pos.i = end;
  }
  pos.i++; // skip header terminator NUL

  if (width <= 0 || height <= 0 || channels.length === 0) throw new Error('Incomplete EXR header.');
  if (compression !== 0 && compression !== 2 && compression !== 3) {
    throw new Error(`Unsupported EXR compression mode ${compression}.`);
  }

  const linesPerBlock = compression === 3 ? 16 : 1;
  const numBlocks = Math.ceil(height / linesPerBlock);
  const offsets: number[] = [];
  for (let b = 0; b < numBlocks; b++) {
    offsets.push(view.getUint32(pos.i, true));
    pos.i += 8;
  }

  const rgba = new Float32Array(width * height * 4);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 1;

  const bytesPerPixelLine = channels.reduce((s, c) => s + (c.type === 2 ? 4 : 2) * width, 0);
  const hasFloat = channels.some((c) => c.type === 2);

  for (const off of offsets) {
    const yStart = view.getInt32(off, true) - minY;
    const packedSize = view.getInt32(off + 4, true);
    const blockLines = Math.min(linesPerBlock, height - yStart);
    const expectedRaw = blockLines * bytesPerPixelLine;
    let raw = bytes.subarray(off + 8, off + 8 + packedSize);
    if ((compression === 2 || compression === 3) && packedSize < expectedRaw) {
      const dec = unzlibSync(raw);
      for (let i = 1; i < dec.length; i++) dec[i] = (dec[i - 1] + dec[i] - 128) & 0xff;
      const un = new Uint8Array(dec.length);
      const half = (dec.length + 1) >> 1;
      for (let i = 0; i < dec.length; i++) {
        un[i] = (i & 1) === 0 ? dec[i >> 1] : dec[half + (i >> 1)];
      }
      raw = un;
    }
    const rView = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    let cursor = 0;
    for (let ly = 0; ly < blockLines; ly++) {
      const y = yStart + ly;
      const rowBase = y * width * 4;
      for (const ch of channels) {
        const dstCh = ch.name === 'R' ? 0 : ch.name === 'G' ? 1 : ch.name === 'B' ? 2 : ch.name === 'A' ? 3 : -1;
        const step = ch.type === 2 ? 4 : 2;
        if (dstCh >= 0) {
          for (let x = 0; x < width; x++) {
            const v = ch.type === 2
              ? rView.getFloat32(cursor + x * 4, true)
              : halfToFloat32(rView.getUint16(cursor + x * 2, true));
            rgba[rowBase + x * 4 + dstCh] = v;
          }
        }
        cursor += width * step;
      }
    }
  }

  return { width, height, pixelType: hasFloat ? 'float' : 'half', rgba, chromaticities };
}
