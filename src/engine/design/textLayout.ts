import { createCanvas, ctx2d } from '../../lib/media';
import { fontStack } from './doc';
import { formatListParagraph, indentOffsetPx } from './richText';
import {
  PT_TO_PX,
  computeLineJustification,
  defaultLineMeta,
  forEachSpacedPiece,
  isJustifyAlign,
  listMarkerEnd,
  needsJustifyTransform,
  resolveParagraph,
  type LaidOutLine,
  type LineJustification,
} from './textJustify';
import type { TextLayer } from '../types';
import type { TextRun } from '../color/paintTypes';

let measureCtx: CanvasRenderingContext2D | null = null;

function measurer(): CanvasRenderingContext2D {
  if (!measureCtx) measureCtx = ctx2d(createCanvas(8, 8));
  return measureCtx;
}

export function fontFor(l: Pick<TextLayer, 'fontWeight' | 'fontSize' | 'fontFamily' | 'italic'>): string {
  return `${l.italic ? 'italic ' : ''}${l.fontWeight} ${l.fontSize}px ${fontStack(l.fontFamily)}`;
}

export function hasStyledRuns(l: Pick<TextLayer, 'runs'>): boolean {
  return Boolean(l.runs?.length && l.runs.some((r) => r.bold !== undefined || r.italic !== undefined || r.underline || r.strike || r.color || r.colorOpacity != null || r.href));
}

export function runFont(l: Pick<TextLayer, 'fontFamily' | 'fontSize' | 'fontWeight' | 'italic'>, run?: TextRun): string {
  const weight = run?.bold === true ? Math.max(700, l.fontWeight) : run?.bold === false ? 400 : l.fontWeight;
  return fontFor({
    fontFamily: l.fontFamily,
    fontSize: l.fontSize,
    fontWeight: weight,
    italic: run?.italic ?? l.italic,
  });
}

function applyLetterSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

/** The text as shown: UPPER, lower or Title Case (first letter of each word; the rest as typed). */
export function applyTextCase(text: string, textCase?: TextLayer['textCase']): string {
  if (textCase === 'upper') return text.toUpperCase();
  if (textCase === 'lower') return text.toLowerCase();
  if (textCase === 'title') return text.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase());
  return text;
}

export function splitLineRuns(line: string, lineOffset: number, runs: readonly TextRun[]): Array<{ text: string; run?: TextRun }> {
  const lineEnd = lineOffset + line.length;
  const relevant = runs.filter((r) => r.end > lineOffset && r.start < lineEnd);
  if (!relevant.length) return [{ text: line }];
  const cuts = new Set<number>([0, line.length]);
  for (const r of relevant) {
    cuts.add(Math.max(0, r.start - lineOffset));
    cuts.add(Math.min(line.length, r.end - lineOffset));
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  const segs: Array<{ text: string; run?: TextRun }> = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (b <= a) continue;
    const mid = lineOffset + a;
    segs.push({ text: line.slice(a, b), run: relevant.find((r) => r.start <= mid && r.end > mid) });
  }
  return segs;
}

/** Locate a wrapped line's character offset in `rawText`, accounting for injected list markers. */
export function lineOffsetInRaw(
  rawText: string,
  line: string,
  searchFrom: number,
): { lineOff: number; nextFrom: number } {
  const stripped = line.replace(/^([\t \u2003]*)(?:• |\d+\. |☐ |☑ )/, '$1');
  const prefixDelta = line.length - stripped.length;
  const direct = rawText.indexOf(line, searchFrom);
  if (direct >= 0) return { lineOff: direct, nextFrom: direct + line.length };
  const idx = rawText.indexOf(stripped, searchFrom);
  if (idx >= 0) return { lineOff: idx - prefixDelta, nextFrom: idx + stripped.length };
  return { lineOff: searchFrom - prefixDelta, nextFrom: searchFrom };
}

function measureWithRuns(
  ctx: CanvasRenderingContext2D,
  l: TextLayer,
  text: string,
  lineOffset: number,
  baseFont: string,
): number {
  const segs = splitLineRuns(text, lineOffset, l.runs!);
  let total = 0;
  for (const s of segs) {
    ctx.font = runFont(l, s.run);
    total += ctx.measureText(s.text).width;
  }
  ctx.font = baseFont;
  return total;
}

/** Underline and strikethrough bars of a laid-out text, in page px: the one geometry for canvas and SVG. */
export function decorationRects(
  l: TextLayer,
  t: { lines: string[]; width: number; lineHeightPx: number; lineMeta?: LaidOutLine[] },
  ascent: number,
): Array<{ x: number; y: number; w: number; h: number }> {
  const showUnderline = Boolean(l.underline || l.href);
  if (!showUnderline && !l.strike) return [];
  const ctx = measurer();
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  const indentPx = indentOffsetPx(l);
  const spaceW = ctx.measureText(' ').width;
  const meta = t.lineMeta ?? defaultLineMeta(t.lines, t.width, t.lineHeightPx, indentPx);
  const thick = Math.max(1, l.fontSize / 16), pad = (t.lineHeightPx - l.fontSize) / 2, out: Array<{ x: number; y: number; w: number; h: number }> = [];
  t.lines.forEach((line, i) => {
    const natW = ctx.measureText(line).width;
    if (!line.trim() || natW <= 0) return;
    const m = meta[i];
    const targetW = Number.isFinite(m.availableWidth) ? m.availableWidth : Math.max(0, t.width - m.leftInset - m.rightInset);
    const just = computeLineJustification({
      text: line,
      naturalWidth: natW,
      spaceWidth: spaceW,
      targetWidth: targetW,
      align: l.align,
      justification: l.justification,
      isLastLineOfParagraph: m.isLastLine,
      fontSize: l.fontSize,
      skipPrefix: m.isFirstLine ? listMarkerEnd(line, l.listStyle) : 0,
    });
    const x = l.x + m.leftInset + just.offsetX;
    const w = just.renderedWidth;
    const base = l.y + m.yOffset + pad + ascent;
    if (showUnderline) out.push({ x, y: base + l.fontSize * 0.1, w, h: thick });
    if (l.strike) out.push({ x, y: base - l.fontSize * 0.3 - thick / 2, w, h: thick });
  });
  return out;
}

/** Draw the bars on the canvas, in the text's color (fillStyle is already it). */
function drawTextDecoration(ctx: CanvasRenderingContext2D, l: TextLayer, t: TextLayout): void {
  if (l.underline || l.href || l.strike) for (const r of decorationRects(l, t, textAscent(l))) ctx.fillRect(r.x, r.y, r.w, r.h);
}

export interface TextLayout {
  lines: string[];
  width: number;
  height: number;
  lineHeightPx: number;
  lineMeta?: LaidOutLine[];
}

/** Word-wrap a text layer to its box width, measuring bold/italic runs and paragraph indents/spacing. */
export function layoutText(l: TextLayer): TextLayout {
  const ctx = measurer();
  const baseFont = fontFor(l);
  ctx.font = baseFont;
  applyLetterSpacing(ctx, l.letterSpacing);
  const baseIndentPx = indentOffsetPx(l);
  const paraStyle = resolveParagraph(l.paragraph);
  const pLeftPx = paraStyle.indentLeft * PT_TO_PX;
  const pRightPx = paraStyle.indentRight * PT_TO_PX;
  const pFirstPx = paraStyle.firstLine * PT_TO_PX;
  const spaceBeforePx = paraStyle.spaceBefore * PT_TO_PX;
  const spaceAfterPx = paraStyle.spaceAfter * PT_TO_PX;
  const lineHeightPx = l.fontSize * l.lineHeight;
  const styled = hasStyledRuns(l);

  const lines: string[] = [];
  const lineMeta: LaidOutLine[] = [];
  const paras = applyTextCase(l.text, l.textCase).split('\n');
  let yCursor = 0;
  let rawParaStart = 0;

  paras.forEach((rawPara, pi) => {
    if (pi > 0) yCursor += spaceAfterPx + spaceBeforePx;
    const para = formatListParagraph(rawPara, l.listStyle, pi);
    const prefixLen = para.length - rawPara.length;
    const words = para.split(/(\s+)/);
    const paraStartIdx = lines.length;
    let line = '';
    let lineInPara = 0;
    let lineStartInPara = 0;

    const lineInsets = (isFirst: boolean) => {
      const leftInset = Math.max(0, baseIndentPx + pLeftPx + (isFirst ? pFirstPx : 0));
      const rightInset = pRightPx;
      const availableWidth = l.width > 0 ? Math.max(1, l.width - leftInset - rightInset) : Infinity;
      return { leftInset, rightInset, availableWidth };
    };
    const measureLine = (s: string, startInPara: number) =>
      styled ? measureWithRuns(ctx, l, s, rawParaStart + startInPara - prefixLen, baseFont) : ctx.measureText(s).width;

    for (const w of words) {
      const test = line + w;
      if (line && w.trim()) {
        const { availableWidth } = lineInsets(lineInPara === 0);
        if (measureLine(test.trimEnd(), lineStartInPara) > availableWidth) {
          const trimmed = line.trimEnd();
          const insets = lineInsets(lineInPara === 0);
          lines.push(trimmed);
          lineMeta.push({
            text: trimmed,
            paraIndex: pi,
            lineInPara,
            isFirstLine: lineInPara === 0,
            isLastLine: false,
            leftInset: insets.leftInset,
            rightInset: insets.rightInset,
            yOffset: yCursor,
            availableWidth: insets.availableWidth,
          });
          yCursor += lineHeightPx;
          lineInPara++;
          const next = w.trimStart();
          lineStartInPara += line.length + (w.length - next.length);
          line = next;
          continue;
        }
      }
      line = test;
    }

    const finalLine = line.trimEnd();
    const insets = lineInsets(lineInPara === 0);
    lines.push(finalLine);
    lineMeta.push({
      text: finalLine,
      paraIndex: pi,
      lineInPara,
      isFirstLine: lineInPara === 0,
      isLastLine: true,
      leftInset: insets.leftInset,
      rightInset: insets.rightInset,
      yOffset: yCursor,
      availableWidth: insets.availableWidth,
    });
    if (lines.length > paraStartIdx) yCursor += lineHeightPx;
    rawParaStart += rawPara.length + 1;
  });

  const width = l.width > 0
    ? l.width
    : Math.max(1, ...lines.map((s, i) => ctx.measureText(s).width + lineMeta[i].leftInset + lineMeta[i].rightInset));
  return { lines, width, height: Math.max(lineHeightPx, yCursor), lineHeightPx, lineMeta };
}

/** Top of the em box to the alphabetic baseline: where SVG places the baseline for the canvas 'top' layout. */
export function textAscent(l: TextLayer): number {
  const ctx = measurer();
  ctx.font = fontFor(l);
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText('Mg') as TextMetrics & { emHeightAscent?: number };
  return m.emHeightAscent ?? m.fontBoundingBoxAscent ?? l.fontSize * 0.8;
}

function drawSpacedSegment(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  just: LineJustification,
  opts: { isSegmentEnd?: boolean; baseOffset?: number; skipPrefix?: number },
): number {
  let cursor = x;
  forEachSpacedPiece(
    text,
    just.extraLetterSpace,
    (piece) => {
      const w = ctx.measureText(piece.text).width;
      if (!piece.isSpace) ctx.fillText(piece.text, cursor, y);
      cursor += w + piece.spaceCount * just.extraWordSpace + (piece.isLastInLine ? 0 : just.extraLetterSpace);
    },
    opts,
  );
  return cursor - x;
}

/** One text layer's lines, as the editor and exports paint them (moved from render.ts). */
export function drawText(ctx: CanvasRenderingContext2D, l: TextLayer): void {
  const t = layoutText(l), a0 = ctx.globalAlpha;
  const indentPx = indentOffsetPx(l);
  const meta = t.lineMeta ?? defaultLineMeta(t.lines, t.width, t.lineHeightPx, indentPx);
  const justified = isJustifyAlign(l.align);
  const hasPara = Boolean(l.paragraph);
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  ctx.fillStyle = l.color;
  ctx.globalAlpha *= l.colorOpacity ?? 1;
  ctx.textBaseline = 'top';
  const pad = (t.lineHeightPx - l.fontSize) / 2;
  const styled = hasStyledRuns(l);

  if (!styled && !justified && !hasPara) {
    ctx.textAlign = l.align as CanvasTextAlign;
    const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
    t.lines.forEach((line, i) => ctx.fillText(line, ax, l.y + meta[i].yOffset + pad));
    drawTextDecoration(ctx, l, t);
  } else if (!styled) {
    const spaceW = ctx.measureText(' ').width;
    ctx.textAlign = 'left';
    t.lines.forEach((line, i) => {
      const m = meta[i];
      const y = l.y + m.yOffset + pad;
      const skipPrefix = m.isFirstLine ? listMarkerEnd(line, l.listStyle) : 0;
      const natW = ctx.measureText(line).width;
      const targetW = Number.isFinite(m.availableWidth) ? m.availableWidth : Math.max(0, t.width - m.leftInset - m.rightInset);
      const just = computeLineJustification({
        text: line,
        naturalWidth: natW,
        spaceWidth: spaceW,
        targetWidth: targetW,
        align: l.align,
        justification: l.justification,
        isLastLineOfParagraph: m.isLastLine,
        fontSize: l.fontSize,
        skipPrefix,
      });
      const startX = l.x + m.leftInset + just.offsetX;
      if (!needsJustifyTransform(just)) {
        ctx.fillText(line, startX, y);
      } else {
        ctx.save();
        ctx.translate(startX, 0);
        if (Math.abs(just.glyphScaleX - 1) > 1e-4) ctx.scale(just.glyphScaleX, 1);
        drawSpacedSegment(ctx, line, 0, y, just, { skipPrefix });
        ctx.restore();
      }
    });
    drawTextDecoration(ctx, l, t);
  } else {
    const ascent = textAscent(l);
    const thick = Math.max(1, l.fontSize / 16);
    const runs = l.runs!;
    const rawText = applyTextCase(l.text, l.textCase);
    const baseSpaceW = ctx.measureText(' ').width;
    let searchFrom = 0;
    ctx.textAlign = 'left';
    t.lines.forEach((line, i) => {
      const m = meta[i];
      const { lineOff, nextFrom } = lineOffsetInRaw(rawText, line, searchFrom);
      searchFrom = nextFrom;
      const skipPrefix = m.isFirstLine ? listMarkerEnd(line, l.listStyle) : 0;
      const segs = splitLineRuns(line, lineOff, runs);
      const widths = segs.map((s) => {
        ctx.font = runFont(l, s.run);
        return ctx.measureText(s.text).width;
      });
      const totalW = widths.reduce((sum, w) => sum + w, 0);
      const targetW = Number.isFinite(m.availableWidth) ? m.availableWidth : Math.max(0, t.width - m.leftInset - m.rightInset);
      const just = computeLineJustification({
        text: line,
        naturalWidth: totalW,
        spaceWidth: baseSpaceW,
        targetWidth: targetW,
        align: l.align,
        justification: l.justification,
        isLastLineOfParagraph: m.isLastLine,
        fontSize: l.fontSize,
        skipPrefix,
      });
      const startX = l.x + m.leftInset + just.offsetX;
      const y = l.y + m.yOffset + pad;
      const base = y + ascent;
      const stretch = needsJustifyTransform(just);

      if (!stretch) {
        let x = startX;
        segs.forEach((s, si) => {
          const w = widths[si];
          ctx.font = runFont(l, s.run);
          ctx.fillStyle = s.run?.color ?? l.color;
          ctx.globalAlpha = a0 * (s.run?.colorOpacity ?? l.colorOpacity ?? 1);
          ctx.fillText(s.text, x, y);
          if (l.underline || l.href || s.run?.underline || s.run?.href) ctx.fillRect(x, base + l.fontSize * 0.1, w, thick);
          if (l.strike || s.run?.strike) ctx.fillRect(x, base - l.fontSize * 0.3 - thick / 2, w, thick);
          x += w;
        });
      } else {
        ctx.save();
        ctx.translate(startX, 0);
        if (Math.abs(just.glyphScaleX - 1) > 1e-4) ctx.scale(just.glyphScaleX, 1);
        let x = 0;
        let baseOffset = 0;
        segs.forEach((s, si) => {
          ctx.font = runFont(l, s.run);
          ctx.fillStyle = s.run?.color ?? l.color;
          ctx.globalAlpha = a0 * (s.run?.colorOpacity ?? l.colorOpacity ?? 1);
          const drawnW = drawSpacedSegment(ctx, s.text, x, y, just, {
            isSegmentEnd: si === segs.length - 1,
            baseOffset,
            skipPrefix,
          });
          if (l.underline || l.href || s.run?.underline || s.run?.href) ctx.fillRect(x, base + l.fontSize * 0.1, drawnW, thick);
          if (l.strike || s.run?.strike) ctx.fillRect(x, base - l.fontSize * 0.3 - thick / 2, drawnW, thick);
          x += drawnW;
          baseOffset += s.text.length;
        });
        ctx.restore();
      }
    });
  }
  ctx.globalAlpha = a0;
  applyLetterSpacing(ctx, 0);
}
