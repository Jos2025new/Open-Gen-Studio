import {
  cmykFloatToRgbFloat,
  convertRgbFloat,
  labFloatToRgbFloat,
  rgbFloatToCmykFloat,
  rgbFloatToLab,
} from './lcmsEngine';
import { isValidProfileId, loadProfileBytes } from './profiles';
import type { ColorValue } from './paintTypes';
import type { ProfileId, RenderingIntent } from './types';

/* Exact ColorValue <-> display hex, Lab and ICC-derived CMYK conversions (T2). */

export const DEFAULT_CMYK_PROFILE: ProfileId = 'builtin:cmyk-fogra39';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const roundTo = (v: number, digits = 4) => Number(v.toFixed(digits));
const byteHex = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');

function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const raw = m[1];
  if (raw.length === 3) {
    return [
      parseInt(raw[0] + raw[0], 16) / 255,
      parseInt(raw[1] + raw[1], 16) / 255,
      parseInt(raw[2] + raw[2], 16) / 255,
    ];
  }
  return [
    parseInt(raw.slice(0, 2), 16) / 255,
    parseInt(raw.slice(2, 4), 16) / 255,
    parseInt(raw.slice(4, 6), 16) / 255,
  ];
}

function rgb01ToHex(r: number, g: number, b: number): string {
  return `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;
}

function hslToRgb01(hDeg: number, sPct: number, lPct: number): [number, number, number] {
  const h = ((hDeg % 360) + 360) % 360;
  const s = clamp(sPct, 0, 100) / 100;
  const l = clamp(lPct, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0]
      : h < 120 ? [x, c, 0]
        : h < 180 ? [0, c, x]
          : h < 240 ? [0, x, c]
            : h < 300 ? [x, 0, c]
              : [c, 0, x];
  return [r + m, g + m, b + m];
}

function rgb01ToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  return [roundTo((h + 360) % 360, 2), roundTo(s * 100, 2), roundTo(l * 100, 2)];
}

/** Validates channel count & ranges for a ColorValue and normalizes its channels array. */
export function normalizeColorValue(cv: ColorValue, defaultWorkingProfile: ProfileId): ColorValue {
  if (cv.profile && !isValidProfileId(cv.profile)) {
    throw new Error(`Unknown color profile "${cv.profile}".`);
  }
  if (cv.model === 'cmyk') {
    if (cv.channels.length !== 4) throw new Error('CMYK color requires 4 channels [C, M, Y, K] in 0..1.');
    return {
      model: 'cmyk',
      channels: cv.channels.map((v) => roundTo(clamp(v, 0, 1), 4)),
      profile: cv.profile ?? DEFAULT_CMYK_PROFILE,
      ...(cv.hex ? { hex: cv.hex } : {}),
    };
  }
  if (cv.model === 'lab') {
    if (cv.channels.length !== 3) throw new Error('Lab color requires 3 channels [L*, a*, b*].');
    return {
      model: 'lab',
      channels: [
        roundTo(clamp(cv.channels[0], 0, 100), 3),
        roundTo(clamp(cv.channels[1], -128, 127), 3),
        roundTo(clamp(cv.channels[2], -128, 127), 3),
      ],
      ...(cv.hex ? { hex: cv.hex } : {}),
    };
  }
  if (cv.model === 'hsl') {
    if (cv.channels.length !== 3) throw new Error('HSL color requires 3 channels [H, S, L].');
    return {
      model: 'hsl',
      channels: [
        roundTo(((cv.channels[0] % 360) + 360) % 360, 2),
        roundTo(clamp(cv.channels[1], 0, 100), 2),
        roundTo(clamp(cv.channels[2], 0, 100), 2),
      ],
      profile: cv.profile ?? defaultWorkingProfile,
      ...(cv.hex ? { hex: cv.hex } : {}),
    };
  }
  if (cv.channels.length !== 3) throw new Error('RGB color requires 3 channels [R, G, B] in 0..1.');
  return {
    model: 'rgb',
    channels: cv.channels.map((v) => roundTo(clamp(v, 0, 1), 4)),
    profile: cv.profile ?? defaultWorkingProfile,
    ...(cv.hex ? { hex: cv.hex } : {}),
  };
}

/** Converts an exact ColorValue into a display #rrggbb hex string in the document's working RGB profile. */
export async function colorValueToDisplayHex(
  cv: ColorValue,
  workingProfile: ProfileId,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<string> {
  const dstBytes = await loadProfileBytes(workingProfile);
  if (cv.model === 'cmyk') {
    const srcCmykId = cv.profile ?? DEFAULT_CMYK_PROFILE;
    const srcBytes = await loadProfileBytes(srcCmykId);
    // LittleCMS TYPE_CMYK_FLT expects ink percentages [0..100].
    const cmykPct = new Float32Array(cv.channels.map((v) => clamp(v, 0, 1) * 100));
    const rgb = await cmykFloatToRgbFloat(cmykPct, srcBytes, dstBytes, intent, bpc);
    return rgb01ToHex(rgb[0], rgb[1], rgb[2]);
  }
  if (cv.model === 'lab') {
    const rgb = await labFloatToRgbFloat(new Float32Array(cv.channels), dstBytes, intent, bpc);
    return rgb01ToHex(rgb[0], rgb[1], rgb[2]);
  }
  const rgb01: [number, number, number] = cv.model === 'hsl'
    ? hslToRgb01(cv.channels[0], cv.channels[1], cv.channels[2])
    : [clamp(cv.channels[0], 0, 1), clamp(cv.channels[1], 0, 1), clamp(cv.channels[2], 0, 1)];
  const srcProfile = cv.profile ?? workingProfile;
  if (srcProfile === workingProfile) return rgb01ToHex(rgb01[0], rgb01[1], rgb01[2]);
  const srcBytes = await loadProfileBytes(srcProfile);
  const converted = await convertRgbFloat(new Float32Array(rgb01), srcBytes, dstBytes, intent, bpc);
  return rgb01ToHex(converted[0], converted[1], converted[2]);
}

/**
 * Updates a ColorValue when the document's working profile is converted:
 * - `cmyk` and `lab` recipes preserve their exact channels & profile verbatim and only re-derive display `hex`.
 * - `rgb` and `hsl` recipes convert their channels into `dstProfile` and update `profile` + `hex`.
 */
export async function convertColorValueForWorkingProfile(
  cv: ColorValue,
  srcWorkingProfile: ProfileId,
  dstWorkingProfile: ProfileId,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<ColorValue> {
  if (cv.model === 'cmyk' || cv.model === 'lab') {
    const hex = await colorValueToDisplayHex(cv, dstWorkingProfile, intent, bpc);
    return { ...cv, hex };
  }
  const srcProfile = cv.profile ?? srcWorkingProfile;
  const [srcBytes, dstBytes] = await Promise.all([
    loadProfileBytes(srcProfile),
    loadProfileBytes(dstWorkingProfile),
  ]);
  const rgbIn: [number, number, number] = cv.model === 'hsl'
    ? hslToRgb01(cv.channels[0], cv.channels[1], cv.channels[2])
    : [clamp(cv.channels[0], 0, 1), clamp(cv.channels[1], 0, 1), clamp(cv.channels[2], 0, 1)];
  const rgbOut = srcProfile === dstWorkingProfile
    ? new Float32Array(rgbIn)
    : await convertRgbFloat(new Float32Array(rgbIn), srcBytes, dstBytes, intent, bpc);
  const hex = rgb01ToHex(rgbOut[0], rgbOut[1], rgbOut[2]);
  if (cv.model === 'hsl') {
    return { model: 'hsl', channels: rgb01ToHsl(rgbOut[0], rgbOut[1], rgbOut[2]), profile: dstWorkingProfile, hex };
  }
  return {
    model: 'rgb',
    channels: [roundTo(rgbOut[0], 4), roundTo(rgbOut[1], 4), roundTo(rgbOut[2], 4)],
    profile: dstWorkingProfile,
    hex,
  };
}

export interface InspectedColorChannels {
  color_value: ColorValue;
  display_hex: string;
  rgb: [number, number, number];
  hsl: [number, number, number];
  lab: [number, number, number];
  cmyk: [number, number, number, number];
  destination_profile: ProfileId;
  preserves_cmyk: boolean;
}

/** Computes RGB, HSL, CIE Lab and ICC-derived CMYK readouts for an object's paint. */
export async function inspectColorChannels(
  displayHex: string,
  colorValue: ColorValue | undefined,
  workingProfile: ProfileId,
  destinationCmykProfile: ProfileId = DEFAULT_CMYK_PROFILE,
  intent: RenderingIntent = 'relative-colorimetric',
  bpc = true,
): Promise<InspectedColorChannels> {
  const rgb01 = hexToRgb01(displayHex);
  const rgb255: [number, number, number] = [
    Math.round(rgb01[0] * 255),
    Math.round(rgb01[1] * 255),
    Math.round(rgb01[2] * 255),
  ];
  const hsl = rgb01ToHsl(rgb01[0], rgb01[1], rgb01[2]);
  const [workBytes, cmykBytes] = await Promise.all([
    loadProfileBytes(workingProfile),
    loadProfileBytes(destinationCmykProfile),
  ]);

  let lab: [number, number, number];
  if (colorValue?.model === 'lab') {
    lab = [roundTo(colorValue.channels[0], 2), roundTo(colorValue.channels[1], 2), roundTo(colorValue.channels[2], 2)];
  } else {
    const labArr = await rgbFloatToLab(new Float32Array(rgb01), workBytes, intent, bpc);
    lab = [roundTo(labArr[0], 2), roundTo(labArr[1], 2), roundTo(labArr[2], 2)];
  }

  let cmyk: [number, number, number, number];
  const sameCmykDest = colorValue?.model === 'cmyk' && (colorValue.profile ?? DEFAULT_CMYK_PROFILE) === destinationCmykProfile;
  if (sameCmykDest) {
    cmyk = [
      roundTo(colorValue.channels[0], 4),
      roundTo(colorValue.channels[1], 4),
      roundTo(colorValue.channels[2], 4),
      roundTo(colorValue.channels[3], 4),
    ];
  } else {
    const cmykPct = await rgbFloatToCmykFloat(new Float32Array(rgb01), workBytes, cmykBytes, intent, bpc);
    cmyk = [
      roundTo(cmykPct[0] / 100, 4),
      roundTo(cmykPct[1] / 100, 4),
      roundTo(cmykPct[2] / 100, 4),
      roundTo(cmykPct[3] / 100, 4),
    ];
  }

  const effectiveValue: ColorValue = colorValue ?? {
    model: 'rgb',
    channels: [roundTo(rgb01[0], 4), roundTo(rgb01[1], 4), roundTo(rgb01[2], 4)],
    profile: workingProfile,
    hex: displayHex.toLowerCase(),
  };

  return {
    color_value: effectiveValue,
    display_hex: displayHex.toLowerCase(),
    rgb: rgb255,
    hsl,
    lab,
    cmyk,
    destination_profile: destinationCmykProfile,
    preserves_cmyk: colorValue?.model === 'cmyk',
  };
}
