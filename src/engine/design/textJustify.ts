import type { SingleWordAlign, TextAlign, TextJustification, TextParagraphStyle } from '../shapeSpec';

export const PT_TO_PX = 96 / 72;
export const PX_TO_PT = 72 / 96;

export const TEXT_ALIGN_OPTIONS: ReadonlyArray<{ value: TextAlign; label: string }> = [
  { value: 'left', label: 'Align left' },
  { value: 'center', label: 'Align center' },
  { value: 'right', label: 'Align right' },
  { value: 'justify-left', label: 'Justify left' },
  { value: 'justify-center', label: 'Justify center' },
  { value: 'justify-right', label: 'Justify right' },
  { value: 'justify-all', label: 'Justify all lines' },
];

export const TEXT_ALIGNS = TEXT_ALIGN_OPTIONS.map((o) => o.value) as [TextAlign, ...TextAlign[]];

export interface ResolvedJustification {
  wordSpacing: [number, number, number];
  letterSpacing: [number, number, number];
  glyphScale: [number, number, number];
  singleWord: SingleWordAlign;
}

export interface ResolvedParagraph {
  indentLeft: number;
  indentRight: number;
  firstLine: number;
  spaceBefore: number;
  spaceAfter: number;
}

export const DEFAULT_JUSTIFICATION: ResolvedJustification = {
  wordSpacing: [80, 100, 125],
  letterSpacing: [-5, 0, 5],
  glyphScale: [100, 100, 100],
  singleWord: 'left',
};

const DEFAULT_PARAGRAPH: ResolvedParagraph = {
  indentLeft: 0,
  indentRight: 0,
  firstLine: 0,
  spaceBefore: 0,
  spaceAfter: 0,
};

export function isJustifyAlign(align: TextAlign | undefined): boolean {
  return align === 'justify-left'
    || align === 'justify-center'
    || align === 'justify-right'
    || align === 'justify-all';
}

export function lastLineAlignOf(align: TextAlign | undefined): 'left' | 'center' | 'right' | 'full' {
  switch (align) {
    case 'center':
    case 'justify-center':
      return 'center';
    case 'right':
    case 'justify-right':
      return 'right';
    case 'justify-all':
      return 'full';
    default:
      return 'left';
  }
}

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(lo, Math.min(hi, n));
}

function normalizeTriple(
  raw: readonly [number, number, number] | undefined,
  def: readonly [number, number, number],
  lo: number,
  hi: number,
): [number, number, number] {
  if (!raw || raw.length < 3) return [def[0], def[1], def[2]];
  let a = clampNum(raw[0], lo, hi, def[0]);
  let b = clampNum(raw[1], lo, hi, def[1]);
  let c = clampNum(raw[2], lo, hi, def[2]);
  if (a > c) [a, c] = [c, a];
  b = Math.max(a, Math.min(c, b));
  return [a, b, c];
}

export function resolveJustification(j?: TextJustification): ResolvedJustification {
  if (!j) return DEFAULT_JUSTIFICATION;
  const sw = j.singleWord === 'center' || j.singleWord === 'right' || j.singleWord === 'full' ? j.singleWord : 'left';
  return {
    wordSpacing: normalizeTriple(j.wordSpacing, DEFAULT_JUSTIFICATION.wordSpacing, 0, 1000),
    letterSpacing: normalizeTriple(j.letterSpacing, DEFAULT_JUSTIFICATION.letterSpacing, -50, 200),
    glyphScale: normalizeTriple(j.glyphScale, DEFAULT_JUSTIFICATION.glyphScale, 10, 400),
    singleWord: sw,
  };
}

export function resolveParagraph(p?: TextParagraphStyle): ResolvedParagraph {
  if (!p) return DEFAULT_PARAGRAPH;
  return {
    indentLeft: clampNum(p.indentLeft, 0, 2000, 0),
    indentRight: clampNum(p.indentRight, 0, 2000, 0),
    firstLine: clampNum(p.firstLine, -2000, 2000, 0),
    spaceBefore: clampNum(p.spaceBefore, 0, 2000, 0),
    spaceAfter: clampNum(p.spaceAfter, 0, 2000, 0),
  };
}

function sameTriple(a: readonly [number, number, number], b: readonly [number, number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function isDefaultJustification(j?: TextJustification): boolean {
  if (!j) return true;
  const r = resolveJustification(j);
  return sameTriple(r.wordSpacing, DEFAULT_JUSTIFICATION.wordSpacing)
    && sameTriple(r.letterSpacing, DEFAULT_JUSTIFICATION.letterSpacing)
    && sameTriple(r.glyphScale, DEFAULT_JUSTIFICATION.glyphScale)
    && r.singleWord === DEFAULT_JUSTIFICATION.singleWord;
}

export function isDefaultParagraph(p?: TextParagraphStyle): boolean {
  if (!p) return true;
  const r = resolveParagraph(p);
  return r.indentLeft === 0
    && r.indentRight === 0
    && r.firstLine === 0
    && r.spaceBefore === 0
    && r.spaceAfter === 0;
}

/** Return undefined when all settings match defaults; omit unchanged fields otherwise. */
export function cleanJustification(j?: TextJustification): TextJustification | undefined {
  if (!j) return undefined;
  const r = resolveJustification(j);
  const out: TextJustification = {};
  if (!sameTriple(r.wordSpacing, DEFAULT_JUSTIFICATION.wordSpacing)) out.wordSpacing = r.wordSpacing;
  if (!sameTriple(r.letterSpacing, DEFAULT_JUSTIFICATION.letterSpacing)) out.letterSpacing = r.letterSpacing;
  if (!sameTriple(r.glyphScale, DEFAULT_JUSTIFICATION.glyphScale)) out.glyphScale = r.glyphScale;
  if (r.singleWord !== DEFAULT_JUSTIFICATION.singleWord) out.singleWord = r.singleWord;
  return Object.keys(out).length ? out : undefined;
}

/** Return undefined when all paragraph fields are 0; omit 0 fields otherwise. */
export function cleanParagraph(p?: TextParagraphStyle): TextParagraphStyle | undefined {
  if (!p) return undefined;
  const r = resolveParagraph(p);
  const out: TextParagraphStyle = {};
  if (r.indentLeft !== 0) out.indentLeft = r.indentLeft;
  if (r.indentRight !== 0) out.indentRight = r.indentRight;
  if (r.firstLine !== 0) out.firstLine = r.firstLine;
  if (r.spaceBefore !== 0) out.spaceBefore = r.spaceBefore;
  if (r.spaceAfter !== 0) out.spaceAfter = r.spaceAfter;
  return Object.keys(out).length ? out : undefined;
}

const graphemeSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

/** Split text into grapheme clusters (preserving combining marks and emoji) when Intl.Segmenter exists. */
export function splitGraphemes(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    const out: string[] = [];
    for (const seg of graphemeSegmenter.segment(text)) out.push(seg.segment);
    return out;
  }
  return Array.from(text);
}

/** Single predicate for stretchable word spaces (excludes em-space U+2003 list/tab indents). */
const WORD_SPACE_RE = /([ \u00a0]+)/;
const IS_WORD_SPACE_CHAR = (ch: string) => ch === ' ' || ch === '\u00a0';

/** Length of a leading list marker (e.g. `"• "`, `"1. "`, `"☐ "`, `"☑ "`) so its trailing space is never stretched. */
export function listMarkerEnd(line: string, listStyle?: string): number {
  if (!listStyle || listStyle === 'none') return 0;
  const m = /^([\t \u2003]*(?:• |\d+\. |☐ |☑ ))/.exec(line);
  return m ? m[1].length : 0;
}

function countWordSpaces(line: string, skipPrefix = 0): number {
  let count = 0;
  for (let i = skipPrefix; i < line.length; i++) {
    if (IS_WORD_SPACE_CHAR(line[i])) count++;
  }
  return count;
}

function countLetterGaps(line: string): number {
  return Math.max(0, splitGraphemes(line).length - 1);
}

export interface SpacedPiece {
  text: string;
  isSpace: boolean;
  /** Number of stretchable word spaces in this piece (only when `isSpace`). */
  spaceCount: number;
  /** Character offset from the start of the line. */
  offset: number;
  /** True if this is the final piece of the line (no trailing letter gap). */
  isLastInLine: boolean;
}

/** Iterate word tokens (when `extraLetterSpace === 0`) or grapheme clusters (otherwise) with one shared loop. */
export function forEachSpacedPiece(
  text: string,
  extraLetterSpace: number,
  fn: (piece: SpacedPiece) => void,
  opts?: { isSegmentEnd?: boolean; baseOffset?: number; skipPrefix?: number },
): void {
  if (!text) return;
  const isSegmentEnd = opts?.isSegmentEnd ?? true;
  const skipPrefix = opts?.skipPrefix ?? 0;
  let offset = opts?.baseOffset ?? 0;
  if (Math.abs(extraLetterSpace) <= 1e-4) {
    const parts = text.split(WORD_SPACE_RE);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      const isSpace = IS_WORD_SPACE_CHAR(part[0]);
      const stretchable = isSpace ? Math.max(0, offset + part.length - Math.max(offset, skipPrefix)) : 0;
      fn({ text: part, isSpace, spaceCount: stretchable, offset, isLastInLine: isSegmentEnd && i === parts.length - 1 });
      offset += part.length;
    }
    return;
  }
  const graphemes = splitGraphemes(text);
  for (let i = 0; i < graphemes.length; i++) {
    const g = graphemes[i];
    const isSpace = g.length === 1 && IS_WORD_SPACE_CHAR(g);
    const stretchable = isSpace && offset >= skipPrefix ? 1 : 0;
    fn({ text: g, isSpace, spaceCount: stretchable, offset, isLastInLine: isSegmentEnd && i === graphemes.length - 1 });
    offset += g.length;
  }
}

export interface LineJustification {
  mode: 'left' | 'center' | 'right' | 'justify';
  /** Extra space added to each word space character (caller's unit: px or pt). */
  extraWordSpace: number;
  /** Extra space added between grapheme clusters (caller's unit: px or pt). */
  extraLetterSpace: number;
  /** Horizontal glyph scale factor (1 = 100%). */
  glyphScaleX: number;
  /** Final width of the line after spacing & scaling. */
  renderedWidth: number;
  /** Offset from the line's left edge where drawing begins. */
  offsetX: number;
  /** True if remaining slack could not fit within [min, opt, max] limits. */
  violation: boolean;
}

export interface JustifyInput {
  text: string;
  naturalWidth: number;
  spaceWidth: number;
  targetWidth: number;
  align: TextAlign;
  justification?: TextJustification;
  isLastLineOfParagraph: boolean;
  fontSize: number;
  /** Leading list marker length whose trailing space must not be stretched. */
  skipPrefix?: number;
}

export function needsJustifyTransform(just: LineJustification): boolean {
  return Math.abs(just.extraWordSpace) > 1e-4
    || Math.abs(just.extraLetterSpace) > 1e-4
    || Math.abs(just.glyphScaleX - 1) > 1e-4;
}

function unstretched(
  mode: 'left' | 'center' | 'right',
  renderedWidth: number,
  targetWidth: number,
  extraWordSpace = 0,
  extraLetterSpace = 0,
  glyphScaleX = 1,
): LineJustification {
  const finiteTarget = Number.isFinite(targetWidth) && targetWidth > 0;
  const offsetX = !finiteTarget || mode === 'left'
    ? 0
    : mode === 'center'
      ? (targetWidth - renderedWidth) / 2
      : targetWidth - renderedWidth;
  return { mode, extraWordSpace, extraLetterSpace, glyphScaleX, renderedWidth, offsetX, violation: false };
}

/**
 * Illustrator-style single-line justification:
 * 1) Word spaces within [min, opt, max]%.
 * 2) Letter spacing within [min, opt, max]% of fontSize.
 * 3) Horizontal glyph scaling within [min, opt, max]%.
 * Last line of a paragraph keeps optimal density and is NOT stretched unless `align === 'justify-all'`.
 */
export function computeLineJustification(input: JustifyInput): LineJustification {
  const { text, naturalWidth, spaceWidth, targetWidth, align, justification, isLastLineOfParagraph, fontSize } = input;
  const safeW = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : 0;

  if (!isJustifyAlign(align)) {
    const mode = align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
    return unstretched(mode, safeW, targetWidth);
  }
  if (!text.trim() || !Number.isFinite(targetWidth) || targetWidth <= 0) {
    return unstretched('left', safeW, targetWidth);
  }

  const lastMode = lastLineAlignOf(align);
  const gaps = countWordSpaces(text, input.skipPrefix ?? 0);
  const letterGaps = countLetterGaps(text);
  const j = resolveJustification(justification);

  const safeFont = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 1;
  const safeSpace = Number.isFinite(spaceWidth) && spaceWidth > 0.01 ? spaceWidth : safeFont * 0.25;

  const wMin = (j.wordSpacing[0] / 100 - 1) * safeSpace;
  const wOpt = (j.wordSpacing[1] / 100 - 1) * safeSpace;
  const wMax = (j.wordSpacing[2] / 100 - 1) * safeSpace;
  const lMin = (j.letterSpacing[0] / 100) * safeFont;
  const lOpt = (j.letterSpacing[1] / 100) * safeFont;
  const lMax = (j.letterSpacing[2] / 100) * safeFont;
  const sMin = j.glyphScale[0] / 100;
  const sOpt = j.glyphScale[1] / 100;
  const sMax = j.glyphScale[2] / 100;

  let extraWord = gaps > 0 ? wOpt : 0;
  let extraLetter = letterGaps > 0 ? lOpt : 0;
  let scale = sOpt;
  const widthNow = () => (safeW + gaps * extraWord + letterGaps * extraLetter) * scale;

  // Last line of a paragraph keeps optimum spacing without stretching (unless justify-all).
  if (isLastLineOfParagraph && align !== 'justify-all') {
    const mode = lastMode === 'full' ? 'left' : lastMode;
    return unstretched(mode, widthNow(), targetWidth, extraWord, extraLetter, scale);
  }

  // Single-word line handling.
  if (gaps === 0 && j.singleWord !== 'full') {
    return unstretched(j.singleWord, widthNow(), targetWidth, extraWord, extraLetter, scale);
  }

  let remaining = targetWidth - widthNow();
  const dir = remaining > 1e-4 ? 1 : remaining < -1e-4 ? -1 : 0;
  let violation = false;

  if (dir !== 0) {
    let absRem = Math.abs(remaining);
    const applyTier = (slots: number, headroom: number, apply: (delta: number) => void) => {
      if (absRem <= 1e-4 || slots <= 0 || headroom <= 0) return;
      const take = Math.min(absRem, slots * headroom * scale);
      if (take > 0) {
        apply(dir * (take / (slots * scale)));
        absRem -= take;
      }
    };

    // 1) Word spacing → 2) Letter spacing → 3) Horizontal glyph scale.
    applyTier(gaps, dir > 0 ? wMax - extraWord : extraWord - wMin, (d) => { extraWord += d; });
    applyTier(letterGaps, dir > 0 ? lMax - extraLetter : extraLetter - lMin, (d) => { extraLetter += d; });
    if (absRem > 1e-4) {
      const unscaled = safeW + gaps * extraWord + letterGaps * extraLetter;
      const headroom = dir > 0 ? sMax - scale : scale - sMin;
      if (unscaled > 0 && headroom > 0) {
        const take = Math.min(absRem, unscaled * headroom);
        scale += dir * (take / unscaled);
        absRem -= take;
      }
    }

    // 4) Flush overflow when expanding past all limits (strictly respects locked word/letter ranges).
    if (dir > 0 && absRem > 1e-2) {
      violation = true;
      if (gaps > 0 && wMax > wMin) {
        const maxExtra = Math.max(wMax, targetWidth);
        const add = Math.min(absRem / (gaps * scale), Math.max(0, maxExtra - extraWord));
        extraWord += add;
        absRem -= add * gaps * scale;
      } else if (gaps === 0 && j.singleWord === 'full' && letterGaps > 0 && lMax > lMin) {
        const maxExtra = Math.max(lMax, targetWidth / Math.max(1, letterGaps));
        const add = Math.min(absRem / (letterGaps * scale), Math.max(0, maxExtra - extraLetter));
        extraLetter += add;
        absRem -= add * letterGaps * scale;
      }
    } else if (dir < 0 && absRem > 1e-2) {
      violation = true;
    }
    remaining = dir * absRem;
  }

  const renderedWidth = widthNow();
  const leftover = targetWidth - renderedWidth;
  let offsetX = 0;
  if (Math.abs(leftover) > 1e-2 && (gaps === 0 || (violation && leftover > 0))) {
    const fallbackAlign = gaps === 0 && j.singleWord !== 'full' ? j.singleWord : lastMode;
    if (fallbackAlign === 'center') offsetX = leftover / 2;
    else if (fallbackAlign === 'right') offsetX = leftover;
  }

  return {
    mode: 'justify',
    extraWordSpace: extraWord,
    extraLetterSpace: extraLetter,
    glyphScaleX: scale,
    renderedWidth,
    offsetX,
    violation,
  };
}

export interface LaidOutLine {
  text: string;
  paraIndex: number;
  lineInPara: number;
  isFirstLine: boolean;
  isLastLine: boolean;
  /** Left inset from layer.x in px (clamped >= 0). */
  leftInset: number;
  /** Right inset from layer.x + boxWidth in px. */
  rightInset: number;
  /** Top offset from layer.y in px (includes paragraph spaceBefore/spaceAfter). */
  yOffset: number;
  /** Available line width in px (Infinity when layer.width <= 0). */
  availableWidth: number;
}

/** Fallback metadata when a caller passes only `{ lines, width, lineHeightPx }` (e.g. mocks). */
export function defaultLineMeta(
  lines: readonly string[],
  width: number,
  lineHeightPx: number,
  baseIndentPx = 0,
): LaidOutLine[] {
  return lines.map((text, i) => ({
    text,
    paraIndex: 0,
    lineInPara: i,
    isFirstLine: i === 0,
    isLastLine: i === lines.length - 1,
    leftInset: baseIndentPx,
    rightInset: 0,
    yOffset: i * lineHeightPx,
    availableWidth: width > 0 ? Math.max(1, width - baseIndentPx) : Infinity,
  }));
}
