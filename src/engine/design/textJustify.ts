import type { SingleWordAlign, TextAlign, TextJustification, TextParagraphStyle } from '../shapeSpec';

export const PT_TO_PX = 96 / 72;
export const PX_TO_PT = 72 / 96;

export const TEXT_ALIGNS: readonly TextAlign[] = [
  'left',
  'center',
  'right',
  'justify-left',
  'justify-center',
  'justify-right',
  'justify-all',
];

export interface ResolvedJustification {
  wordSpacing: [number, number, number];
  letterSpacing: [number, number, number];
  glyphScale: [number, number, number];
  autoLeading: number;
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
  glyphScale: [97, 100, 103],
  autoLeading: 120,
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
    autoLeading: clampNum(j.autoLeading, 50, 500, DEFAULT_JUSTIFICATION.autoLeading),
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
    && r.autoLeading === DEFAULT_JUSTIFICATION.autoLeading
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

/** Return undefined when all settings match defaults so documents are never dirtied. */
export function cleanJustification(j?: TextJustification): TextJustification | undefined {
  return isDefaultJustification(j) ? undefined : resolveJustification(j);
}

/** Return undefined when all paragraph fields are 0 so documents are never dirtied. */
export function cleanParagraph(p?: TextParagraphStyle): TextParagraphStyle | undefined {
  if (isDefaultParagraph(p)) return undefined;
  const r = resolveParagraph(p);
  const out: TextParagraphStyle = {};
  if (r.indentLeft !== 0) out.indentLeft = r.indentLeft;
  if (r.indentRight !== 0) out.indentRight = r.indentRight;
  if (r.firstLine !== 0) out.firstLine = r.firstLine;
  if (r.spaceBefore !== 0) out.spaceBefore = r.spaceBefore;
  if (r.spaceAfter !== 0) out.spaceAfter = r.spaceAfter;
  return out;
}

function countWordSpaces(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ' ' || line[i] === '\u00a0') count++;
  }
  return count;
}

function countLetterGaps(line: string): number {
  return Math.max(0, Array.from(line).length - 1);
}

export interface LineJustification {
  mode: 'left' | 'center' | 'right' | 'justify';
  /** Extra space added to each word space character (in the caller's unit: px or pt). */
  extraWordSpace: number;
  /** Extra space added between glyphs (in the caller's unit: px or pt). */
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
}

function unstretched(
  mode: 'left' | 'center' | 'right',
  naturalWidth: number,
  targetWidth: number,
): LineJustification {
  const finiteTarget = Number.isFinite(targetWidth) && targetWidth > 0;
  const offsetX = !finiteTarget || mode === 'left'
    ? 0
    : mode === 'center'
      ? (targetWidth - naturalWidth) / 2
      : targetWidth - naturalWidth;
  return {
    mode,
    extraWordSpace: 0,
    extraLetterSpace: 0,
    glyphScaleX: 1,
    renderedWidth: naturalWidth,
    offsetX,
    violation: false,
  };
}

/**
 * Illustrator-style single-line justification:
 * 1) Distribute remaining space across word spaces within [min, opt, max]%.
 * 2) Then across letter spacing within [min, opt, max]% of fontSize.
 * 3) Then horizontal glyph scaling within [min, opt, max]%.
 * Last line of a paragraph is NOT stretched unless `align === 'justify-all'`.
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
  const gaps = countWordSpaces(text);
  const letterGaps = countLetterGaps(text);
  const j = resolveJustification(justification);

  // Last line of a paragraph is left unstretched unless justify-all.
  if (isLastLineOfParagraph && align !== 'justify-all') {
    return unstretched(lastMode === 'full' ? 'left' : lastMode, safeW, targetWidth);
  }

  // Single-word line handling.
  if (gaps === 0 && j.singleWord !== 'full') {
    return unstretched(j.singleWord, safeW, targetWidth);
  }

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
  let violation = false;

  const widthNow = () => (safeW + gaps * extraWord + letterGaps * extraLetter) * scale;
  let remaining = targetWidth - widthNow();

  if (remaining > 1e-4) {
    // 1) Expand word spaces up to max.
    if (gaps > 0) {
      const cap = gaps * Math.max(0, wMax - extraWord) * scale;
      const take = Math.min(remaining, cap);
      if (take > 0) {
        extraWord += take / (gaps * scale);
        remaining -= take;
      }
    }
    // 2) Expand letter spacing up to max.
    if (remaining > 1e-4 && letterGaps > 0) {
      const cap = letterGaps * Math.max(0, lMax - extraLetter) * scale;
      const take = Math.min(remaining, cap);
      if (take > 0) {
        extraLetter += take / (letterGaps * scale);
        remaining -= take;
      }
    }
    // 3) Expand glyph horizontal scale up to max.
    if (remaining > 1e-4) {
      const unscaled = safeW + gaps * extraWord + letterGaps * extraLetter;
      if (unscaled > 0) {
        const cap = unscaled * Math.max(0, sMax - scale);
        const take = Math.min(remaining, cap);
        if (take > 0) {
          scale += take / unscaled;
          remaining -= take;
        }
      }
    }
    // 4) Flush fallback when slack exceeds all limits (unless user locked all three ranges).
    if (remaining > 1e-2) {
      violation = true;
      const unlocked = (gaps > 0 && wMax > wMin) || (letterGaps > 0 && lMax > lMin) || sMax > sMin;
      if (unlocked && gaps > 0) {
        const maxExtra = Math.max(wMax, targetWidth);
        const add = Math.min(remaining / (gaps * scale), Math.max(0, maxExtra - extraWord));
        extraWord += add;
        remaining -= add * gaps * scale;
      }
    }
  } else if (remaining < -1e-4) {
    let deficit = -remaining;
    // 1) Compress word spaces down to min.
    if (gaps > 0) {
      const cap = gaps * Math.max(0, extraWord - wMin) * scale;
      const take = Math.min(deficit, cap);
      if (take > 0) {
        extraWord -= take / (gaps * scale);
        deficit -= take;
      }
    }
    // 2) Compress letter spacing down to min.
    if (deficit > 1e-4 && letterGaps > 0) {
      const cap = letterGaps * Math.max(0, extraLetter - lMin) * scale;
      const take = Math.min(deficit, cap);
      if (take > 0) {
        extraLetter -= take / (letterGaps * scale);
        deficit -= take;
      }
    }
    // 3) Compress glyph scale down to min.
    if (deficit > 1e-4) {
      const unscaled = safeW + gaps * extraWord + letterGaps * extraLetter;
      if (unscaled > 0) {
        const cap = unscaled * Math.max(0, scale - sMin);
        const take = Math.min(deficit, cap);
        if (take > 0) {
          scale -= take / unscaled;
          deficit -= take;
        }
      }
    }
    if (deficit > 1e-2) violation = true;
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
  /** Left inset from layer.x in px (includes list indent + paragraph.indentLeft + firstLine when first). */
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

/** Split a string into alternating whitespace and non-whitespace tokens preserving exact spaces. */
export function splitWordTokens(text: string): Array<{ text: string; isSpace: boolean }> {
  const out: Array<{ text: string; isSpace: boolean }> = [];
  if (!text) return out;
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    out.push({ text: part, isSpace: /^\s+$/.test(part) });
  }
  return out;
}

/** Note: When ctx.letterSpacing is active, measureText adds extraLetterSpace to space chars too.
 *  Subtract that contribution from extraWordSpace so total width matches computeLineJustification exactly. */
export function wordSpaceDeltaForLetterSpacing(extraWordSpace: number, extraLetterSpace: number): number {
  return extraWordSpace - extraLetterSpace;
}
