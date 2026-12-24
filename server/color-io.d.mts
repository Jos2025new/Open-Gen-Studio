export type TiffCompression = 'none' | 'lzw' | 'deflate' | 'jpeg';

export interface EncodeHighPrecisionInput {
  rawRgba16: Uint16Array | Uint8Array;
  width: number;
  height: number;
  format: 'png16' | 'tiff16' | 'tiff-cmyk' | 'avif-lossless' | 'webp';
  destinationProfile?: string;
  embedProfile?: boolean;
  dpi?: number;
  compression?: TiffCompression;
  quality?: number;
  root?: string;
}

export interface EncodeHighPrecisionOutput {
  buffer: Uint8Array;
  mime: string;
  ext: string;
  depth: string;
  colorSpace: string;
  embeddedProfile: boolean;
  compression?: TiffCompression;
  capabilityNote: string;
}

export function encodeHighPrecisionBuffer(input: EncodeHighPrecisionInput): Promise<EncodeHighPrecisionOutput>;
import type { IncomingMessage, ServerResponse } from 'node:http';

export function createColorIoMiddleware(options?: { port?: number; root?: string }):
  (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;

export const localColorIo: import('vite').Plugin;
