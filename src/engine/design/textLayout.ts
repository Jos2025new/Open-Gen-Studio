import { createCanvas, ctx2d } from '../../lib/media';
import { fontStack } from './doc';
import { formatListParagraph, indentOffsetPx } from './richText';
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
export function decorationRects(l: TextLayer, t: { lines: string[]; width: number; lineHeightPx: number }, ascent: number): Array<{ x: number; y: number; w: number; h: number }> {
  const showUnderline = Boolean(l.underline || l.href);
  if (!showUnderline && !l.strike) return [];
  const ctx = measurer();
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  const indentPx = indentOffsetPx(l);
  const thick = Math.max(1, l.fontSize / 16), pad = (t.lineHeightPx - l.fontSize) / 2, out: Array<{ x: number; y: number; w: number; h: number }> = [];
  t.lines.forEach((line, i) => {
    const w = ctx.measureText(line).width;
    if (!line.trim() || w <= 0) return;
    const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
    const x = l.align === 'center' ? ax - w / 2 : l.align === 'right' ? ax - w : ax;
    const base = l.y + i * t.lineHeightPx + pad + ascent;
    if (showUnderline) out.push({ x, y: base + l.fontSize * 0.1, w, h: thick });
    if (l.strike) out.push({ x, y: base - l.fontSize * 0.3 - thick / 2, w, h: thick });
  });
  return out;
}

/** Draw the bars on the canvas, in the text's color (fillStyle is already it). */
function drawTextDecoration(ctx: CanvasRenderingContext2D, l: TextLayer, t: { lines: string[]; width: number; lineHeightPx: number }): void {
  if (l.underline || l.href || l.strike) for (const r of decorationRects(l, t, textAscent(l))) ctx.fillRect(r.x, r.y, r.w, r.h);
}

export interface TextLayout {
  lines: string[];
  width: number;
  height: number;
  lineHeightPx: number;
}

/** Word-wrap a text layer to its box width. */
export function layoutText(l: TextLayer): TextLayout {
  const ctx = measurer();
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  const indentPx = indentOffsetPx(l);
  const maxW = l.width > 0 ? Math.max(1, l.width - indentPx) : Infinity;
  const lines: string[] = [];
  const paras = applyTextCase(l.text, l.textCase).split('\n');
  paras.forEach((rawPara, pi) => {
    const para = formatListParagraph(rawPara, l.listStyle, pi);
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (line && ctx.measureText(test.trimEnd()).width > maxW && w.trim()) {
        lines.push(line.trimEnd());
        line = w.trimStart();
      } else {
        line = test;
      }
    }
    lines.push(line.trimEnd());
  });
  const lineHeightPx = l.fontSize * l.lineHeight;
  const width = l.width > 0 ? l.width : Math.max(1, ...lines.map((s) => ctx.measureText(s).width + indentPx));
  return { lines, width, height: Math.max(lineHeightPx, lines.length * lineHeightPx), lineHeightPx };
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

/** One text layer's lines, as the editor and exports paint them (moved from render.ts). */
export function drawText(ctx: CanvasRenderingContext2D, l: TextLayer): void {
  const t = layoutText(l), a0 = ctx.globalAlpha;
  const indentPx = indentOffsetPx(l);
  ctx.font = fontFor(l);
  applyLetterSpacing(ctx, l.letterSpacing);
  ctx.fillStyle = l.color;
  ctx.globalAlpha *= l.colorOpacity ?? 1;
  ctx.textBaseline = 'top';
  const pad = (t.lineHeightPx - l.fontSize) / 2;
  const hasStyledRuns = Boolean(l.runs?.length && l.runs.some((r) => r.bold || r.italic || r.underline || r.strike || r.color || r.href));

  if (!hasStyledRuns) {
    ctx.textAlign = l.align;
    const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
    t.lines.forEach((line, i) => ctx.fillText(line, ax, l.y + i * t.lineHeightPx + pad));
    drawTextDecoration(ctx, l, t);
  } else {
    const ascent = textAscent(l);
    const thick = Math.max(1, l.fontSize / 16);
    const runs = l.runs!;
    const rawText = applyTextCase(l.text, l.textCase);
    let searchFrom = 0;
    ctx.textAlign = 'left';
    t.lines.forEach((line, i) => {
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
      let x = l.align === 'center' ? l.x + (t.width - totalW) / 2 : l.align === 'right' ? l.x + t.width - indentPx - totalW : l.x + indentPx;
      const y = l.y + i * t.lineHeightPx + pad;
      const base = y + ascent;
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
    });
  }
  ctx.globalAlpha = a0;
  applyLetterSpacing(ctx, 0);
}
