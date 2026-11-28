import { unzlibSync } from 'fflate';
import type { ColorSpaceKind, RenderingIntent } from './types';

/* Pure binary ICC header parser and PNG/JPEG/WebP embedded-profile extractor. */

export interface ParsedIccHeader {
  size: number;
  space: ColorSpaceKind;
  pcs: 'XYZ' | 'LAB' | 'OTHER';
  intent: RenderingIntent;
  description?: string;
}

export interface ExtractedImageColor {
  icc?: Uint8Array;
  /** True when PNG carries an explicit `sRGB` chunk without an `iCCP` profile. */
  srgbChunk?: boolean;
  /** Profile name declared by the container (e.g., PNG `iCCP` name). */
  containerName?: string;
}

function readU32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function readU32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function ascii(b: Uint8Array, off: number, len: number): string {
  let s = '';
  for (let i = 0; i < len && off + i < b.length; i++) s += String.fromCharCode(b[off + i]);
  return s;
}

const INTENT_BY_CODE: Record<number, RenderingIntent> = {
  0: 'perceptual',
  1: 'relative-colorimetric',
  2: 'saturation',
  3: 'absolute-colorimetric',
};

function parseDescriptionTag(b: Uint8Array): string | undefined {
  if (b.length < 132) return undefined;
  const tagCount = readU32BE(b, 128);
  if (tagCount > 256) return undefined;
  for (let i = 0; i < tagCount; i++) {
    const entry = 132 + i * 12;
    if (entry + 12 > b.length) break;
    if (ascii(b, entry, 4) !== 'desc') continue;
    const off = readU32BE(b, entry + 4);
    const sz = readU32BE(b, entry + 8);
    if (off + 12 > b.length || off + sz > b.length) return undefined;
    const sig = ascii(b, off, 4);
    if (sig === 'desc' && sz >= 12) {
      const len = readU32BE(b, off + 8);
      if (len > 0 && off + 12 + len <= b.length) {
        return ascii(b, off + 12, Math.max(0, len - 1)).replace(/\0+$/, '').trim() || undefined;
      }
    } else if (sig === 'mluc' && sz >= 28) {
      const count = readU32BE(b, off + 8);
      if (count >= 1) {
        const strLen = readU32BE(b, off + 20);
        const strOff = readU32BE(b, off + 24);
        if (strLen >= 2 && off + strOff + strLen <= b.length) {
          let out = '';
          for (let j = 0; j + 1 < strLen; j += 2) {
            const code = (b[off + strOff + j] << 8) | b[off + strOff + j + 1];
            if (code !== 0) out += String.fromCharCode(code);
          }
          return out.trim() || undefined;
        }
      }
    }
  }
  return undefined;
}

/** Validates an ICC binary header and returns parsed metadata, or null if invalid. */
export function parseIccHeader(bytes: Uint8Array): ParsedIccHeader | null {
  if (bytes.length < 128) return null;
  if (ascii(bytes, 36, 4) !== 'acsp') return null;
  const size = readU32BE(bytes, 0);
  if (size < 128 || size > bytes.length) return null;
  const rawSpace = ascii(bytes, 16, 4).trim();
  const space: ColorSpaceKind | null =
    rawSpace === 'RGB' ? 'RGB'
      : rawSpace === 'CMYK' ? 'CMYK'
        : rawSpace === 'GRAY' ? 'GRAY'
          : rawSpace === 'Lab' ? 'LAB'
            : null;
  if (!space) return null;
  const rawPcs = ascii(bytes, 20, 4).trim();
  const pcs: ParsedIccHeader['pcs'] = rawPcs === 'XYZ' ? 'XYZ' : rawPcs === 'Lab' ? 'LAB' : 'OTHER';
  const intentCode = readU32BE(bytes, 64) & 0xffff;
  const intent = INTENT_BY_CODE[intentCode] ?? 'perceptual';
  const description = parseDescriptionTag(bytes);
  return { size, space, pcs, intent, ...(description ? { description } : {}) };
}

function extractFromPng(b: Uint8Array): ExtractedImageColor {
  let off = 8;
  let srgbChunk = false;
  while (off + 12 <= b.length) {
    const len = readU32BE(b, off);
    const type = ascii(b, off + 4, 4);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > b.length) break;
    if (type === 'iCCP') {
      let nul = dataStart;
      while (nul < dataEnd && b[nul] !== 0) nul++;
      if (nul + 2 <= dataEnd && b[nul + 1] === 0) {
        const name = ascii(b, dataStart, nul - dataStart).trim() || undefined;
        try {
          const icc = unzlibSync(b.subarray(nul + 2, dataEnd));
          if (parseIccHeader(icc)) return { icc, ...(name ? { containerName: name } : {}) };
        } catch { /* ignore corrupt iCCP */ }
      }
    } else if (type === 'sRGB') {
      srgbChunk = true;
    } else if (type === 'IEND') {
      break;
    }
    off = dataEnd + 4;
  }
  return srgbChunk ? { srgbChunk: true } : {};
}

function extractFromJpeg(b: Uint8Array): ExtractedImageColor {
  const segments = new Map<number, Uint8Array>();
  let total = 0;
  let off = 2;
  while (off + 4 <= b.length) {
    if (b[off] !== 0xff) break;
    while (off < b.length && b[off] === 0xff) off++;
    if (off >= b.length) break;
    const marker = b[off++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (off + 2 > b.length) break;
    const segLen = (b[off] << 8) | b[off + 1];
    if (segLen < 2 || off + segLen > b.length) break;
    if (marker === 0xe2 && segLen > 16 && ascii(b, off + 2, 12) === 'ICC_PROFILE\0') {
      const seq = b[off + 14];
      const count = b[off + 15];
      if (seq >= 1 && count >= 1 && seq <= count) {
        total = count;
        segments.set(seq, b.subarray(off + 16, off + segLen));
      }
    }
    off += segLen;
  }
  if (!total || segments.size !== total) return {};
  let sum = 0;
  for (let i = 1; i <= total; i++) {
    const part = segments.get(i);
    if (!part) return {};
    sum += part.length;
  }
  const icc = new Uint8Array(sum);
  let pos = 0;
  for (let i = 1; i <= total; i++) {
    const part = segments.get(i)!;
    icc.set(part, pos);
    pos += part.length;
  }
  return parseIccHeader(icc) ? { icc } : {};
}

function extractFromWebp(b: Uint8Array): ExtractedImageColor {
  let off = 12;
  while (off + 8 <= b.length) {
    const type = ascii(b, off, 4);
    const len = readU32LE(b, off + 4);
    const dataStart = off + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > b.length) break;
    if (type === 'ICCP') {
      const icc = b.slice(dataStart, dataEnd);
      if (parseIccHeader(icc)) return { icc };
    }
    off = dataEnd + (len & 1);
  }
  return {};
}

/** Extracts an embedded ICC profile (or PNG sRGB tag) from PNG, JPEG, or WebP bytes. */
export function extractIccFromImage(bytes: Uint8Array): ExtractedImageColor {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return extractFromPng(bytes);
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return extractFromJpeg(bytes);
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    return extractFromWebp(bytes);
  }
  return {};
}
