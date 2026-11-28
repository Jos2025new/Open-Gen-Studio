export interface EncodeHighPrecisionInput {
  rawRgba16: Uint16Array | Uint8Array;
  width: number;
  height: number;
  format: 'png16' | 'tiff16' | 'tiff-cmyk' | 'avif-lossless' | 'webp';
  destinationProfile?: string;
  embedProfile?: boolean;
  root?: string;
}

export interface EncodeHighPrecisionOutput {
  buffer: Uint8Array;
  mime: string;
  ext: string;
  depth: string;
  colorSpace: string;
  embeddedProfile: boolean;
  capabilityNote: string;
}

export function encodeHighPrecisionBuffer(input: EncodeHighPrecisionInput): Promise<EncodeHighPrecisionOutput>;
