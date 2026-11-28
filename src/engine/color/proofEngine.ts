import instantiate, {
  BYTES_SH,
  CHANNELS_SH,
  COLORSPACE_SH,
  FLOAT_SH,
  INTENT_ABSOLUTE_COLORIMETRIC,
  INTENT_PERCEPTUAL,
  INTENT_RELATIVE_COLORIMETRIC,
  INTENT_SATURATION,
  PT_RGB,
  cmsFLAGS_BLACKPOINTCOMPENSATION,
  cmsFLAGS_GAMUTCHECK,
  cmsFLAGS_SOFTPROOFING,
  type LcmsInstance,
} from 'lcms-wasm';
import lcmsWasmUrl from 'lcms-wasm/dist/lcms.wasm?url';
import type { ProofLut33 } from './proofTypes';
import type { RenderingIntent } from './types';

/* Soft-proof CPU reference transform and 33^3 3D LUT preview engine (T3). */

const TYPE_RGB_FLT = FLOAT_SH(1) | COLORSPACE_SH(PT_RGB) | CHANNELS_SH(3) | BYTES_SH(4);
const LUT_SIZE = 33 as const;
const MAX_CACHED_LUTS = 8;

let lcmsPromise: Promise<LcmsInstance> | null = null;
const lutCache = new Map<string, ProofLut33>();

function getLcms(): Promise<LcmsInstance> {
  if (!lcmsPromise) {
    const isBrowser = typeof window !== 'undefined' && /^https?:/.test(window.location?.protocol ?? '');
    lcmsPromise = isBrowser
      ? instantiate({ locateFile: (path) => (path.endsWith('.wasm') ? lcmsWasmUrl : path) })
      : instantiate();
  }
  return lcmsPromise;
}

function intentCode(intent: RenderingIntent): number {
  switch (intent) {
    case 'perceptual': return INTENT_PERCEPTUAL;
    case 'relative-colorimetric': return INTENT_RELATIVE_COLORIMETRIC;
    case 'saturation': return INTENT_SATURATION;
    case 'absolute-colorimetric': return INTENT_ABSOLUTE_COLORIMETRIC;
  }
}

function clampByte(v: number): number {
  const n = Math.round(v * 255);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

export function parseAlarmRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 0, 212];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface ProofTransformInputs {
  workingBytes: Uint8Array;
  proofBytes: Uint8Array;
  displayBytes: Uint8Array;
  intent: RenderingIntent;
  bpc: boolean;
}

async function evalProofFloat(
  rgbFloat: Float32Array,
  { workingBytes, proofBytes, displayBytes, intent, bpc }: ProofTransformInputs,
  includeGamut: boolean,
): Promise<{ proofed: Float32Array; gamut: Float32Array | null }> {
  const lcms = await getLcms();
  const hWork = lcms.cmsOpenProfileFromMem(workingBytes, workingBytes.byteLength);
  const hProof = lcms.cmsOpenProfileFromMem(proofBytes, proofBytes.byteLength);
  const hDisp = lcms.cmsOpenProfileFromMem(displayBytes, displayBytes.byteLength);
  if (!hWork || !hProof || !hDisp) {
    if (hWork) lcms.cmsCloseProfile(hWork);
    if (hProof) lcms.cmsCloseProfile(hProof);
    if (hDisp) lcms.cmsCloseProfile(hDisp);
    throw new Error('LittleCMS could not open ICC profiles for soft-proofing.');
  }
  const baseFlags = cmsFLAGS_SOFTPROOFING | (bpc ? cmsFLAGS_BLACKPOINTCOMPENSATION : 0);
  const ic = intentCode(intent);
  let xfProof = 0;
  let xfGamut = 0;
  try {
    xfProof = lcms.cmsCreateProofingTransform(
      hWork, TYPE_RGB_FLT, hDisp, TYPE_RGB_FLT, hProof, ic, INTENT_RELATIVE_COLORIMETRIC, baseFlags,
    );
    if (!xfProof) throw new Error('LittleCMS could not create soft-proofing transform.');
    const count = rgbFloat.length / 3;
    const proofed = new Float32Array(lcms.cmsDoTransform(xfProof, rgbFloat, count) as Float32Array);
    let gamut: Float32Array | null = null;
    if (includeGamut) {
      xfGamut = lcms.cmsCreateProofingTransform(
        hWork, TYPE_RGB_FLT, hDisp, TYPE_RGB_FLT, hProof, ic, INTENT_RELATIVE_COLORIMETRIC, baseFlags | cmsFLAGS_GAMUTCHECK,
      );
      if (!xfGamut) throw new Error('LittleCMS could not create gamut-check transform.');
      gamut = new Float32Array(lcms.cmsDoTransform(xfGamut, rgbFloat, count) as Float32Array);
    }
    return { proofed, gamut };
  } finally {
    if (xfProof) lcms.cmsDeleteTransform(xfProof);
    if (xfGamut) lcms.cmsDeleteTransform(xfGamut);
    lcms.cmsCloseProfile(hWork);
    lcms.cmsCloseProfile(hProof);
    lcms.cmsCloseProfile(hDisp);
  }
}

function isOutOfGamut(pR: number, pG: number, pB: number, gR: number, gG: number, gB: number): boolean {
  // In-gamut pixels match xfProof exactly (delta 0); out-of-gamut pixels are replaced with LittleCMS alarm gray.
  return Math.abs(gR - pR) + Math.abs(gG - pG) + Math.abs(gB - pB) > 0.012;
}

/** Reference CPU soft-proof + gamut-check transform on RGBA8 pixels (alpha preserved verbatim). */
export async function softProofRgba8Cpu(
  pixels: Uint8Array | Uint8ClampedArray,
  inputs: ProofTransformInputs & { proofEnabled: boolean; gamutWarning: boolean; alarmRgb?: [number, number, number] },
): Promise<Uint8ClampedArray> {
  if (pixels.length === 0) return new Uint8ClampedArray(0);
  const count = pixels.length / 4;
  const rgb = new Float32Array(count * 3);
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    rgb[j] = pixels[i] / 255;
    rgb[j + 1] = pixels[i + 1] / 255;
    rgb[j + 2] = pixels[i + 2] / 255;
  }
  const { proofed, gamut } = await evalProofFloat(rgb, inputs, inputs.gamutWarning);
  const out = new Uint8ClampedArray(pixels.length);
  const alarm = inputs.alarmRgb ?? [255, 0, 212];
  for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) {
    const oog = inputs.gamutWarning && gamut !== null && isOutOfGamut(
      proofed[j], proofed[j + 1], proofed[j + 2], gamut[j], gamut[j + 1], gamut[j + 2],
    );
    if (oog) {
      out[i] = alarm[0];
      out[i + 1] = alarm[1];
      out[i + 2] = alarm[2];
    } else if (inputs.proofEnabled) {
      out[i] = clampByte(proofed[j]);
      out[i + 1] = clampByte(proofed[j + 1]);
      out[i + 2] = clampByte(proofed[j + 2]);
    } else {
      out[i] = pixels[i];
      out[i + 1] = pixels[i + 1];
      out[i + 2] = pixels[i + 2];
    }
    out[i + 3] = pixels[i + 3];
  }
  return out;
}

/** Builds (or returns LRU-cached) 33^3 RGBA8 3D LUT encoding soft-proofed RGB + out-of-gamut flag in A. */
export async function buildProofLut33(key: string, inputs: ProofTransformInputs): Promise<ProofLut33> {
  const hit = lutCache.get(key);
  if (hit) {
    lutCache.delete(key);
    lutCache.set(key, hit);
    return hit;
  }
  const n = LUT_SIZE;
  const total = n * n * n;
  const lattice = new Float32Array(total * 3);
  const scale = 1 / (n - 1);
  let p = 0;
  for (let b = 0; b < n; b++) {
    const fb = b * scale;
    for (let g = 0; g < n; g++) {
      const fg = g * scale;
      for (let r = 0; r < n; r++) {
        lattice[p++] = r * scale;
        lattice[p++] = fg;
        lattice[p++] = fb;
      }
    }
  }
  const { proofed, gamut } = await evalProofFloat(lattice, inputs, true);
  const data = new Uint8Array(total * 4);
  for (let idx = 0, j = 0, k = 0; idx < total; idx++, j += 3, k += 4) {
    data[k] = clampByte(proofed[j]);
    data[k + 1] = clampByte(proofed[j + 1]);
    data[k + 2] = clampByte(proofed[j + 2]);
    data[k + 3] = gamut && isOutOfGamut(
      proofed[j], proofed[j + 1], proofed[j + 2], gamut[j], gamut[j + 1], gamut[j + 2],
    ) ? 255 : 0;
  }
  const lut: ProofLut33 = { key, size: LUT_SIZE, data };
  if (lutCache.size >= MAX_CACHED_LUTS) {
    const oldest = lutCache.keys().next().value;
    if (oldest !== undefined) lutCache.delete(oldest);
  }
  lutCache.set(key, lut);
  return lut;
}

export function getCachedProofLut(key: string): ProofLut33 | undefined {
  return lutCache.get(key);
}

/** Fast trilinear 3D LUT application on RGBA8 pixels in-place (display conversion happens once; alpha preserved). */
export function applyProofLutRgba8(
  pixels: Uint8Array | Uint8ClampedArray,
  lut: ProofLut33,
  opts: { proofEnabled: boolean; gamutWarning: boolean; alarmRgb?: [number, number, number] },
): void {
  if (!opts.proofEnabled && !opts.gamutWarning) return;
  const n = lut.size;
  const maxIdx = n - 1;
  const strideG = n * 4;
  const strideB = n * n * 4;
  const scale = maxIdx / 255;
  const d = lut.data;
  const alarm = opts.alarmRgb ?? [255, 0, 212];

  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const fr = pixels[i] * scale;
    const fg = pixels[i + 1] * scale;
    const fb = pixels[i + 2] * scale;
    const r0 = fr | 0;
    const g0 = fg | 0;
    const b0 = fb | 0;
    const r1 = r0 < maxIdx ? r0 + 1 : maxIdx;
    const g1 = g0 < maxIdx ? g0 + 1 : maxIdx;
    const b1 = b0 < maxIdx ? b0 + 1 : maxIdx;
    const tr = fr - r0;
    const tg = fg - g0;
    const tb = fb - b0;

    const c000 = b0 * strideB + g0 * strideG + r0 * 4;
    const c100 = b0 * strideB + g0 * strideG + r1 * 4;
    const c010 = b0 * strideB + g1 * strideG + r0 * 4;
    const c110 = b0 * strideB + g1 * strideG + r1 * 4;
    const c001 = b1 * strideB + g0 * strideG + r0 * 4;
    const c101 = b1 * strideB + g0 * strideG + r1 * 4;
    const c011 = b1 * strideB + g1 * strideG + r0 * 4;
    const c111 = b1 * strideB + g1 * strideG + r1 * 4;

    if (opts.gamutWarning) {
      const a00 = d[c000 + 3] + (d[c100 + 3] - d[c000 + 3]) * tr;
      const a10 = d[c010 + 3] + (d[c110 + 3] - d[c010 + 3]) * tr;
      const a01 = d[c001 + 3] + (d[c101 + 3] - d[c001 + 3]) * tr;
      const a11 = d[c011 + 3] + (d[c111 + 3] - d[c011 + 3]) * tr;
      const a0 = a00 + (a10 - a00) * tg;
      const a1 = a01 + (a11 - a01) * tg;
      if (a0 + (a1 - a0) * tb >= 127.5) {
        pixels[i] = alarm[0];
        pixels[i + 1] = alarm[1];
        pixels[i + 2] = alarm[2];
        continue;
      }
    }
    if (opts.proofEnabled) {
      for (let ch = 0; ch < 3; ch++) {
        const v00 = d[c000 + ch] + (d[c100 + ch] - d[c000 + ch]) * tr;
        const v10 = d[c010 + ch] + (d[c110 + ch] - d[c010 + ch]) * tr;
        const v01 = d[c001 + ch] + (d[c101 + ch] - d[c001 + ch]) * tr;
        const v11 = d[c011 + ch] + (d[c111 + ch] - d[c011 + ch]) * tr;
        const v0 = v00 + (v10 - v00) * tg;
        const v1 = v01 + (v11 - v01) * tg;
        pixels[i + ch] = Math.round(v0 + (v1 - v0) * tb);
      }
    }
  }
}
