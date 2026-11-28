import type { DesignDoc } from '../types';
import {
  encodeExr,
  EXR_CHROMATICITIES_P3,
  EXR_CHROMATICITIES_REC2020,
  EXR_CHROMATICITIES_SRGB,
} from '../color/exrCodec';
import { resolveDocColor } from '../color/profiles';
import type { ProfileId } from '../color/types';
import { applyViewTransformRgba16 } from '../color/viewTransform';
import { composePrecisionDocument } from './precisionComposition';

/* High-precision export compositor & format router (PNG 16-bit, TIFF 16-bit RGB, CMYK TIFF, EXR half/float, lossless AVIF) (T6). */

export const HIGH_PRECISION_FORMATS = [
  'png16',
  'tiff16',
  'tiff-cmyk',
  'exr-half',
  'exr-float',
  'avif-lossless',
] as const;

export type HighPrecisionFormat = (typeof HIGH_PRECISION_FORMATS)[number];

export interface HighPrecisionExportOptions {
  format: HighPrecisionFormat;
  profilePolicy?: 'preserve' | 'convert';
  destinationProfile?: ProfileId;
  embedProfile?: boolean;
  /** 'master' keeps scene-linear > 1.0 float values (EXR); 'rendered' applies active view transform. */
  renderMode?: 'master' | 'rendered';
}

export interface HighPrecisionExportResult {
  bytes: Uint8Array;
  filename: string;
  mime: string;
  format: HighPrecisionFormat;
  depth: string;
  colorSpace: string;
  embeddedProfile: boolean;
  renderMode: 'master' | 'rendered';
}

function chromaticitiesFor(profile: ProfileId) {
  if (profile === 'builtin:display-p3') return EXR_CHROMATICITIES_P3;
  if (profile === 'builtin:rec2020') return EXR_CHROMATICITIES_REC2020;
  return EXR_CHROMATICITIES_SRGB;
}

function sanitizeBase(name: string): string {
  return (name || 'design').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'design';
}

/** Exports a document in a T6 high-precision format (EXR in pure-TS, PNG16/TIFF16/CMYK/AVIF via /x/io/encode). */
export async function exportDocHighPrecision(
  doc: DesignDoc,
  opts: HighPrecisionExportOptions,
): Promise<HighPrecisionExportResult> {
  const color = resolveDocColor(doc);
  const base = sanitizeBase(doc.name);
  const { rgba, width, height } = await composePrecisionDocument(doc);
  const hpLayer = [...doc.layers].reverse().find((l) => l.type === 'raster' && l.visible && l.develop);
  const viewTransform = hpLayer?.type === 'raster' ? hpLayer.develop?.viewTransform ?? 'standard-srgb-v1' : 'standard-srgb-v1';
  const renderMode = opts.renderMode ?? (opts.format.startsWith('exr-') ? 'master' : 'rendered');

  if (opts.format === 'exr-half' || opts.format === 'exr-float') {
    const pixelType = opts.format === 'exr-float' ? 'float' : 'half';
    let outRgba = rgba;
    if (renderMode === 'rendered') {
      const u16 = applyViewTransformRgba16(rgba, viewTransform);
      outRgba = new Float32Array(u16.length);
      for (let i = 0; i < u16.length; i++) outRgba[i] = u16[i] / 65535;
    }
    const bytes = encodeExr(outRgba, width, height, {
      pixelType,
      compress: true,
      chromaticities: chromaticitiesFor(opts.destinationProfile ?? color.workingProfile),
    });
    return {
      bytes,
      filename: `${base}.exr`,
      mime: 'image/x-exr',
      format: opts.format,
      depth: pixelType === 'float' ? '32-bit-float' : '16-bit-half',
      colorSpace: 'RGB-Linear',
      embeddedProfile: true,
      renderMode,
    };
  }

  // Convert scene-linear Float32 -> display-referred 16-bit RGBA via the layer's view transform
  const rgba16 = applyViewTransformRgba16(rgba, viewTransform);
  const destProfile = opts.format === 'tiff-cmyk'
    ? (opts.destinationProfile ?? 'builtin:cmyk-fogra39')
    : (opts.profilePolicy === 'convert' && opts.destinationProfile ? opts.destinationProfile : color.workingProfile);
  const embed = opts.embedProfile !== false;

  const params = new URLSearchParams({
    format: opts.format,
    width: String(width),
    height: String(height),
    profile: destProfile,
    embed: embed ? '1' : '0',
  });
  const bodyBytes = new Uint8Array(rgba16.byteLength);
  bodyBytes.set(new Uint8Array(rgba16.buffer, rgba16.byteOffset, rgba16.byteLength));
  const res = await fetch(`/x/io/encode?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bodyBytes,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.error?.message ?? `High-precision encode failed (${res.status}).`);
  }
  const encoded = new Uint8Array(await res.arrayBuffer());
  const ext = opts.format === 'png16' ? 'png' : opts.format === 'avif-lossless' ? 'avif' : 'tiff';
  return {
    bytes: encoded,
    filename: `${base}.${ext}`,
    mime: res.headers.get('content-type') || 'application/octet-stream',
    format: opts.format,
    depth: res.headers.get('x-ogs-depth') || '16-bit',
    colorSpace: res.headers.get('x-ogs-colorspace') || 'RGB',
    embeddedProfile: res.headers.get('x-ogs-embedded-profile') === '1',
    renderMode,
  };
}
