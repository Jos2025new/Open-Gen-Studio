/* Document, asset, layer and ICC profile color management types (T1+). */

export type ColorSpaceKind = 'RGB' | 'CMYK' | 'GRAY' | 'LAB';

export type RenderingIntent =
  | 'perceptual'
  | 'relative-colorimetric'
  | 'saturation'
  | 'absolute-colorimetric';

export type ColorPrecision = '8-bit' | '16-bit' | '32-bit-float';

export type MissingProfilePolicy = 'assume-srgb' | 'assume-working' | 'ask';

export type BuiltinProfileId =
  | 'builtin:srgb'
  | 'builtin:display-p3'
  | 'builtin:rec2020'
  | 'builtin:adobe-compat'
  | 'builtin:prophoto'
  | 'builtin:cmyk-fogra39';

/** Built-in profile (`builtin:<slug>`) or content-addressed custom profile (`icc:<sha256>`). */
export type ProfileId = BuiltinProfileId | `icc:${string}`;

export interface ProfileSummary {
  id: ProfileId;
  sha256: string;
  name: string;
  space: ColorSpaceKind;
  pcs: 'XYZ' | 'LAB' | 'OTHER';
  builtin: boolean;
  bytes: number;
  /** Default header rendering intent from the ICC profile. */
  headerIntent: RenderingIntent;
}

export interface DocColorSettings {
  workingProfile: ProfileId;
  /** Source profile carried from the originating/imported image, if any. */
  sourceProfile?: ProfileId;
  sourceProfileName?: string;
  precision: ColorPrecision;
  missingProfilePolicy: MissingProfilePolicy;
  intent: RenderingIntent;
  bpc: boolean;
  /** Custom profile metadata dependencies stored alongside the document (bytes live in blobDb `icc:<sha256>`). */
  profileDeps?: ProfileSummary[];
}

export interface AssetColorMeta {
  profileId?: ProfileId;
  profileName?: string;
  space: ColorSpaceKind;
  tagged: boolean;
  sha256?: string;
}

export interface LayerColorMeta {
  sourceProfile?: ProfileId;
  sourceProfileName?: string;
  workingProfile?: ProfileId;
}

export const COLOR_PRECISIONS = ['8-bit', '16-bit', '32-bit-float'] as const;
export const MISSING_PROFILE_POLICIES = ['assume-srgb', 'assume-working', 'ask'] as const;
export const RENDERING_INTENTS = [
  'perceptual',
  'relative-colorimetric',
  'saturation',
  'absolute-colorimetric',
] as const;

export const DEFAULT_DOC_COLOR: DocColorSettings = {
  workingProfile: 'builtin:srgb',
  precision: '8-bit',
  missingProfilePolicy: 'assume-srgb',
  intent: 'relative-colorimetric',
  bpc: true,
};
