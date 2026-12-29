import type { TextRun } from '../../color/paintTypes';
import type { TextAlign } from '../../types';
import { uid } from '../../../lib/id';
import { apply, mapBox, type Mat } from '../matrix';
import { fontFor } from '../textLayout';
import { computeStyle, declarations, parseOpacity, parsePaint, type Sheet, type Style } from './styles';
import { parseLength } from './transforms';
import {
  isIdentityMat,
  isPlainTranslateScale,
  SAFE_HREF_RE,
  type ImportedTextProps,
} from './textMeta';

export type ExternalTextOutcome =
  | { ok: true; layer: ImportedTextProps; box: { x: number; y: number; w: number; h: number } }
  | { ok: false; reasons: string[] }
  | { ok: null };

const VERTICAL_WM = new Set(['vertical-rl', 'vertical-lr', 'tb', 'tb-rl', 'sideways-rl', 'sideways-lr']);
const MAX_FONT_SIZE = 10_000;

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
  const extra = !('letterSpacing' in ctx) && letterSpacing ? Math.max(0, text.length - 1) * letterSpacing : 0;
  return Number.isFinite(w) && w > 0 ? w + extra : null;
}

/** Parses an external SVG `<text>` element into an editable TextLayer, or returns fallback reasons when unrepresentable. */
export function buildExternalText(
  el: Element,
  style: Style,
  ctm: Mat,
  sheet: Sheet,
  vw: number,
  vh: number,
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
  const rawFs = parseLength(style['font-size'], 16, 16) ?? 16;
  const baseFontSize = Math.max(1, Math.min(MAX_FONT_SIZE, rawFs));
  const strokeW = parseLength(style['stroke-width'], Math.hypot(vw, vh) / Math.SQRT2, baseFontSize) ?? 0;
  if (strokePaint.kind !== 'none' && strokeW > 0) reasons.push('text');

  const rootHasNoFill = fillPaint.kind === 'none';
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

  const walkNode = (node: Node, curStyle: Style, href?: string, depth = 0): void => {
    if (unrepresentable) return;
    if (depth > 16) { unrepresentable = true; return; }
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

    const childFs = Math.max(1, Math.min(MAX_FONT_SIZE, parseLength(childStyle['font-size'], baseFontSize, baseFontSize) ?? baseFontSize));
    if (Math.abs(childFs - baseFontSize) > 0.5) { unrepresentable = true; return; }

    const cx = parseLengthList(child.getAttribute('x'), vw, childFs);
    const cy = parseLengthList(child.getAttribute('y'), vh, childFs);
    const cdx = parseLengthList(child.getAttribute('dx'), vw, childFs);
    const cdy = parseLengthList(child.getAttribute('dy'), vh, childFs);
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

    if (cy.length === 1 || cdy.length === 1) {
      const targetY = (cy.length === 1 ? cy[0] : curY) + (cdy.length === 1 ? cdy[0] : 0);
      if (!hasPriorContent) {
        firstY = targetY;
        curY = targetY;
      } else {
        const delta = targetY - curY;
        if (Math.abs(delta) > baseFontSize * 0.25) {
          if (delta < 0 || nextX === null || (firstX !== null && Math.abs(nextX - firstX) > 0.5)) {
            unrepresentable = true;
            return;
          }
          lineDys.push(delta);
          curY = targetY;
          newLine = true;
        } else if (Math.abs(delta) > 1e-4) {
          unrepresentable = true;
          return;
        }
      }
    }

    if (nextX !== null) {
      if (firstX === null) firstX = nextX;
      else if (!newLine && hasPriorContent) { unrepresentable = true; return; }
      else if (newLine && Math.abs(nextX - firstX) > 0.5) { unrepresentable = true; return; }
    }
    if (newLine) {
      segs.push({ text: '\n', weight: baseWeight, italic: baseItalic, color: baseColor, colorOpacity: baseFillOpacity, underline: false, strike: false });
    }
    const rawHref = tag === 'a' ? (child.getAttribute('href') ?? child.getAttribute('xlink:href') ?? undefined) : undefined;
    const nextHref = rawHref && SAFE_HREF_RE.test(rawHref) ? rawHref : href;
    for (const grand of Array.from(child.childNodes)) walkNode(grand, childStyle, nextHref, depth + 1);
  };

  for (const child of Array.from(el.childNodes)) walkNode(child, style, parentHref, 0);
  if (unrepresentable) return { ok: false, reasons: ['text'] };
  if (!segs.some((s) => s.text.trim().length > 0 && s.colorOpacity > 0)) return { ok: null };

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
    if (!preserve && cleanedSegs.length && cleanedSegs[cleanedSegs.length - 1].text === '\n') txt = txt.replace(/^[ ]+/, '');
    if (!preserve && !txt.trim() && segs[i + 1]?.text === '\n') continue;
    if (txt) cleanedSegs.push({ ...s, text: txt });
  }
  const rawJoined = cleanedSegs.map((s) => s.text).join('');
  const fullText = rawJoined.replace(/^[ ]+|[ ]+$/g, '');
  if (!fullText.trim()) return { ok: null };

  const runs: TextRun[] = [];
  let offset = 0;
  const leadingTrim = rawJoined.match(/^[ ]+/)?.[0].length ?? 0;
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

  const lineHeight = lineDys.length ? Math.max(0.8, Math.min(3, +(lineDys[0] / baseFontSize).toFixed(3))) : 1.3;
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
  const maxCols = Math.max(1, ...lines.map((l) => l.length));
  const estLocalW = measuredWidths.every((w): w is number => w !== null)
    ? Math.max(1, ...measuredWidths)
    : Math.max(1, maxCols * baseFontSize * 0.56 + Math.max(0, maxCols - 1) * letterSpacing);
  const localLeftX = align === 'center' ? localBaseX - estLocalW / 2 : align === 'right' ? localBaseX - estLocalW : localBaseX;

  let x = localLeftX, y = localTopY, fontSize = baseFontSize, ls = letterSpacing;
  let transform: [number, number, number, number, number, number] | undefined;

  if (isPlainTranslateScale(ctm)) {
    const s = ctm[0];
    [x, y] = apply(ctm, localLeftX, localTopY);
    fontSize = Math.min(MAX_FONT_SIZE, baseFontSize * s);
    ls = letterSpacing * s;
  } else if (!isIdentityMat(ctm)) {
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
