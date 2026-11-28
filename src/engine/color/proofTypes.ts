import type { ProfileId, RenderingIntent } from './types';

/* Soft-proof and gamut-warning view state types (T3). Ephemeral per-document view state; never alters normal exports. */

export interface ProofViewState {
  enabled: boolean;
  gamutWarning: boolean;
  proofProfile: ProfileId;
  intent: RenderingIntent;
  bpc: boolean;
  alarmColor: string;
}

export const DEFAULT_PROOF_VIEW: ProofViewState = {
  enabled: false,
  gamutWarning: false,
  proofProfile: 'builtin:cmyk-fogra39',
  intent: 'relative-colorimetric',
  bpc: true,
  alarmColor: '#ff00d4',
};

export interface ProofLut33 {
  key: string;
  size: 33;
  /** Packed RGBA8 (33*33*33*4 = 143,748 bytes): RGB = proofed display sRGB [0..255], A = out-of-gamut [0 or 255]. */
  data: Uint8Array;
}
