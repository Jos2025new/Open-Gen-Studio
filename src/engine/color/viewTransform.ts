import type { ViewTransformId } from './developTypes';

/* Named, versioned display view transforms (Standard, AgX, ACES) — pure analytic math, zero GPL (T5). */

export interface ViewTransformMeta {
  id: ViewTransformId;
  label: string;
  version: string;
  description: string;
}

export const VIEW_TRANSFORM_CATALOG: Record<ViewTransformId, ViewTransformMeta> = {
  'standard-srgb-v1': {
    id: 'standard-srgb-v1',
    label: 'Standard (sRGB)',
    version: 'IEC 61966-2.1 v1',
    description: 'Scene-linear clamped [0..1] with sRGB OETF.',
  },
  'agx-inset-v1': {
    id: 'agx-inset-v1',
    label: 'AgX',
    version: 'AgX-Inset-v1 (Blender 4.0 fit)',
    description: 'Log2 [-10..+6.5 EV] inset/outset sigmoid preserving highlight hue and rolloff above 1.0.',
  },
  'aces-1.3-odt-srgb-v1': {
    id: 'aces-1.3-odt-srgb-v1',
    label: 'ACES',
    version: 'ACES 1.3 sRGB ODT v1 (Hill fit)',
    description: 'AP1 RRT+ODT filmic curve compressing HDR highlights cleanly into sRGB.',
  },
};

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function linearToSrgb(c: number): number {
  const x = clamp01(c);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function agxDefaultContrastApprox(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2
    - 40.14 * x4 * x
    + 31.96 * x4
    - 6.868 * x2 * x
    + 0.4298 * x2
    + 0.1191 * x
    - 0.00232
  );
}

/** AgX Base/Inset view transform (Troy Sobotka / Blender 4.0 analytic fit). */
function evalAgx(r: number, g: number, b: number): [number, number, number] {
  const lr = Math.max(0, r);
  const lg = Math.max(0, g);
  const lb = Math.max(0, b);
  // AgX inset matrix (linear sRGB -> AgX log working space)
  let ir = 0.842479062253094 * lr + 0.0784335999999992 * lg + 0.0792237451477643 * lb;
  let ig = 0.0423282422610123 * lr + 0.878468636469772 * lg + 0.0791661274605434 * lb;
  let ib = 0.0423756549057051 * lr + 0.0784336 * lg + 0.879142973793104 * lb;

  const minEv = -12.47393;
  const maxEv = 4.026069;
  const span = maxEv - minEv;
  const enc = (v: number) => clamp01((Math.log2(Math.max(v, 1e-10)) - minEv) / span);
  ir = agxDefaultContrastApprox(enc(ir));
  ig = agxDefaultContrastApprox(enc(ig));
  ib = agxDefaultContrastApprox(enc(ib));

  // AgX outset matrix (inverse inset -> display-referred sRGB)
  const or = 1.19687900512017 * ir - 0.0980208811401368 * ig - 0.0990297440797205 * ib;
  const og = -0.0528968517574562 * ir + 1.15190312990417 * ig - 0.0989611768448433 * ib;
  const ob = -0.0529716355144438 * ir - 0.0980434501171241 * ig + 1.15107367264116 * ib;
  return [clamp01(or), clamp01(og), clamp01(ob)];
}

/** ACES 1.3 sRGB ODT (Stephen Hill AP1 matrix + RRT/ODT rational fit). */
function evalAces(r: number, g: number, b: number): [number, number, number] {
  const lr = Math.max(0, r);
  const lg = Math.max(0, g);
  const lb = Math.max(0, b);
  // Linear sRGB -> ACES AP1 (with D65->D60 Bradford)
  const a0 = 0.59719 * lr + 0.35458 * lg + 0.04823 * lb;
  const a1 = 0.07600 * lr + 0.90834 * lg + 0.01566 * lb;
  const a2 = 0.02840 * lr + 0.13383 * lg + 0.83777 * lb;
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
  const f0 = fit(a0);
  const f1 = fit(a1);
  const f2 = fit(a2);
  // AP1 -> linear sRGB
  const sr = 1.60475 * f0 - 0.53108 * f1 - 0.07367 * f2;
  const sg = -0.10208 * f0 + 1.10813 * f1 - 0.00605 * f2;
  const sb = -0.00327 * f0 - 0.07276 * f1 + 1.07602 * f2;
  return [linearToSrgb(sr), linearToSrgb(sg), linearToSrgb(sb)];
}

/** Evaluates a single scene-linear RGB triplet through the named view transform to display-referred sRGB [0..1]. */
export function evalViewTransformRgb(
  r: number,
  g: number,
  b: number,
  transform: ViewTransformId,
): [number, number, number] {
  if (transform === 'standard-srgb-v1') return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
  if (transform === 'agx-inset-v1') return evalAgx(r, g, b);
  return evalAces(r, g, b);
}

/** Applies a named view transform to scene-linear Float32 RGBA -> display sRGB RGBA8. */
export function applyViewTransformRgba8(
  linearRgba: Float32Array,
  transform: ViewTransformId,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(linearRgba.length);
  for (let i = 0; i < linearRgba.length; i += 4) {
    const [sr, sg, sb] = evalViewTransformRgb(linearRgba[i], linearRgba[i + 1], linearRgba[i + 2], transform);
    out[i] = Math.round(sr * 255);
    out[i + 1] = Math.round(sg * 255);
    out[i + 2] = Math.round(sb * 255);
    out[i + 3] = Math.round(clamp01(linearRgba[i + 3]) * 255);
  }
  return out;
}

/** Applies a named view transform to scene-linear Float32 RGBA -> display sRGB RGBA16 (Uint16Array). */
export function applyViewTransformRgba16(
  linearRgba: Float32Array,
  transform: ViewTransformId,
): Uint16Array {
  const out = new Uint16Array(linearRgba.length);
  for (let i = 0; i < linearRgba.length; i += 4) {
    const [sr, sg, sb] = evalViewTransformRgb(linearRgba[i], linearRgba[i + 1], linearRgba[i + 2], transform);
    out[i] = Math.round(sr * 65535);
    out[i + 1] = Math.round(sg * 65535);
    out[i + 2] = Math.round(sb * 65535);
    out[i + 3] = Math.round(clamp01(linearRgba[i + 3]) * 65535);
  }
  return out;
}
