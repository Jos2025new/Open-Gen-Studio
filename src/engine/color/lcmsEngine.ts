import instantiate, {
  BYTES_SH,
  CHANNELS_SH,
  COLORSPACE_SH,
  FLOAT_SH,
  INTENT_ABSOLUTE_COLORIMETRIC,
  INTENT_PERCEPTUAL,
  INTENT_RELATIVE_COLORIMETRIC,
  INTENT_SATURATION,
  PT_CMYK,
  PT_Lab,
  PT_RGB,
  TYPE_RGBA_8,
  cmsFLAGS_BLACKPOINTCOMPENSATION,
  type LcmsInstance,
} from 'lcms-wasm';
import lcmsWasmUrl from 'lcms-wasm/dist/lcms.wasm?url';
import type { RenderingIntent } from './types';

/* LittleCMS 2 WASM engine wrapper shared across browser (Vite) and Node (Vitest). */

const TYPE_RGB_FLT = FLOAT_SH(1) | COLORSPACE_SH(PT_RGB) | CHANNELS_SH(3) | BYTES_SH(4);
const TYPE_Lab_FLT = FLOAT_SH(1) | COLORSPACE_SH(PT_Lab) | CHANNELS_SH(3) | BYTES_SH(4);
const TYPE_CMYK_FLT = FLOAT_SH(1) | COLORSPACE_SH(PT_CMYK) | CHANNELS_SH(4) | BYTES_SH(4);

/** LittleCMS leaves alpha uninitialized unless cmsFLAGS_COPY_ALPHA (0x04000000) is set. */
const CMS_FLAGS_COPY_ALPHA = 0x04000000;

let instancePromise: Promise<LcmsInstance> | null = null;

function getLcms(): Promise<LcmsInstance> {
  if (!instancePromise) {
    const isBrowser = typeof window !== 'undefined' && /^https?:/.test(window.location?.protocol ?? '');
    instancePromise = isBrowser
      ? instantiate({ locateFile: (path) => (path.endsWith('.wasm') ? lcmsWasmUrl : path) })
      : instantiate();
  }
  return instancePromise;
}

function lcmsIntentCode(intent: RenderingIntent): number {
  switch (intent) {
    case 'perceptual': return INTENT_PERCEPTUAL;
    case 'relative-colorimetric': return INTENT_RELATIVE_COLORIMETRIC;
    case 'saturation': return INTENT_SATURATION;
    case 'absolute-colorimetric': return INTENT_ABSOLUTE_COLORIMETRIC;
  }
}

function lcmsFlags(bpc: boolean, copyAlpha: boolean): number {
  return (bpc ? cmsFLAGS_BLACKPOINTCOMPENSATION : 0) | (copyAlpha ? CMS_FLAGS_COPY_ALPHA : 0);
}

function openProfile(lcms: LcmsInstance, bytes: Uint8Array): number {
  const handle = lcms.cmsOpenProfileFromMem(bytes, bytes.byteLength);
  if (!handle) throw new Error('LittleCMS could not open the ICC profile.');
  return handle;
}

/** Converts interleaved 8-bit RGBA pixels between two RGB profiles, preserving alpha exactly. */
export async function convertRgba8(
  pixels: Uint8Array | Uint8ClampedArray,
  srcProfileBytes: Uint8Array,
  dstProfileBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Uint8ClampedArray> {
  if (pixels.length === 0) return new Uint8ClampedArray(0);
  if (pixels.length % 4 !== 0) throw new Error('RGBA8 pixel buffer length must be a multiple of 4.');
  const lcms = await getLcms();
  const hSrc = openProfile(lcms, srcProfileBytes);
  const hDst = openProfile(lcms, dstProfileBytes);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hSrc, TYPE_RGBA_8, hDst, TYPE_RGBA_8, lcmsIntentCode(intent), lcmsFlags(bpc, true));
    if (!xf) throw new Error('LittleCMS could not create RGBA8 color transform.');
    const srcView = pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    const out = lcms.cmsDoTransform(xf, srcView, pixels.length / 4) as Uint8Array;
    return new Uint8ClampedArray(out.buffer, out.byteOffset, out.byteLength);
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hSrc);
    lcms.cmsCloseProfile(hDst);
  }
}

/** Converts interleaved 32-bit float RGB [0..1] samples between two RGB profiles. */
export async function convertRgbFloat(
  rgb: Float32Array,
  srcProfileBytes: Uint8Array,
  dstProfileBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Float32Array> {
  if (rgb.length === 0) return new Float32Array(0);
  const lcms = await getLcms();
  const hSrc = openProfile(lcms, srcProfileBytes);
  const hDst = openProfile(lcms, dstProfileBytes);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hSrc, TYPE_RGB_FLT, hDst, TYPE_RGB_FLT, lcmsIntentCode(intent), lcmsFlags(bpc, false));
    if (!xf) throw new Error('LittleCMS could not create RGB float transform.');
    return lcms.cmsDoTransform(xf, rgb, rgb.length / 3) as Float32Array;
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hSrc);
    lcms.cmsCloseProfile(hDst);
  }
}

/** Converts float RGB [0..1] in `srcProfileBytes` to CIE D50 L*a*b* (Float32Array). */
export async function rgbFloatToLab(
  rgb: Float32Array,
  srcProfileBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Float32Array> {
  if (rgb.length === 0) return new Float32Array(0);
  const lcms = await getLcms();
  const hSrc = openProfile(lcms, srcProfileBytes);
  const hLab = lcms.cmsCreateLab4Profile(0);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hSrc, TYPE_RGB_FLT, hLab, TYPE_Lab_FLT, lcmsIntentCode(intent), lcmsFlags(bpc, false));
    if (!xf) throw new Error('LittleCMS could not create RGB->Lab transform.');
    return lcms.cmsDoTransform(xf, rgb, rgb.length / 3) as Float32Array;
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hSrc);
    lcms.cmsCloseProfile(hLab);
  }
}

/** Converts CIE D50 L*a*b* (Float32Array) to float RGB [0..1] in `dstRgbBytes`. */
export async function labFloatToRgbFloat(
  lab: Float32Array,
  dstRgbBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Float32Array> {
  if (lab.length === 0) return new Float32Array(0);
  const lcms = await getLcms();
  const hLab = lcms.cmsCreateLab4Profile(0);
  const hDst = openProfile(lcms, dstRgbBytes);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hLab, TYPE_Lab_FLT, hDst, TYPE_RGB_FLT, lcmsIntentCode(intent), lcmsFlags(bpc, false));
    if (!xf) throw new Error('LittleCMS could not create Lab->RGB transform.');
    return lcms.cmsDoTransform(xf, lab, lab.length / 3) as Float32Array;
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hLab);
    lcms.cmsCloseProfile(hDst);
  }
}

/** Converts float RGB [0..1] to CMYK [0..100] using a bidirectional CMYK destination profile. */
export async function rgbFloatToCmykFloat(
  rgb: Float32Array,
  srcRgbBytes: Uint8Array,
  dstCmykBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Float32Array> {
  if (rgb.length === 0) return new Float32Array(0);
  const lcms = await getLcms();
  const hSrc = openProfile(lcms, srcRgbBytes);
  const hDst = openProfile(lcms, dstCmykBytes);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hSrc, TYPE_RGB_FLT, hDst, TYPE_CMYK_FLT, lcmsIntentCode(intent), lcmsFlags(bpc, false));
    if (!xf) throw new Error('LittleCMS could not create RGB->CMYK transform (destination profile may lack BToA tables).');
    return lcms.cmsDoTransform(xf, rgb, rgb.length / 3) as Float32Array;
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hSrc);
    lcms.cmsCloseProfile(hDst);
  }
}

/** Converts float CMYK [0..100] to float RGB [0..1]. */
export async function cmykFloatToRgbFloat(
  cmyk: Float32Array,
  srcCmykBytes: Uint8Array,
  dstRgbBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<Float32Array> {
  if (cmyk.length === 0) return new Float32Array(0);
  const lcms = await getLcms();
  const hSrc = openProfile(lcms, srcCmykBytes);
  const hDst = openProfile(lcms, dstRgbBytes);
  let xf = 0;
  try {
    xf = lcms.cmsCreateTransform(hSrc, TYPE_CMYK_FLT, hDst, TYPE_RGB_FLT, lcmsIntentCode(intent), lcmsFlags(bpc, false));
    if (!xf) throw new Error('LittleCMS could not create CMYK->RGB transform.');
    return lcms.cmsDoTransform(xf, cmyk, cmyk.length / 4) as Float32Array;
  } finally {
    if (xf) lcms.cmsDeleteTransform(xf);
    lcms.cmsCloseProfile(hSrc);
    lcms.cmsCloseProfile(hDst);
  }
}

function parseHexRgb(hex: string): { r: number; g: number; b: number; alphaHex: string } | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return null;
  const raw = m[1];
  if (raw.length === 3) {
    return {
      r: parseInt(raw[0] + raw[0], 16) / 255,
      g: parseInt(raw[1] + raw[1], 16) / 255,
      b: parseInt(raw[2] + raw[2], 16) / 255,
      alphaHex: '',
    };
  }
  return {
    r: parseInt(raw.slice(0, 2), 16) / 255,
    g: parseInt(raw.slice(2, 4), 16) / 255,
    b: parseInt(raw.slice(4, 6), 16) / 255,
    alphaHex: raw.length === 8 ? raw.slice(6, 8).toLowerCase() : '',
  };
}

const byteHex = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');

/** Converts a CSS hex color string between two RGB ICC profiles, preserving any alpha suffix. */
export async function convertHexColor(
  hex: string,
  srcProfileBytes: Uint8Array,
  dstProfileBytes: Uint8Array,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<string> {
  const parsed = parseHexRgb(hex);
  if (!parsed) return hex;
  const out = await convertRgbFloat(new Float32Array([parsed.r, parsed.g, parsed.b]), srcProfileBytes, dstProfileBytes, intent, bpc);
  return `#${byteHex(out[0])}${byteHex(out[1])}${byteHex(out[2])}${parsed.alphaHex}`;
}
