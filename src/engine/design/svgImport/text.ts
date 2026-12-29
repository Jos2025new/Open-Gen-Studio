import type { TextRun } from '../../color/paintTypes';
import type { TextAlign, TextLayer } from '../../types';
import { uid } from '../../../lib/id';
import { apply, mapBox, multiply, type Mat } from '../matrix';
import { formatListParagraph } from '../richText';
import { applyTextCase, fontFor } from '../textLayout';
import { computeStyle, declarations, parseOpacity, parsePaint, type Sheet, type Style } from './styles';
import { parseLength } from './transforms';

export type ImportedTextProps = Omit<
  TextLayer,
  'id' | 'type' | 'name' | 'visible' | 'locked' | 'opacity' | 'blend' | 'groupId'
>;

export type ExternalTextOutcome =
  | { ok: true; layer: ImportedTextProps; box: { x: number; y: number; w: number; h: number } }
  | { ok: false; reasons: string[] }
  | { ok: null };

const VALID_ALIGNS = new Set<TextAlign>([
  'left', 'center', 'right',
  'justify-left', 'justify-center', 'justify-right', 'justify-all',
]);
const VALID_CASES = new Set(['upper', 'lower', 'title']);
const VALID_LISTS = new Set(['none', 'bullet', 'number']);
const VERTICAL_WM = new Set(['vertical-rl', 'vertical-lr', 'tb', 'tb-rl', 'sideways-rl', 'sideways-lr']);
const SAFE_HREF_RE = /^(?:https?:\/\/|mailto:|#page:)/i;

const isPlainTranslateScale = (m: Mat): boolean =>
  Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && m[0] > 0 && Math.abs(m[0] - m[3]) < 1e-5;

const isIdentity = (m: Mat): boolean =>
  Math.abs(m[0] - 1) < 1e-6 && Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6
  && Math.abs(m[3] - 1) < 1e-6 && Math.abs(m[4]) < 1e-6 && Math.abs(m[5]) < 1e-6;

function cleanFontFamily(raw: string | undefined): string {
  if (!raw) return 'Inter';
  const first = raw.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!first) return 'Inter';
  if (/^(sans-serif|system-ui|-apple-system)$/i.test(first)) return 'Inter';
  if (/^serif$/i.test(first)) return 'Georgia';
  if (/^monospace$/i.test(first)) return 'JetBrains Mono';
  return first;
}

function parseFontWeight(raw: string | undefined): number {
  if (!raw) return 400;
  const v = raw.trim().toLowerCase();
  if (v === 'bold' || v === 'bolder') return 700;
  if (v === 'normal' || v === 'lighter') return 400;
  const num = parseInt(v, 10);
  return Number.isFinite(num) && num >= 100 && num <= 900 ? num : 400;
}

function sanitizeRuns(raw: unknown, textLen: number): TextRun[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: TextRun[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const start = typeof r.start === 'number' && Number.isFinite(r.start) ? Math.max(0, Math.min(textLen, Math.round(r.start))) : -1;
    const end = typeof r.end === 'number' && Number.isFinite(r.end) ? Math.max(0, Math.min(textLen, Math.round(r.end))) : -1;
    if (start < 0 || end <= start) continue;
    const run: TextRun = {
      id: typeof r.id === 'string' && r.id ? r.id : uid('run'),
      start,
      end,
      ...(typeof r.bold === 'boolean' ? { bold: r.bold } : {}),
      ...(typeof r.italic === 'boolean' ? { italic: r.italic } : {}),
      ...(typeof r.underline === 'boolean' ? { underline: r.underline } : {}),
      ...(typeof r.strike === 'boolean' ? { strike: r.strike } : {}),
      ...(typeof r.color === 'string' && r.color ? { color: r.color } : {}),
      ...(typeof r.colorOpacity === 'number' && Number.isFinite(r.colorOpacity) ? { colorOpacity: Math.max(0, Math.min(1, r.colorOpacity)) } : {}),
      ...(typeof r.href === 'string' && SAFE_HREF_RE.test(r.href) ? { href: r.href } : {}),
    };
    out.push(run);
  }
  return out.length ? out : undefined;
}

/** Encodes a TextLayer's semantic metadata into `data-ogs-text` for lossless SVG round-trip. */
export function encodeLayerTextMeta(l: TextLayer): string {
  const payload: Record<string, unknown> = {
    v: 1,
    text: l.text,
    x: l.x,
    y: l.y,
    width: l.width,
    fontFamily: l.fontFamily,
    fontSize: l.fontSize,
    fontWeight: l.fontWeight,
    lineHeight: l.lineHeight,
    letterSpacing: l.letterSpacing,
    color: l.color,
    align: l.align,
  };
  if (l.italic) payload.italic = true;
  if (l.underline) payload.underline = true;
  if (l.strike) payload.strike = true;
  if (l.textCase) payload.textCase = l.textCase;
  if (l.headingLevel) payload.headingLevel = l.headingLevel;
  if (l.listStyle && l.listStyle !== 'none') payload.listStyle = l.listStyle;
  if (l.indent) payload.indent = l.indent;
  if (l.href && SAFE_HREF_RE.test(l.href)) payload.href = l.href;
  if (l.justification) payload.justification = l.justification;
  if (l.paragraph) payload.paragraph = l.paragraph;
  if (l.colorOpacity != null && l.colorOpacity < 1) payload.colorOpacity = l.colorOpacity;
  if (l.runs?.length) payload.runs = l.runs;
  if (l.transform) payload.transform = l.transform;
  return JSON.stringify(payload);
}

/** Decodes `data-ogs-text` into an editable TextLayer payload, applying `ctm` (viewBox/fit transform). */
export function decodeLayerTextMeta(raw: string, ctm: Mat): { layer: ImportedTextProps; box: { x: number; y: number; w: number; h: number } } | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (typeof m.text !== 'string') return null;
    const x = typeof m.x === 'number' && Number.isFinite(m.x) ? m.x : 0;
    const y = typeof m.y === 'number' && Number.isFinite(m.y) ? m.y : 0;
    const width = typeof m.width === 'number' && Number.isFinite(m.width) && m.width >= 0 ? m.width : 0;
    const fontSize = typeof m.fontSize === 'number' && Number.isFinite(m.fontSize) && m.fontSize > 0 ? m.fontSize : 16;
    const fontWeight = typeof m.fontWeight === 'number' && Number.isFinite(m.fontWeight) ? m.fontWeight : 400;
    const lineHeight = typeof m.lineHeight === 'number' && Number.isFinite(m.lineHeight) && m.lineHeight > 0 ? m.lineHeight : 1.3;
    const letterSpacing = typeof m.letterSpacing === 'number' && Number.isFinite(m.letterSpacing) ? m.letterSpacing : 0;
    const color = typeof m.color === 'string' && m.color ? m.color : '#111115';
    const align: TextAlign = typeof m.align === 'string' && VALID_ALIGNS.has(m.align as TextAlign) ? (m.align as TextAlign) : 'left';
    const storedTransform = Array.isArray(m.transform) && m.transform.length === 6 && m.transform.every((v) => typeof v === 'number' && Number.isFinite(v))
      ? (m.transform as [number, number, number, number, number, number])
      : undefined;

    let finalX = x, finalY = y, finalW = width, finalSize = fontSize, finalLs = letterSpacing;
    let finalTransform: [number, number, number, number, number, number] | undefined = storedTransform;

    if (!isIdentity(ctm)) {
      if (!storedTransform && isPlainTranslateScale(ctm)) {
        const s = ctm[0];
        [finalX, finalY] = apply(ctm, x, y);
        finalW = width * s;
        finalSize = fontSize * s;
        finalLs = letterSpacing * s;
      } else {
        finalTransform = storedTransform ? multiply(ctm, storedTransform) : ([...ctm] as [number, number, number, number, number, number]);
      }
    }

    const runs = sanitizeRuns(m.runs, m.text.length);
    const layer: ImportedTextProps = {
      text: m.text,
      x: finalX,
      y: finalY,
      width: finalW,
      fontFamily: typeof m.fontFamily === 'string' && m.fontFamily ? m.fontFamily : 'Inter',
      fontSize: finalSize,
      fontWeight,
      lineHeight,
      letterSpacing: finalLs,
      color,
      align,
      ...(m.italic === true ? { italic: true } : {}),
      ...(m.underline === true ? { underline: true } : {}),
      ...(m.strike === true ? { strike: true } : {}),
      ...(typeof m.textCase === 'string' && VALID_CASES.has(m.textCase) ? { textCase: m.textCase as TextLayer['textCase'] } : {}),
      ...(typeof m.headingLevel === 'number' && m.headingLevel >= 1 && m.headingLevel <= 6 ? { headingLevel: m.headingLevel as TextLayer['headingLevel'] } : {}),
      ...(typeof m.listStyle === 'string' && VALID_LISTS.has(m.listStyle) && m.listStyle !== 'none' ? { listStyle: m.listStyle as TextLayer['listStyle'] } : {}),
      ...(typeof m.indent === 'number' && Number.isFinite(m.indent) && m.indent > 0 ? { indent: Math.min(6, Math.round(m.indent)) } : {}),
      ...(typeof m.href === 'string' && SAFE_HREF_RE.test(m.href) ? { href: m.href } : {}),
      ...(m.justification && typeof m.justification === 'object' ? { justification: m.justification as TextLayer['justification'] } : {}),
      ...(m.paragraph && typeof m.paragraph === 'object' ? { paragraph: m.paragraph as TextLayer['paragraph'] } : {}),
      ...(typeof m.colorOpacity === 'number' && Number.isFinite(m.colorOpacity) && m.colorOpacity < 1 ? { colorOpacity: Math.max(0, Math.min(1, m.colorOpacity)) } : {}),
      ...(runs ? { runs } : {}),
      ...(finalTransform ? { transform: finalTransform } : {}),
    };
    const estLines = Math.max(1, m.text.split('\n').length);
    const estW = finalW > 0 ? finalW : Math.max(finalSize, Math.max(...m.text.split('\n').map((ln) => ln.length)) * finalSize * 0.55);
    const estH = estLines * finalSize * lineHeight;
    const rawBox = { x: finalX, y: finalY, w: estW, h: estH };
    const box = finalTransform ? mapBox(finalTransform, rawBox) : rawBox;
    return { layer, box };
  } catch {
    return null;
  }
}

interface Segment {
  text: string;
  weight: number;
  italic: boolean;
  color: string;
  colorOpacity: number;
  underline: boolean;
  strike: boolean;
  href?: string;
}

const NON_TEXT_DRAW_TAGS = new Set(['path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'image', 'use']);

function parseLengthList(raw: string | null, ref: number, em: number): number[] {
  if (!raw) return [];
  const toks = raw.trim().split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const tok of toks) {
    const v = parseLength(tok, ref, em);
    if (v !== null && Number.isFinite(v)) out.push(v);
  }
  return out;
}

let measureTextCtx: CanvasRenderingContext2D | null | undefined;
function measureTextLineWidth(text: string, font: string, letterSpacing: number): number | null {
  if (measureTextCtx === undefined) {
    try {
      const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      measureTextCtx = c?.getContext('2d') ?? null;
    } catch {
      measureTextCtx = null;
    }
  }
  if (!measureTextCtx) return null;
  measureTextCtx.font = font;
  const ctx = measureTextCtx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${letterSpacing}px`;
  const w = measureTextCtx.measureText(text).width;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // If letterSpacing isn't supported on canvas (e.g. older mocks), add inter-char spacing manually
  const extra = !('letterSpacing' in ctx) && letterSpacing ? Math.max(0, text.length - 1) * letterSpacing : 0;
  return Number.isFinite(w) && w > 0 ? w + extra : null;
}

/**
 * Checks whether the visible `<text>` markup inside a layer `<g data-ogs-text>` still matches the metadata.
 * Rejects stale metadata if an external editor changed characters, fill color, font-size, font-weight, font-style,
 * position, added a transform on `<text>`, or inserted extra shapes inside the layer `<g>`.
 */
export function textMetaMatchesDom(gEl: Element, decoded: ImportedTextProps): boolean {
  // 1. Reject if any non-text / non-decoration shape was added inside the <g>
  for (const el of Array.from(gEl.getElementsByTagName('*'))) {
    const tag = el.localName.toLowerCase();
    if (NON_TEXT_DRAW_TAGS.has(tag)) return false;
    if (tag === 'rect' && el.getAttribute('data-ogs') !== 'text-deco') return false;
  }

  const textEls = Array.from(gEl.getElementsByTagName('text'));
  if (!textEls.length) return false;

  // 2. Compare visible characters (formatting list markers identically to textLayout/textJustifySvg)
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const visibleParts: string[] = [];
  for (const t of textEls) {
    const directTspans = Array.from(t.children).filter((c) => c.localName.toLowerCase() === 'tspan');
    if (directTspans.length > 1) {
      visibleParts.push(directTspans.map((sp) => sp.textContent ?? '').join(' '));
    } else {
      visibleParts.push(t.textContent ?? '');
    }
  }
  const visible = norm(visibleParts.join(' '));
  const cased = applyTextCase(decoded.text, decoded.textCase);
  const expectedText = decoded.listStyle && decoded.listStyle !== 'none'
    ? cased.split('\n').map((p, idx) => formatListParagraph(p, decoded.listStyle, idx)).join(' ')
    : cased;
  if (visible !== norm(expectedText)) return false;

  // 3. Reject if any <text> has a direct transform (OGS only puts layer transform on a wrapper <g>)
  for (const t of textEls) {
    if (t.hasAttribute('transform')) return false;
  }

  // 4. Verify primary <text> style attributes still match decoded metadata
  const first = textEls[0];
  const inline = declarations(first.getAttribute('style') ?? '');
  const fillRaw = inline.fill ?? first.getAttribute('fill');
  if (fillRaw != null) {
    const fp = parsePaint(fillRaw);
    const expFp = parsePaint(decoded.color);
    if (fp.kind !== 'color' || expFp.kind !== 'color' || fp.color.toLowerCase() !== expFp.color.toLowerCase()) return false;
  }
  const fsRaw = inline['font-size'] ?? first.getAttribute('font-size');
  if (fsRaw != null) {
    const fsVal = parseLength(fsRaw, decoded.fontSize, decoded.fontSize);
    if (fsVal === null || Math.abs(fsVal - decoded.fontSize) > 0.75) return false;
  }
  const fwRaw = inline['font-weight'] ?? first.getAttribute('font-weight');
  if (fwRaw != null && parseFontWeight(fwRaw) !== decoded.fontWeight) return false;
  const fstRaw = inline['font-style'] ?? first.getAttribute('font-style');
  const isItalic = /italic|oblique/i.test(fstRaw ?? '');
  if (isItalic !== Boolean(decoded.italic)) return false;

  // 5. Verify first positioned coordinate wasn't moved outside the expected layer box (when unrotated)
  if (!decoded.transform) {
    const firstTspan = first.getElementsByTagName('tspan')[0];
    const xRaw = firstTspan?.getAttribute('x') ?? first.getAttribute('x');
    const yRaw = firstTspan?.getAttribute('y') ?? first.getAttribute('y');
    if (xRaw != null) {
      const xv = parseLength(xRaw, 0, decoded.fontSize);
      const maxW = decoded.width > 0 ? decoded.width : Math.max(decoded.fontSize * 2, decoded.text.length * decoded.fontSize * 1.3);
      if (xv !== null && (xv < decoded.x - 8 || xv > decoded.x + maxW + 8)) return false;
    }
    if (yRaw != null) {
      const yv = parseLength(yRaw, 0, decoded.fontSize);
      const linePx = decoded.fontSize * decoded.lineHeight;
      if (yv !== null && (yv < decoded.y - 4 || yv > decoded.y + linePx * 1.5 + 8)) return false;
    }
  }
  return true;
}

/** Parses an external SVG `<text>` element into an editable TextLayer, or returns fallback reasons when unrepresentable. */
export function buildExternalText(
  el: Element,
  style: Style,
  ctm: Mat,
  sheet: Sheet,
  vw: number,
  vh: number,
  parentFontSize = 16,
  parentHref?: string,
): ExternalTextOutcome {
  const reasons: string[] = [];
  if (el.getElementsByTagName('textPath').length || el.getElementsByTagName('textpath').length) reasons.push('textPath');
  const inlineDecl = declarations(el.getAttribute('style') ?? '');
  const wm = (style['writing-mode'] ?? inlineDecl['writing-mode'] ?? el.getAttribute('writing-mode') ?? '').trim().toLowerCase();
  if (wm && VERTICAL_WM.has(wm)) reasons.push('vertical text');
  if (style.filter && style.filter !== 'none') reasons.push('filter');
  if (style['clip-path'] && style['clip-path'] !== 'none') reasons.push('clip-path');
  if (style.mask && style.mask !== 'none') reasons.push('mask');
  if (el.hasAttribute('textLength') || el.hasAttribute('rotate')) reasons.push('text');

  const fillPaint = parsePaint(style.fill ?? '#000000', style.color);
  if (fillPaint.kind === 'ref') reasons.push('gradient');
  const strokePaint = parsePaint(style.stroke, style.color);
  const strokeW = parseLength(style['stroke-width'], Math.hypot(vw, vh) / Math.SQRT2, parentFontSize) ?? 0;
  const hasVisibleStroke = strokePaint.kind !== 'none' && strokeW > 0;
  if (hasVisibleStroke) reasons.push('text');

  // W3C SVG 2 Painting: fill="none" with no visible stroke paints nothing (unless a descendant <tspan> sets a fill).
  const rootHasNoFill = fillPaint.kind === 'none';

  // W3C CSS/SVG: font-size in % or em is relative to the parent's computed font-size, never viewport height.
  const baseFontSize = Math.max(1, parseLength(style['font-size'], parentFontSize, parentFontSize) ?? parentFontSize);
  const baseWeight = parseFontWeight(style['font-weight']);
  const baseItalic = /italic|oblique/i.test(style['font-style'] ?? '');
  const baseColor = fillPaint.kind === 'color' ? fillPaint.color : '#000000';
  const baseFillOpacity = rootHasNoFill ? 0 : parseOpacity(style['fill-opacity']) * (fillPaint.kind === 'color' ? fillPaint.alpha : 1);
  const baseDeco = (style['text-decoration'] ?? inlineDecl['text-decoration'] ?? el.getAttribute('text-decoration') ?? '').toLowerCase();
  const baseUnderline = baseDeco.includes('underline');
  const baseStrike = baseDeco.includes('line-through');

  const rootXList = parseLengthList(el.getAttribute('x'), vw, baseFontSize);
  const rootYList = parseLengthList(el.getAttribute('y'), vh, baseFontSize);
  const rootDxList = parseLengthList(el.getAttribute('dx'), vw, baseFontSize);
  const rootDyList = parseLengthList(el.getAttribute('dy'), vh, baseFontSize);
  if (
    rootXList.length > 1 || rootYList.length > 1
    || rootDxList.some((v) => Math.abs(v) > 1e-4)
    || rootDyList.some((v) => Math.abs(v) > 1e-4)
  ) {
    reasons.push('text');
  }
  if (reasons.length) return { ok: false, reasons: [...new Set(reasons)] };

  const rootX = rootXList[0] ?? 0;
  const rootY = rootYList[0] ?? 0;
  let firstX: number | null = el.hasAttribute('x') ? rootX : null;
  let firstY: number | null = el.hasAttribute('y') ? rootY : null;
  let curY = rootY;
  const lineDys: number[] = [];
  const segs: Segment[] = [];
  let unrepresentable = false;

  const walkNode = (node: Node, curStyle: Style, curFontSize: number, href?: string, depth = 0): void => {
    if (unrepresentable || depth > 16) return;
    if (node.nodeType === 3) {
      if (curStyle.visibility === 'hidden' || curStyle.visibility === 'collapse') return;
      const raw = node.textContent ?? '';
      if (!raw) return;
      const fp = parsePaint(curStyle.fill ?? (rootHasNoFill ? 'none' : baseColor), curStyle.color);
      if (fp.kind === 'ref') { unrepresentable = true; return; }
      const color = fp.kind === 'color' ? fp.color : baseColor;
      const fo = fp.kind === 'none' ? 0 : parseOpacity(curStyle['fill-opacity']) * fp.alpha;
      const deco = (curStyle['text-decoration'] ?? '').toLowerCase();
      segs.push({
        text: raw,
        weight: parseFontWeight(curStyle['font-weight']),
        italic: /italic|oblique/i.test(curStyle['font-style'] ?? ''),
        color,
        colorOpacity: fo,
        underline: deco.includes('underline') || baseUnderline,
        strike: deco.includes('line-through') || baseStrike,
        href,
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    const tag = child.localName.toLowerCase();
    if (tag !== 'tspan' && tag !== 'a') return;

    const childStyle = computeStyle(child, sheet, curStyle);
    if (childStyle.display === 'none') return;

    if (child.hasAttribute('textLength') || child.hasAttribute('rotate')) { unrepresentable = true; return; }
    const childFs = Math.max(1, parseLength(childStyle['font-size'], curFontSize, curFontSize) ?? curFontSize);
    if (Math.abs(childFs - baseFontSize) > 0.5) { unrepresentable = true; return; }

    const cx = parseLengthList(child.getAttribute('x'), vw, childFs);
    const cy = parseLengthList(child.getAttribute('y'), vh, childFs);
    const cdx = parseLengthList(child.getAttribute('dx'), vw, childFs);
    const cdy = parseLengthList(child.getAttribute('dy'), vh, childFs);
    // W3C SVG 2: any non-zero dx shifts the current text position and cannot be dropped silently.
    if (cx.length > 1 || cy.length > 1 || cdx.some((v) => Math.abs(v) > 1e-4) || cdy.length > 1) {
      unrepresentable = true;
      return;
    }

    const childStroke = parsePaint(childStyle.stroke, childStyle.color);
    const childStrokeW = parseLength(childStyle['stroke-width'], Math.hypot(vw, vh) / Math.SQRT2, childFs) ?? 0;
    if (childStroke.kind !== 'none' && childStrokeW > 0) { unrepresentable = true; return; }

    const nextX = cx.length === 1 ? cx[0] : null;
    const hasPriorContent = segs.some((s) => s.text.trim().length > 0);
    let newLine = false;

    if (cy.length === 1) {
      if (firstY === null) {
        firstY = cy[0];
        curY = cy[0];
      } else if (Math.abs(cy[0] - curY) > baseFontSize * 0.25) {
        const delta = cy[0] - curY;
        if (delta > 0) lineDys.push(delta);
        curY = cy[0];
        newLine = hasPriorContent;
      }
    } else if (cdy.length === 1) {
      const dyVal = cdy[0];
      if (Math.abs(dyVal) > baseFontSize * 0.25) {
        // W3C SVG 2: dy without an explicit x matching line-start continues horizontally (staircase), not a carriage return.
        if (hasPriorContent && (nextX === null || (firstX !== null && Math.abs(nextX - firstX) > 0.5))) {
          unrepresentable = true;
          return;
        }
        if (dyVal > 0) lineDys.push(dyVal);
        curY += dyVal;
        newLine = hasPriorContent;
      } else if (Math.abs(dyVal) > 1e-4) {
        unrepresentable = true;
        return;
      }
    }

    // W3C SVG 2: explicit `x` repositions horizontally; allowed only for first position or matching line-start on a new line.
    if (nextX !== null) {
      if (firstX === null) {
        firstX = nextX;
      } else if (!newLine && hasPriorContent) {
        unrepresentable = true;
        return;
      } else if (newLine && Math.abs(nextX - firstX) > 0.5) {
        unrepresentable = true;
        return;
      }
    }
    if (newLine) {
      segs.push({ text: '\n', weight: baseWeight, italic: baseItalic, color: baseColor, colorOpacity: baseFillOpacity, underline: false, strike: false });
    }
    const rawHref = tag === 'a' ? (child.getAttribute('href') ?? child.getAttribute('xlink:href') ?? undefined) : undefined;
    const nextHref = rawHref && SAFE_HREF_RE.test(rawHref) ? rawHref : href;
    for (const grand of Array.from(child.childNodes)) walkNode(grand, childStyle, childFs, nextHref, depth + 1);
  };

  for (const child of Array.from(el.childNodes)) walkNode(child, style, baseFontSize, parentHref, 0);
  if (unrepresentable) return { ok: false, reasons: ['text'] };

  // If no segment paints anything (e.g. fill="none" everywhere), skip rather than turning it black.
  if (!segs.some((s) => s.text.trim().length > 0 && s.colorOpacity > 0)) return { ok: null };

  // Normalize whitespace unless xml:space="preserve", dropping indentation whitespace adjacent to line breaks.
  const preserve = el.getAttribute('xml:space') === 'preserve' || style['white-space'] === 'pre' || style['white-space'] === 'pre-wrap';
  const cleanedSegs: Segment[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.text === '\n') {
      if (!preserve && cleanedSegs.length) {
        cleanedSegs[cleanedSegs.length - 1] = {
          ...cleanedSegs[cleanedSegs.length - 1],
          text: cleanedSegs[cleanedSegs.length - 1].text.replace(/[ ]+$/, ''),
        };
      }
      cleanedSegs.push(s);
      continue;
    }
    let txt = preserve ? s.text : s.text.replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
    if (!preserve && cleanedSegs.length && cleanedSegs[cleanedSegs.length - 1].text === '\n') {
      txt = txt.replace(/^[ ]+/, '');
    }
    if (!preserve && !txt.trim() && segs[i + 1]?.text === '\n') continue;
    if (txt) cleanedSegs.push({ ...s, text: txt });
  }
  const fullText = cleanedSegs.map((s) => s.text).join('').replace(/^[ ]+|[ ]+$/g, '');
  if (!fullText.trim()) return { ok: null };

  // Build runs for spans differing from base text style
  const runs: TextRun[] = [];
  let offset = 0;
  const leadingTrim = cleanedSegs.map((s) => s.text).join('').match(/^[ ]+/)?.[0].length ?? 0;
  let skippedLead = 0;
  for (const seg of cleanedSegs) {
    let txt = seg.text;
    if (skippedLead < leadingTrim) {
      const cut = Math.min(txt.length, leadingTrim - skippedLead);
      txt = txt.slice(cut);
      skippedLead += cut;
    }
    if (!txt) continue;
    const remaining = fullText.length - offset;
    if (remaining <= 0) break;
    if (txt.length > remaining) txt = txt.slice(0, remaining);
    const start = offset;
    const end = offset + txt.length;
    offset = end;
    if (txt === '\n') continue;
    const diffBold = (seg.weight >= 600) !== (baseWeight >= 600);
    const diffItalic = seg.italic !== baseItalic;
    const diffColor = seg.color.toLowerCase() !== baseColor.toLowerCase();
    const diffOp = Math.abs(seg.colorOpacity - baseFillOpacity) > 0.01;
    const diffUnder = seg.underline !== baseUnderline;
    const diffStrike = seg.strike !== baseStrike;
    const diffHref = seg.href !== parentHref;
    if (diffBold || diffItalic || diffColor || diffOp || diffUnder || diffStrike || diffHref) {
      runs.push({
        id: uid('run'),
        start,
        end,
        ...(diffBold ? { bold: seg.weight >= 600 } : {}),
        ...(diffItalic ? { italic: seg.italic } : {}),
        ...(diffColor ? { color: seg.color } : {}),
        ...(diffOp ? { colorOpacity: seg.colorOpacity } : {}),
        ...(diffUnder ? { underline: seg.underline } : {}),
        ...(diffStrike ? { strike: seg.strike } : {}),
        ...(diffHref && seg.href ? { href: seg.href } : {}),
      });
    }
  }

  const lineHeight = lineDys.length
    ? Math.max(0.8, Math.min(3, +(lineDys[0] / baseFontSize).toFixed(3)))
    : 1.3;
  const anchor = (style['text-anchor'] ?? 'start').trim().toLowerCase();
  const align: TextAlign = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
  const letterSpacing = parseLength(style['letter-spacing'], baseFontSize, baseFontSize) ?? 0;

  const localBaseX = firstX ?? rootX;
  const localBaseY = firstY ?? rootY;
  const pad = Math.max(0, (baseFontSize * lineHeight - baseFontSize) / 2);
  const localTopY = localBaseY - (baseFontSize * 0.8 + pad);
  const lines = fullText.split('\n');
  const family = cleanFontFamily(style['font-family']);
  const fontSpec = fontFor({ fontFamily: family, fontSize: baseFontSize, fontWeight: baseWeight, italic: baseItalic });
  const measuredWidths = lines.map((ln) => measureTextLineWidth(ln, fontSpec, letterSpacing));
  const estLocalW = measuredWidths.every((w): w is number => w !== null)
    ? Math.max(baseFontSize, ...measuredWidths)
    : Math.max(baseFontSize, Math.max(...lines.map((l) => l.length)) * baseFontSize * 0.56 + Math.max(0, Math.max(...lines.map((l) => l.length)) - 1) * letterSpacing);
  const localLeftX = align === 'center' ? localBaseX - estLocalW / 2 : align === 'right' ? localBaseX - estLocalW : localBaseX;

  let x = localLeftX;
  let y = localTopY;
  let fontSize = baseFontSize;
  let ls = letterSpacing;
  let transform: [number, number, number, number, number, number] | undefined;

  if (isPlainTranslateScale(ctm)) {
    const s = ctm[0];
    [x, y] = apply(ctm, localLeftX, localTopY);
    fontSize = baseFontSize * s;
    ls = letterSpacing * s;
  } else if (!isIdentity(ctm)) {
    transform = [...ctm] as [number, number, number, number, number, number];
  }

  const layer: ImportedTextProps = {
    text: fullText,
    x,
    y,
    width: 0,
    fontFamily: family,
    fontSize,
    fontWeight: baseWeight,
    lineHeight,
    letterSpacing: ls,
    color: baseColor,
    align,
    ...(baseItalic ? { italic: true } : {}),
    ...(baseUnderline ? { underline: true } : {}),
    ...(baseStrike ? { strike: true } : {}),
    ...(parentHref ? { href: parentHref } : {}),
    ...(baseFillOpacity < 1 ? { colorOpacity: baseFillOpacity } : {}),
    ...(runs.length ? { runs } : {}),
    ...(transform ? { transform } : {}),
  };

  const estW = isPlainTranslateScale(ctm) ? estLocalW * ctm[0] : estLocalW;
  const estH = lines.length * fontSize * lineHeight;
  const rawBox = { x, y, w: estW, h: estH };
  const box = transform ? mapBox(transform, rawBox) : rawBox;
  return { ok: true, layer, box };
}
