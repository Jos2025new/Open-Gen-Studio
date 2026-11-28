declare module 'lcms-wasm' {
  export interface LcmsInstance {
    cmsOpenProfileFromMem(data: Uint8Array, size: number): number;
    cmsCloseProfile(hProfile: number): number;
    cmsCreate_sRGBProfile(): number;
    cmsCreateXYZProfile(): number;
    cmsCreateLab4Profile(whitePointPtr: number): number;
    cmsGetHeaderRenderingIntent(hProfile: number): number;
    cmsGetProfileInfoASCII(hProfile: number, info: number, languageCode: string, countryCode: string): string;
    cmsGetColorSpace(hProfile: number): number;
    cmsGetColorSpaceASCII(hProfile: number): string;
    cmsFormatterForColorspaceOfProfile(hProfile: number, nBytes: number, lIsFloat: number): number;
    cmsCreateTransform(
      hInput: number,
      inputFormat: number,
      hOutput: number,
      outputFormat: number,
      intent: number,
      flags: number,
    ): number;
    cmsCreateProofingTransform(
      hInput: number,
      inputFormat: number,
      hOutput: number,
      outputFormat: number,
      proofing: number,
      intent: number,
      proofingIntent: number,
      flags: number,
    ): number;
    cmsDeleteTransform(transform: number): void;
    cmsGetTransformInputFormat(transform: number): number;
    cmsGetTransformOutputFormat(transform: number): number;
    cmsDoTransform(
      transform: number,
      input: Uint8Array | Uint16Array | Float32Array,
      pixelCount: number,
    ): Uint8Array | Uint16Array | Float32Array;
  }

  export interface LcmsInstantiateOptions {
    locateFile?: (path: string, prefix?: string) => string;
  }

  export default function instantiate(opts?: LcmsInstantiateOptions): Promise<LcmsInstance>;

  export const cmsInfoDescription: number;
  export const cmsInfoManufacturer: number;
  export const cmsInfoModel: number;
  export const cmsInfoCopyright: number;

  export const INTENT_PERCEPTUAL: number;
  export const INTENT_RELATIVE_COLORIMETRIC: number;
  export const INTENT_SATURATION: number;
  export const INTENT_ABSOLUTE_COLORIMETRIC: number;

  export const cmsFLAGS_BLACKPOINTCOMPENSATION: number;
  export const cmsFLAGS_GAMUTCHECK: number;
  export const cmsFLAGS_SOFTPROOFING: number;

  export const TYPE_RGB_8: number;
  export const TYPE_RGBA_8: number;
  export const TYPE_RGB_16: number;
  export const TYPE_RGBA_16: number;
  export const TYPE_CMYK_8: number;
  export const TYPE_CMYK_16: number;
  export const TYPE_GRAY_8: number;
  export const TYPE_GRAY_16: number;

  export const PT_GRAY: number;
  export const PT_RGB: number;
  export const PT_CMYK: number;
  export const PT_Lab: number;
  export const PT_XYZ: number;

  export function FLOAT_SH(n: number): number;
  export function COLORSPACE_SH(n: number): number;
  export function CHANNELS_SH(n: number): number;
  export function EXTRA_SH(n: number): number;
  export function BYTES_SH(n: number): number;
}

declare module 'lcms-wasm/dist/lcms.wasm?url' {
  const url: string;
  export default url;
}
