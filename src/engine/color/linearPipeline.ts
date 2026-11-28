import type { BlendMode } from '../types';
import type { ColorPrecision, ProfileId } from './types';

/* Linear high-precision working space, premultiplied alpha convention and 16 W3C blend modes (T4). */

export const ALPHA_CONVENTION = 'premultiplied-linear' as const;

export const BLEND_POLICY = {
  highPrecision: 'linear-working-primaries',
  legacy8Bit: 'srgb-gamma-canvas2d',
} as const;

export interface WorkingPrimariesSpec {
  id: ProfileId;
  red: [number, number];
  green: [number, number];
  blue: [number, number];
  white: [number, number];
  trc: 'srgb' | 'gamma22' | 'gamma18' | 'bt2020';
}

export const WORKING_PRIMARIES: Record<string, WorkingPrimariesSpec> = {
  'builtin:srgb': { id: 'builtin:srgb', red: [0.64, 0.33], green: [0.30, 0.60], blue: [0.15, 0.06], white: [0.3127, 0.3290], trc: 'srgb' },
  'builtin:display-p3': { id: 'builtin:display-p3', red: [0.68, 0.32], green: [0.265, 0.69], blue: [0.15, 0.06], white: [0.3127, 0.3290], trc: 'srgb' },
  'builtin:rec2020': { id: 'builtin:rec2020', red: [0.708, 0.292], green: [0.170, 0.797], blue: [0.131, 0.046], white: [0.3127, 0.3290], trc: 'bt2020' },
  'builtin:adobe-compat': { id: 'builtin:adobe-compat', red: [0.64, 0.33], green: [0.21, 0.71], blue: [0.15, 0.06], white: [0.3127, 0.3290], trc: 'gamma22' },
  'builtin:prophoto': { id: 'builtin:prophoto', red: [0.7347, 0.2653], green: [0.1596, 0.8404], blue: [0.0366, 0.0001], white: [0.3457, 0.3585], trc: 'gamma18' },
};

function srgbToLinear(c: number): number {
  if (c <= 0) return 0;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
  if (c <= 0) return 0;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * (c ** (1 / 2.4)) - 0.055;
}

export function profileToLinear(c: number, profileId: ProfileId = 'builtin:srgb'): number {
  const trc = WORKING_PRIMARIES[profileId]?.trc ?? 'srgb';
  if (trc === 'srgb') return srgbToLinear(c);
  if (trc === 'gamma22') return c <= 0 ? 0 : c ** 2.19921875;
  if (trc === 'gamma18') return c <= 0 ? 0 : c < 1 / 512 ? c / 16 : c ** 1.8;
  // Rec.2020 transfer
  return c <= 0 ? 0 : c < 0.08145 ? c / 4.5 : ((c + 0.09929682680944) / 1.09929682680944) ** (1 / 0.45);
}

export function linearToProfile(c: number, profileId: ProfileId = 'builtin:srgb'): number {
  const trc = WORKING_PRIMARIES[profileId]?.trc ?? 'srgb';
  if (trc === 'srgb') return linearToSrgb(c);
  if (trc === 'gamma22') return c <= 0 ? 0 : c ** (1 / 2.19921875);
  if (trc === 'gamma18') return c <= 0 ? 0 : c < 1 / 512 ? c * 16 : c ** (1 / 1.8);
  return c <= 0 ? 0 : c < 0.018053968510807 ? c * 4.5 : 1.09929682680944 * (c ** 0.45) - 0.09929682680944;
}

export function precisionUsesLinear(precision: ColorPrecision): boolean {
  return precision === '16-bit' || precision === '32-bit-float';
}

const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
const sat = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);

function clipColor(r: number, g: number, b: number): [number, number, number] {
  const l = lum(r, g, b);
  const n = Math.min(r, g, b);
  const x = Math.max(r, g, b);
  if (n < 0 && l !== n) {
    const k = l / (l - n);
    r = l + (r - l) * k;
    g = l + (g - l) * k;
    b = l + (b - l) * k;
  }
  if (x > 1 && x !== l) {
    const k = (1 - l) / (x - l);
    r = l + (r - l) * k;
    g = l + (g - l) * k;
    b = l + (b - l) * k;
  }
  return [r, g, b];
}

function setLum(r: number, g: number, b: number, l: number): [number, number, number] {
  const d = l - lum(r, g, b);
  return clipColor(r + d, g + d, b + d);
}

function setSat(r: number, g: number, b: number, s: number): [number, number, number] {
  const arr = [r, g, b];
  const idx = [0, 1, 2].sort((a, b2) => arr[a] - arr[b2]);
  const [minI, midI, maxI] = idx;
  if (arr[maxI] > arr[minI]) {
    arr[midI] = ((arr[midI] - arr[minI]) * s) / (arr[maxI] - arr[minI]);
    arr[maxI] = s;
  } else {
    arr[midI] = 0;
    arr[maxI] = 0;
  }
  arr[minI] = 0;
  return [arr[0], arr[1], arr[2]];
}

function blendSeparable(b: number, s: number, mode: BlendMode): number {
  switch (mode) {
    case 'multiply': return b * s;
    case 'screen': return b + s - b * s;
    case 'overlay': return b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'darken': return Math.min(b, s);
    case 'lighten': return Math.max(b, s);
    case 'color-dodge': return b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
    case 'color-burn': return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s);
    case 'hard-light': return s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'soft-light': {
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(Math.max(0, b));
      return s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (d - b);
    }
    case 'difference': return Math.abs(b - s);
    case 'exclusion': return b + s - 2 * b * s;
    default: return s;
  }
}

function blendRgb(
  br: number, bg: number, bb: number,
  sr: number, sg: number, sb: number,
  mode: BlendMode,
): [number, number, number] {
  if (mode === 'normal') return [sr, sg, sb];
  if (mode === 'hue') return setLum(...setSat(sr, sg, sb, sat(br, bg, bb)), lum(br, bg, bb));
  if (mode === 'saturation') return setLum(...setSat(br, bg, bb, sat(sr, sg, sb)), lum(br, bg, bb));
  if (mode === 'color') return setLum(sr, sg, sb, lum(br, bg, bb));
  if (mode === 'luminosity') return setLum(br, bg, bb, lum(sr, sg, sb));
  return [
    blendSeparable(br, sr, mode),
    blendSeparable(bg, sg, mode),
    blendSeparable(bb, sb, mode),
  ];
}

/**
 * Composites premultiplied linear `src` over premultiplied linear `dst` with `opacity` and W3C `mode`.
 * Writes premultiplied linear RGBA into `out[outOff..outOff+3]`.
 */
export function blendPixelLinear(
  dstR: number, dstG: number, dstB: number, dstA: number,
  srcR: number, srcG: number, srcB: number, srcA: number,
  mode: BlendMode,
  opacity: number,
  out: Float32Array,
  outOff: number,
): void {
  const sa = srcA * opacity;
  if (sa <= 0) {
    out[outOff] = dstR;
    out[outOff + 1] = dstG;
    out[outOff + 2] = dstB;
    out[outOff + 3] = dstA;
    return;
  }
  const srPrem = srcR * opacity;
  const sgPrem = srcG * opacity;
  const sbPrem = srcB * opacity;
  const invSa = 1 - sa;
  const outA = sa + dstA * invSa;

  if (mode === 'normal' || dstA <= 0) {
    out[outOff] = srPrem + dstR * invSa;
    out[outOff + 1] = sgPrem + dstG * invSa;
    out[outOff + 2] = sbPrem + dstB * invSa;
    out[outOff + 3] = outA;
    return;
  }

  const br = dstR / dstA;
  const bg = dstG / dstA;
  const bb = dstB / dstA;
  const sr = srPrem / sa;
  const sg = sgPrem / sa;
  const sb = sbPrem / sa;
  const [cr, cg, cb] = blendRgb(br, bg, bb, sr, sg, sb, mode);
  const invDa = 1 - dstA;
  const prod = sa * dstA;
  out[outOff] = srPrem * invDa + dstR * invSa + prod * cr;
  out[outOff + 1] = sgPrem * invDa + dstG * invSa + prod * cg;
  out[outOff + 2] = sbPrem * invDa + dstB * invSa + prod * cb;
  out[outOff + 3] = outA;
}
