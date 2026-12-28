import { createCanvas, ctx2d } from '../../lib/media';
import { fontStack } from './doc';
import { formatListParagraph, indentOffsetPx } from './richText';
import {
  PT_TO_PX,
  computeLineJustification,
  defaultLineMeta,
  isJustifyAlign,
  resolveParagraph,
  splitWordTokens,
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

/** Word-wrap a text layer to its box width, applying optional paragraph indents & spacing. */
export function layoutText(l: TextLayer): TextLayout {
  const ctx = measurer();
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  const baseIndentPx = indentOffsetPx(l);
  const paraStyle = resolveParagraph(l.paragraph);
  const pLeftPx = paraStyle.indentLeft * PT_TO_PX;
  const pRightPx = paraStyle.indentRight * PT_TO_PX;
  const pFirstPx = paraStyle.firstLine * PT_TO_PX;
  const spaceBeforePx = paraStyle.spaceBefore * PT_TO_PX;
  const spaceAfterPx = paraStyle.spaceAfter * PT_TO_PX;
  const lineHeightPx = l.fontSize * l.lineHeight;

  const lines: string[] = [];
  const lineMeta: LaidOutLine[] = [];
  const paras = applyTextCase(l.text, l.textCase).split('\n');
  let yCursor = 0;

  paras.forEach((rawPara, pi) => {
    if (pi > 0) yCursor += spaceAfterPx + spaceBeforePx;
    const para = formatListParagraph(rawPara, l.listStyle, pi);
    const words = para.split(/(\s+)/);
    const paraStartIdx = lines.length;
    let line = '';
    let lineInPara = 0;

    const lineInsets = (isFirst: boolean) => {
      const leftInset = baseIndentPx + pLeftPx + (isFirst ? pFirstPx : 0);
      const rightInset = pRightPx;
      const availableWidth = l.width > 0 ? Math.max(1, l.width - leftInset - rightInset) : Infinity;
      return { leftInset, rightInset, availableWidth };
    };

    for (const w of words) {
      const test = line + w;
      const { availableWidth } = lineInsets(lineInPara === 0);
      if (line && ctx.measureText(test.trimEnd()).width > availableWidth && w.trim()) {
        const insets = lineInsets(lineInPara === 0);
        lines.push(line.trimEnd());
        lineMeta.push({
          text: line.trimEnd(),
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
        line = w.trimStart();
      } else {
        line = test;
      }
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
  });

  const width = l.width > 0
    ? l.width
    : Math.max(1, ...lines.map((s, i) => ctx.measureText(s).width + Math.max(0, lineMeta[i].leftInset) + lineMeta[i].rightInset));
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

function splitLineRuns(line: string, lineOffset: number, runs: readonly TextRun[]): Array<{ text: string; run?: TextRun }> {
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
    const run = relevant.find((r) => r.start <= mid && r.end > mid);
    segs.push({ text: line.slice(a, b), run });
  }
  return segs;
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  just: LineJustification,
): number {
  let cursor = x;
  if (Math.abs(just.extraLetterSpace) <= 1e-4) {
    for (const tok of splitWordTokens(text)) {
      const w = ctx.measureText(tok.text).width;
      if (!tok.isSpace) {
        ctx.fillText(tok.text, cursor, y);
        cursor += w;
      } else {
        cursor += w + tok.text.length * just.extraWordSpace;
      }
    }
    return cursor - x;
  }
  const chars = Array.from(text);
  for (let ci = 0; ci < chars.length; ci++) {
    const ch = chars[ci];
    const isSpace = ch === ' ' || ch === '\u00a0';
    const w = ctx.measureText(ch).width;
    if (!isSpace) ctx.fillText(ch, cursor, y);
    cursor += w + (isSpace ? just.extraWordSpace : 0) + (ci < chars.length - 1 ? just.extraLetterSpace : 0);
  }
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
  const hasStyledRuns = Boolean(l.runs?.length && l.runs.some((r) => r.bold || r.italic || r.underline || r.strike || r.color || r.href));

  if (!hasStyledRuns && !justified && !hasPara) {
    ctx.textAlign = l.align as CanvasTextAlign;
    const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
    t.lines.forEach((line, i) => ctx.fillText(line, ax, l.y + meta[i].yOffset + pad));
    drawTextDecoration(ctx, l, t);
  } else if (!hasStyledRuns) {
    const spaceW = ctx.measureText(' ').width;
    ctx.textAlign = 'left';
    t.lines.forEach((line, i) => {
      const m = meta[i];
      const y = l.y + m.yOffset + pad;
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
      });
      const startX = l.x + m.leftInset + just.offsetX;
      if (just.mode !== 'justify' || (Math.abs(just.extraWordSpace) <= 1e-4 && Math.abs(just.extraLetterSpace) <= 1e-4 && Math.abs(just.glyphScaleX - 1) <= 1e-4)) {
        ctx.fillText(line, startX, y);
      } else {
        ctx.save();
        ctx.translate(startX, 0);
        if (Math.abs(just.glyphScaleX - 1) > 1e-4) ctx.scale(just.glyphScaleX, 1);
        drawSpacedText(ctx, line, 0, y, just);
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
      const stripped = line.replace(/^([\t \u2003]*)(?:• |\d+\. |☐ |☑ )/, '$1');
      const prefixDelta = line.length - stripped.length;
      let idx = rawText.indexOf(line, searchFrom);
      let lineOff: number;
      if (idx >= 0) {
        lineOff = idx;
        searchFrom = idx + line.length;
      } else {
        idx = rawText.indexOf(stripped, searchFrom);
        lineOff = idx >= 0 ? idx - prefixDelta : searchFrom - prefixDelta;
        if (idx >= 0) searchFrom = idx + stripped.length;
      }
      const segs = splitLineRuns(line, lineOff, runs);
      const widths = segs.map((s) => {
        ctx.font = fontFor({
          fontFamily: l.fontFamily,
          fontSize: l.fontSize,
          fontWeight: s.run?.bold ? Math.max(700, l.fontWeight) : l.fontWeight,
          italic: s.run?.italic ?? l.italic,
        });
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
      });
      const startX = l.x + m.leftInset + just.offsetX;
      const y = l.y + m.yOffset + pad;
      const base = y + ascent;
      const needsStretch = just.mode === 'justify' && (Math.abs(just.extraWordSpace) > 1e-4 || Math.abs(just.extraLetterSpace) > 1e-4 || Math.abs(just.glyphScaleX - 1) > 1e-4);

      if (!needsStretch) {
        let x = startX;
        segs.forEach((s, si) => {
          const w = widths[si];
          ctx.font = fontFor({
            fontFamily: l.fontFamily,
            fontSize: l.fontSize,
            fontWeight: s.run?.bold ? Math.max(700, l.fontWeight) : l.fontWeight,
            italic: s.run?.italic ?? l.italic,
          });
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
        let seenChars = 0;
        const totalChars = Array.from(line).length;
        segs.forEach((s) => {
          ctx.font = fontFor({
            fontFamily: l.fontFamily,
            fontSize: l.fontSize,
            fontWeight: s.run?.bold ? Math.max(700, l.fontWeight) : l.fontWeight,
            italic: s.run?.italic ?? l.italic,
          });
          ctx.fillStyle = s.run?.color ?? l.color;
          ctx.globalAlpha = a0 * (s.run?.colorOpacity ?? l.colorOpacity ?? 1);
          const segStart = x;
          if (Math.abs(just.extraLetterSpace) <= 1e-4) {
            for (const tok of splitWordTokens(s.text)) {
              const tw = ctx.measureText(tok.text).width;
              if (!tok.isSpace) {
                ctx.fillText(tok.text, x, y);
                x += tw;
              } else {
                x += tw + tok.text.length * just.extraWordSpace;
              }
            }
          } else {
            const chars = Array.from(s.text);
            for (let ci = 0; ci < chars.length; ci++) {
              const ch = chars[ci];
              const isSpace = ch === ' ' || ch === '\u00a0';
              const cw = ctx.measureText(ch).width;
              if (!isSpace) ctx.fillText(ch, x, y);
              const isLastInLine = seenChars + ci >= totalChars - 1;
              x += cw + (isSpace ? just.extraWordSpace : 0) + (isLastInLine ? 0 : just.extraLetterSpace);
            }
            seenChars += chars.length;
          }
          const drawnW = x - segStart;
          if (l.underline || l.href || s.run?.underline || s.run?.href) ctx.fillRect(segStart, base + l.fontSize * 0.1, drawnW, thick);
          if (l.strike || s.run?.strike) ctx.fillRect(segStart, base - l.fontSize * 0.3 - thick / 2, drawnW, thick);
        });
        ctx.restore();
      }
    });
  }
  ctx.globalAlpha = a0;
  applyLetterSpacing(ctx, 0);
}
