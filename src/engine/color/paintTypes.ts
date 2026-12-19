import type { ProfileId } from './types';

/* Exact per-object color values, text runs and CMYK separation policy (T2). */

export const COLOR_MODELS = ['rgb', 'hsl', 'lab', 'cmyk'] as const;
export type ColorModel = typeof COLOR_MODELS[number];

export interface ColorValue {
  model: ColorModel;
  /**
   * Channel values in canonical units:
   * - rgb:  [R, G, B] in 0..1
   * - hsl:  [H (0..360), S (0..100), L (0..100)]
   * - lab:  [L* (0..100), a* (-128..127), b* (-128..127)]
   * - cmyk: [C, M, Y, K] in 0..1 (normalized ink fractions)
   */
  channels: number[];
  /** Profile governing these channel values (e.g. `builtin:cmyk-fogra39` for CMYK, `builtin:display-p3` for RGB). */
  profile?: ProfileId;
  /** Cached display hex in the document's working RGB space. */
  hex?: string;
}

/** A styled character range within a TextLayer, addressable by stable `id`. */
export interface TextRun {
  id: string;
  start: number;
  end: number;
  color?: string;
  colorValue?: ColorValue;
  colorOpacity?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  href?: string;
}

export const PAINT_SLOTS = ['text', 'fill', 'stroke', 'fill_stop', 'stroke_stop'] as const;
export type PaintSlot = typeof PAINT_SLOTS[number];

export interface PaintTarget {
  layer: string;
  shape?: string;
  run?: string;
  slot: PaintSlot;
  stop_id?: string;
  stop_index?: number;
}

/** Truthful declaration of which operations preserve original CMYK separations vs convert to working RGB. */
export const CMYK_SEPARATION_POLICY = {
  preserved_in: [
    'vector.fill',
    'vector.stroke',
    'gradient.stop',
    'text.color',
    'text.run',
    'save_reopen',
    'undo_redo',
    'document_profile_convert',
    'pdf_x4_export',
  ] as readonly string[],
  converted_to_working_rgb_in: [
    'canvas_2d_preview',
    'rasterize',
    'flatten',
    'merge_down',
    'brush_paint',
    'png_webp_svg_export',
  ] as readonly string[],
} as const;
