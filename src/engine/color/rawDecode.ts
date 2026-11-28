/* Pure-TS TIFF-EP / DNG (12/14/16-bit Bayer CFA & linear RGB) decoder + synthetic DNG builder (T5). */

export interface DecodedRawImage {
  width: number;
  height: number;
  /** Scene-linear Float32 RGBA (preserves HDR highlight headroom > 1.0 via BaselineExposure / WhiteLevel). */
  rgba: Float32Array;
  blackLevel: number;
  whiteLevel: number;
  baselineExposureEv: number;
  cfaPattern?: [number, number, number, number];
}

function u16(v: DataView, off: number, le: boolean) { return v.getUint16(off, le); }
function u32(v: DataView, off: number, le: boolean) { return v.getUint32(off, le); }
function i32(v: DataView, off: number, le: boolean) { return v.getInt32(off, le); }

function readTagNumber(v: DataView, type: number, valOff: number, le: boolean): number {
  if (type === 3) return u16(v, valOff, le); // SHORT
  if (type === 4) return u32(v, valOff, le); // LONG
  if (type === 5) { // RATIONAL
    const num = u32(v, valOff, le);
    const den = u32(v, valOff + 4, le);
    return den ? num / den : 0;
  }
  if (type === 10) { // SRATIONAL
    const num = i32(v, valOff, le);
    const den = i32(v, valOff + 4, le);
    return den ? num / den : 0;
  }
  return v.getUint8(valOff);
}

/** Decodes an uncompressed 12/14/16-bit DNG / linear TIFF (Bayer CFA or Linear RGB) into scene-linear Float32 RGBA. */
export function decodeDng(bytes: Uint8Array): DecodedRawImage {
  if (bytes.length < 16) throw new Error('DNG buffer too small.');
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!le && !be) throw new Error('Invalid TIFF/DNG byte-order marker.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (u16(view, 2, le) !== 42) throw new Error('Invalid TIFF/DNG magic number.');

  const ifdOff = u32(view, 4, le);
  const entryCount = u16(view, ifdOff, le);

  let width = 0;
  let height = 0;
  let bitsPerSample = 16;
  let samplesPerPixel = 1;
  let photometric = 32803; // 32803 = CFA, 34892 = LinearRaw, 2 = RGB
  let stripOffset = 0;
  let blackLevel = 0;
  let whiteLevel = 65535;
  let baselineExposureEv = 0;
  let cfaPattern: [number, number, number, number] = [0, 1, 1, 2]; // RGGB

  for (let i = 0; i < entryCount; i++) {
    const e = ifdOff + 2 + i * 12;
    const tag = u16(view, e, le);
    const type = u16(view, e + 2, le);
    const count = u32(view, e + 4, le);
    const typeSize = type === 1 || type === 2 || type === 7 ? 1 : type === 3 ? 2 : type === 4 ? 4 : type === 5 || type === 10 ? 8 : 1;
    const valOff = count * typeSize <= 4 ? e + 8 : u32(view, e + 8, le);

    if (tag === 256) width = readTagNumber(view, type, valOff, le);
    else if (tag === 257) height = readTagNumber(view, type, valOff, le);
    else if (tag === 258) bitsPerSample = readTagNumber(view, type, valOff, le);
    else if (tag === 262) photometric = readTagNumber(view, type, valOff, le);
    else if (tag === 273) stripOffset = readTagNumber(view, type, valOff, le);
    else if (tag === 277) samplesPerPixel = readTagNumber(view, type, valOff, le);
    else if (tag === 33422 && count >= 4) {
      cfaPattern = [bytes[valOff], bytes[valOff + 1], bytes[valOff + 2], bytes[valOff + 3]];
    } else if (tag === 50714) blackLevel = readTagNumber(view, type, valOff, le);
    else if (tag === 50717) whiteLevel = readTagNumber(view, type, valOff, le);
    else if (tag === 50730) baselineExposureEv = readTagNumber(view, type, valOff, le);
  }

  if (width <= 0 || height <= 0 || stripOffset <= 0) throw new Error('Incomplete DNG IFD.');
  if (bitsPerSample !== 16 && bitsPerSample !== 14 && bitsPerSample !== 12) {
    throw new Error(`Unsupported DNG BitsPerSample: ${bitsPerSample}`);
  }

  const denom = Math.max(1, whiteLevel - blackLevel);
  const exposureGain = Math.pow(2, baselineExposureEv);
  const rgba = new Float32Array(width * height * 4);

  if (samplesPerPixel >= 3 && (photometric === 2 || photometric === 34892)) {
    // Linear RGB / LinearRaw 3-channel 16-bit
    let ptr = stripOffset;
    for (let i = 0; i < width * height; i++) {
      const r = Math.max(0, (u16(view, ptr, le) - blackLevel) / denom) * exposureGain;
      const g = Math.max(0, (u16(view, ptr + 2, le) - blackLevel) / denom) * exposureGain;
      const b = Math.max(0, (u16(view, ptr + 4, le) - blackLevel) / denom) * exposureGain;
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 1;
      ptr += samplesPerPixel * 2;
    }
    return { width, height, rgba, blackLevel, whiteLevel, baselineExposureEv };
  }

  // Bayer CFA 1-channel 16-bit -> bilinear demosaic into scene-linear Float32 RGBA
  const raw = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    raw[i] = Math.max(0, (u16(view, stripOffset + i * 2, le) - blackLevel) / denom) * exposureGain;
  }
  const colorAt = (x: number, y: number) => cfaPattern[((y & 1) << 1) | (x & 1)];
  const sample = (x: number, y: number) => raw[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      const cnt = [0, 0, 0];
      const c0 = colorAt(x, y);
      sum[c0] = sample(x, y);
      cnt[c0] = 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = Math.max(0, Math.min(width - 1, x + dx));
          const ny = Math.max(0, Math.min(height - 1, y + dy));
          const nc = colorAt(nx, ny);
          if (nc !== c0) {
            sum[nc] += sample(nx, ny);
            cnt[nc]++;
          }
        }
      }
      const idx = (y * width + x) * 4;
      rgba[idx] = cnt[0] ? sum[0] / cnt[0] : 0;
      rgba[idx + 1] = cnt[1] ? sum[1] / cnt[1] : 0;
      rgba[idx + 2] = cnt[2] ? sum[2] / cnt[2] : 0;
      rgba[idx + 3] = 1;
    }
  }
  return { width, height, rgba, blackLevel, whiteLevel, baselineExposureEv, cfaPattern };
}

/** Encodes a valid uncompressed 16-bit Bayer RGGB DNG (with BlackLevel, WhiteLevel, BaselineExposure) for tests/fixtures. */
export function encodeSyntheticDng(
  rgbaLinear: Float32Array,
  width: number,
  height: number,
  opts: { blackLevel?: number; whiteLevel?: number; baselineExposureEv?: number } = {},
): Uint8Array {
  const blackLevel = opts.blackLevel ?? 512;
  const whiteLevel = opts.whiteLevel ?? 65535;
  const baselineExposureEv = opts.baselineExposureEv ?? 3.0; // +3 EV headroom so 1.0..8.0 linear survives unclipped!
  const denom = whiteLevel - blackLevel;
  const invGain = Math.pow(2, -baselineExposureEv);

  const pixelBytes = width * height * 2;
  const numEntries = 11;
  const ifdOff = 8;
  const extraOff = ifdOff + 2 + numEntries * 12 + 4; // 8 + 2 + 132 + 4 = 146
  const stripOff = extraOff + 8; // 8 bytes for SRATIONAL BaselineExposure
  const totalSize = stripOff + pixelBytes;

  const buf = new Uint8Array(totalSize);
  const view = new DataView(buf.buffer);
  // Little-endian TIFF header
  buf[0] = 0x49; buf[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOff, true);
  view.setUint16(ifdOff, numEntries, true);

  let pos = ifdOff + 2;
  const putEntry = (tag: number, type: number, count: number, value: number) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    if (type === 3 && count === 1) view.setUint16(pos + 8, value, true);
    else view.setUint32(pos + 8, value, true);
    pos += 12;
  };

  putEntry(256, 4, 1, width);          // ImageWidth
  putEntry(257, 4, 1, height);         // ImageLength
  putEntry(258, 3, 1, 16);             // BitsPerSample
  putEntry(259, 3, 1, 1);              // Compression = None
  putEntry(262, 3, 1, 32803);          // Photometric = CFA
  putEntry(273, 4, 1, stripOff);       // StripOffsets
  putEntry(277, 3, 1, 1);              // SamplesPerPixel
  // Tag 33422 CFAPattern = [0, 1, 1, 2] (RGGB) inline in 4 bytes
  view.setUint16(pos, 33422, true);
  view.setUint16(pos + 2, 1, true);
  view.setUint32(pos + 4, 4, true);
  buf[pos + 8] = 0; buf[pos + 9] = 1; buf[pos + 10] = 1; buf[pos + 11] = 2;
  pos += 12;
  putEntry(50714, 4, 1, blackLevel);   // BlackLevel
  putEntry(50717, 4, 1, whiteLevel);   // WhiteLevel
  putEntry(50730, 10, 1, extraOff);    // BaselineExposure (SRATIONAL)
  view.setUint32(pos, 0, true);        // next IFD = 0

  view.setInt32(extraOff, Math.round(baselineExposureEv * 1000), true);
  view.setInt32(extraOff + 4, 1000, true);

  // Pack Bayer RGGB 16-bit sensor samples
  const cfa = [0, 1, 1, 2];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ch = cfa[((y & 1) << 1) | (x & 1)];
      const lin = Math.max(0, rgbaLinear[(y * width + x) * 4 + ch] * invGain);
      const code = Math.max(0, Math.min(65535, Math.round(blackLevel + lin * denom)));
      view.setUint16(stripOff + (y * width + x) * 2, code, true);
    }
  }
  return buf;
}
