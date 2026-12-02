/* Non-destructive RAW / EXR development types (T5). */

export const VIEW_TRANSFORMS = [
  'standard-srgb-v1',
  'agx-inset-v1',
  'aces-1.3-odt-srgb-v1',
] as const;

export type ViewTransformId = (typeof VIEW_TRANSFORMS)[number];

export const RAW_IMPORT_FORMATS = ['dng', 'raw', 'exr'] as const;
export type RawImportFormat = (typeof RAW_IMPORT_FORMATS)[number];

export const DEVELOP_SOURCE_FORMATS = ['dng', 'raw', 'exr', 'raster'] as const;
export type DevelopSourceFormat = (typeof DEVELOP_SOURCE_FORMATS)[number];

export interface DevelopSettings {
  version: 1;
  /** Content-addressed SHA-256 of the immutable source bytes stored in blobDb under `raw:<sourceHash>`. */
  sourceHash: string;
  sourceFormat: DevelopSourceFormat;
  sourceName?: string;
  /** Exposure compensation in stops (EV), typically [-5, +5]. */
  exposureEv: number;
  /** White balance color temperature in Kelvin [2000..12000], neutral 6500K. */
  temperatureK: number;
  /** White balance green-magenta tint [-100..100], neutral 0. */
  tint: number;
  /** Highlight recovery / rolloff [-100..100], negative recovers >1.0 highlights. */
  highlights: number;
  /** Shadow lift / crush [-100..100]. */
  shadows: number;
  /** Mid-gray pivot contrast [-100..100]. */
  contrast: number;
  /** Named, versioned display view transform. */
  viewTransform: ViewTransformId;
}

export const DEFAULT_DEVELOP_SETTINGS: Omit<DevelopSettings, 'sourceHash' | 'sourceFormat'> = {
  version: 1,
  exposureEv: 0,
  temperatureK: 6500,
  tint: 0,
  highlights: 0,
  shadows: 0,
  contrast: 0,
  viewTransform: 'agx-inset-v1',
};

export interface DevelopLayerRecord {
  layerId: string;
  width: number;
  height: number;
  settings: DevelopSettings;
}
