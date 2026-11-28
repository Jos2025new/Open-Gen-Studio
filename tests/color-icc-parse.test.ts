import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zlibSync } from 'fflate';
import { extractIccFromImage, parseIccHeader } from '../src/engine/color/iccParse';

function u32BE(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function u32LE(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  return concat(u32BE(data.length), new TextEncoder().encode(type), data, new Uint8Array(4));
}

function makePngWithIccp(name: string, icc: Uint8Array): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = pngChunk('IHDR', new Uint8Array(13));
  const iccpData = concat(new TextEncoder().encode(name), new Uint8Array([0, 0]), zlibSync(icc));
  return concat(sig, ihdr, pngChunk('iCCP', iccpData), pngChunk('IEND', new Uint8Array(0)));
}

function makeJpegWithIcc(icc: Uint8Array): Uint8Array {
  const mid = Math.floor(icc.length / 2);
  const p1 = icc.subarray(0, mid);
  const p2 = icc.subarray(mid);
  const seg = (seq: number, total: number, part: Uint8Array) => {
    const hdr = concat(new TextEncoder().encode('ICC_PROFILE\0'), new Uint8Array([seq, total]), part);
    const len = hdr.length + 2;
    return concat(new Uint8Array([0xff, 0xe2, (len >>> 8) & 0xff, len & 0xff]), hdr);
  };
  return concat(new Uint8Array([0xff, 0xd8]), seg(2, 2, p2), seg(1, 2, p1), new Uint8Array([0xff, 0xd9]));
}

function makeWebpWithIcc(icc: Uint8Array): Uint8Array {
  const pad = icc.length & 1 ? new Uint8Array([0]) : new Uint8Array(0);
  const body = concat(new TextEncoder().encode('WEBP'), new TextEncoder().encode('ICCP'), u32LE(icc.length), icc, pad);
  return concat(new TextEncoder().encode('RIFF'), u32LE(body.length), body);
}

describe('ICC header parsing and image container extraction', () => {
  const p3 = new Uint8Array(readFileSync(join(process.cwd(), 'public/icc/DisplayP3-v4.icc')));
  const cmyk = new Uint8Array(readFileSync(join(process.cwd(), 'public/icc/ISOcoated_v2_300_mth.icc')));

  it('parses bundled CC0 RGB and CMYK ICC headers', () => {
    const hRgb = parseIccHeader(p3);
    expect(hRgb).not.toBeNull();
    expect(hRgb!.space).toBe('RGB');
    expect(hRgb!.pcs).toBe('XYZ');
    expect(hRgb!.size).toBe(p3.byteLength);

    const hCmyk = parseIccHeader(cmyk);
    expect(hCmyk).not.toBeNull();
    expect(hCmyk!.space).toBe('CMYK');
    expect(hCmyk!.pcs).toBe('LAB');
  });

  it('rejects corrupt or truncated ICC headers', () => {
    expect(parseIccHeader(new Uint8Array(32))).toBeNull();
    const bad = p3.slice();
    bad[36] = 0x00; // corrupt 'acsp'
    expect(parseIccHeader(bad)).toBeNull();
  });

  it('extracts ICC profile from PNG iCCP, JPEG multi-segment APP2, and WebP ICCP', () => {
    const png = makePngWithIccp('Display P3', p3);
    const fromPng = extractIccFromImage(png);
    expect(fromPng.containerName).toBe('Display P3');
    expect(fromPng.icc).toEqual(p3);

    const jpg = makeJpegWithIcc(p3);
    const fromJpg = extractIccFromImage(jpg);
    expect(fromJpg.icc).toEqual(p3);

    const webp = makeWebpWithIcc(p3);
    const fromWebp = extractIccFromImage(webp);
    expect(fromWebp.icc).toEqual(p3);
  });

  it('detects PNG sRGB chunk when no iCCP is present, and untagged images', () => {
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngSrgb = concat(sig, pngChunk('IHDR', new Uint8Array(13)), pngChunk('sRGB', new Uint8Array([0])), pngChunk('IEND', new Uint8Array(0)));
    expect(extractIccFromImage(pngSrgb)).toEqual({ srgbChunk: true });

    const pngUntagged = concat(sig, pngChunk('IHDR', new Uint8Array(13)), pngChunk('IEND', new Uint8Array(0)));
    expect(extractIccFromImage(pngUntagged)).toEqual({});
  });
});
