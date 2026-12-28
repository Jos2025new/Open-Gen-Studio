import type { PrimSpec } from './design/primitives';
import type { MarkerKind } from './design/markers';
import type { ObjectMeta } from './objectMeta';
import type { TokenRef } from './libraryTypes';
import type { ColorValue, TextRun } from './color/paintTypes';

/** One colour stop of an editable gradient: colour as #rrggbb and alpha 0–1 (SVG stop-color and stop-opacity). */
export interface GradientStop { id?: string; offset: number; color: string; alpha: number; colorToken?: TokenRef; colorValue?: ColorValue }

/**
 * An editable gradient in PAGE coordinates. Linear: start (x1,y1) to end (x2,y2). Radial: centre (x1,y1) and a point
 * on the radius (x2,y2). The shape turns these into its own coordinates when it paints (design/gradientPaint.ts).
 */
export interface GradientPaint {
  kind: 'linear' | 'radial';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: GradientStop[];
}

/** A vector shape. Look fields are optional: shapes saved before them keep their look (design/shapeLook.ts). */
export interface ShapeSpec extends ObjectMeta {
  type: 'rect' | 'ellipse' | 'line' | 'path';
  /** path: SVG path data in absolute commands, in its own coordinates (`box0`), mapped onto x/y/w/h. */
  d?: string;
  box0?: { x: number; y: number; w: number; h: number };
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string | null;
  stroke: string | null;
  /** Exact managed color recipe for fill/stroke (RGB/HSL/Lab/CMYK + profile); absent = legacy hex in working profile. */
  fillColor?: ColorValue;
  strokeColor?: ColorValue;
  strokeWidth: number;
  fillToken?: TokenRef;
  strokeToken?: TokenRef;
  radiusToken?: TokenRef;
  widthToken?: TokenRef;
  /** fill-opacity / stroke-opacity (0–1) as in SVG; absent = 1, so older documents are unchanged. */
  fillOpacity?: number;
  strokeOpacity?: number;
  /** Legacy single corner radius; `rx`/`ry` win when set (one set copies to the other, as in SVG). */
  radius: number;
  rx?: number;
  ry?: number;
  /** Corner smoothing of a rectangle, 0–1 (the iOS squircle; design/shapeLook.ts). Absent = round corners as before. */
  smooth?: number;
  join?: 'miter' | 'round' | 'bevel';
  cap?: 'butt' | 'round' | 'square';
  miter?: number;
  /** Dash pattern and offset in stroke widths. */
  dash?: number[];
  dashOffset?: number;
  /** Clipping mask (design/clipGeometry.ts): id of the shape whose outline this one is shown through. Absent = not clipped. */
  clipBy?: string;
  /** This shape is a clip path: its outline cuts others and it is not painted itself. */
  isClip?: true;
  /** When true on a clip shape, masks everything outside the clip outline instead of inside. */
  clipInverted?: boolean;
  /** Optional Canva-style template placeholder metadata (image or text slot). */
  placeholder?: { kind: 'image' | 'text'; label?: string; fit?: 'cover' | 'contain' };
  /** Optional non-destructive live boolean definition: sources remain editable and recompute the outline. */
  liveBoolean?: { op: 'union' | 'subtract' | 'intersect' | 'exclude'; sources: Array<ShapeSpec & { id: string }> };
  /** Even-odd fill rule (SVG fill-rule); absent = nonzero. */
  fillRule?: 'evenodd';
  /** Stroke alignment on closed shapes (rect, ellipse, closed path); absent = centered on the edge, as before. */
  strokeAlign?: 'inside' | 'outside';
  /** 'stroke': stroke painted under the fill. */
  paintOrder?: 'stroke';
  /** Gaussian blur σ in page px (Inkscape's stdDeviation); the panel shows it as Inkscape's blur %. */
  blur?: number;
  /** Rectangle/ellipse turned or skewed: the linear part [a, b, c, d] about the shape's centre (design/shapeTransform.ts). */
  rot?: [number, number, number, number];
  /** Path node types as Inkscape's sodipodi:nodetypes (c cusp, s smooth, z symmetric; design/pathNodes.ts). */
  nodeTypes?: string;
  /** Parametric primitive (design/primitives.ts): its parameters; `d` is rebuilt from them. Absent = plain path. */
  prim?: PrimSpec;
  /** Editable gradient paint; when set it replaces `fill` / `stroke` as the paint (design/gradientPaint.ts). */
  fillGradient?: GradientPaint;
  strokeGradient?: GradientPaint;
  /** Arrowheads at the first and last point of a line or path (design/markers.ts). Absent = none. */
  markerStart?: MarkerKind;
  markerEnd?: MarkerKind;
  /** Stroke width follows the shape's scale (paths); absent = the stroke keeps its width when scaled. */
  scaleStroke?: boolean;
}

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type TextListStyle = 'none' | 'bullet' | 'number' | 'check';
export type TextAlign =
  | 'left'
  | 'center'
  | 'right'
  | 'justify-left'
  | 'justify-center'
  | 'justify-right'
  | 'justify-all';
export type SingleWordAlign = 'left' | 'center' | 'right' | 'full';

/** Optional Illustrator-style justification settings (absent = implicit defaults). */
export interface TextJustification {
  /** Word spacing [min, opt, max] in % of natural space width (default [80, 100, 125]). */
  wordSpacing?: [number, number, number];
  /** Letter spacing [min, opt, max] in % of fontSize (default [-5, 0, 5]). */
  letterSpacing?: [number, number, number];
  /** Horizontal glyph scale [min, opt, max] in % (default [97, 100, 103]). */
  glyphScale?: [number, number, number];
  /** Auto-leading in % (default 120). */
  autoLeading?: number;
  /** Single-word line alignment in justified paragraphs (default 'left'). */
  singleWord?: SingleWordAlign;
}

/** Optional paragraph indents and spacing in pt (absent = all 0). */
export interface TextParagraphStyle {
  /** Left indent in pt. */
  indentLeft?: number;
  /** Right indent in pt. */
  indentRight?: number;
  /** First-line indent in pt (negative = hanging indent). */
  firstLine?: number;
  /** Space before paragraph in pt (between consecutive paragraphs). */
  spaceBefore?: number;
  /** Space after paragraph in pt (between consecutive paragraphs). */
  spaceAfter?: number;
}

/** Optional text-style fields (absent = off / as typed, so older text is unchanged); see design/textLayout.ts. */
export interface TextExtras {
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  textCase?: 'upper' | 'lower' | 'title';
  /** Semantic heading level (1–6); absent = body text. Drives Outline & PDF /Outlines bookmarks. */
  headingLevel?: HeadingLevel;
  /** Paragraph list style; absent or 'none' = plain paragraph. */
  listStyle?: TextListStyle;
  /** Paragraph indentation level (0..6). */
  indent?: number;
  /** Interactive hyperlink (https://..., mailto:..., or #page:<pageId>) exported as PDF /Annot /Subtype /Link. */
  href?: string;
  /** Optional justification limits (absent = Illustrator defaults). */
  justification?: TextJustification;
  /** Optional paragraph indents & spacing in pt (absent = 0). */
  paragraph?: TextParagraphStyle;
  colorOpacity?: number;
  colorValue?: ColorValue;
  /** Styled character ranges addressable by stable id (T2). */
  runs?: TextRun[];
  colorToken?: TokenRef;
  fontFamilyToken?: TokenRef;
  fontSizeToken?: TokenRef;
}
