import { createCanvas, ctx2d } from '../../lib/media';
import type { TextRun } from '../color/paintTypes';
import type { TextLayer } from '../types';
import { fontStack } from './doc';
import { indentOffsetPx } from './richText';
import { applyTextCase, decorationRects, fontFor } from './textLayout';
import {
  computeLineJustification,
  defaultLineMeta,
  isJustifyAlign,
  wordSpaceDeltaForLetterSpacing,
  type LaidOutLine,
} from './textJustify';

let svgMeasureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D {
  if (!svgMeasureCtx) svgMeasureCtx = ctx2d(createCanvas(8, 8));
  return svgMeasureCtx;
}

function splitRuns(line: string, lineOffset: number, runs: readonly TextRun[]): Array<{ text: string; run?: TextRun }> {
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

/** Full SVG markup for a text layer (legacy plain, outlined paths, justified, paragraph-indented, or mixed runs). */
export function renderTextSvg(
  l: TextLayer,
  t: { lines: string[]; width: number; lineHeightPx: number; lineMeta?: LaidOutLine[] },
  ascent: number,
  paths: string[] | undefined,
  xmlEscape: (s: string) => string,
  n: (v: number) => string,
): string {
  const indentPx = indentOffsetPx(l);
  const fo = l.colorOpacity != null && l.colorOpacity < 1 ? ` fill-opacity="${n(Math.max(0, l.colorOpacity))}"` : '';
  const bars = decorationRects(l, t, ascent).map((r) => `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${xmlEscape(l.color)}"${fo}/>`).join('');
  if (paths) {
    const el = `<g fill="${xmlEscape(l.color)}"${fo}>${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`;
    return bars ? `<g>${el}${bars}</g>` : el;
  }
  const hasRuns = Boolean(l.runs?.length && l.runs.some((r) => r.bold || r.italic || r.underline || r.strike || r.color || r.href));
  if (isJustifyAlign(l.align) || l.paragraph || hasRuns) return justifiedTextSvg(l, t, ascent, xmlEscape, n, bars);
  const anchor = l.align === 'center' ? 'middle' : l.align === 'right' ? 'end' : 'start';
  const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
  const pad = (t.lineHeightPx - l.fontSize) / 2;
  const spans = t.lines.map((line, i) => `<tspan x="${n(ax)}" y="${n(l.y + i * t.lineHeightPx + pad + ascent)}">${xmlEscape(line)}</tspan>`).join('');
  const spacing = l.letterSpacing ? ` letter-spacing="${n(l.letterSpacing)}"` : '';
  const el = `<text xml:space="preserve" font-family="${xmlEscape(fontStack(l.fontFamily))}" font-size="${n(l.fontSize)}" font-weight="${l.fontWeight}"${l.italic ? ' font-style="italic"' : ''} fill="${xmlEscape(l.color)}"${fo} text-anchor="${anchor}"${spacing}>${spans}</text>`;
  return bars ? `<g>${el}${bars}</g>` : el;
}

/** SVG markup for justified, paragraph-indented, or mixed-run text layers (keeps export.ts < 30 KB). */
function justifiedTextSvg(
  l: TextLayer,
  t: { lines: string[]; width: number; lineHeightPx: number; lineMeta?: LaidOutLine[] },
  ascent: number,
  xmlEscape: (s: string) => string,
  n: (v: number) => string,
  plainBars = '',
): string {
  const ctx = measurer();
  const baseFont = fontFor(l);
  ctx.font = baseFont;
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${l.letterSpacing}px`;

  const spaceW = ctx.measureText(' ').width;
  const indentPx = indentOffsetPx(l);
  const meta = t.lineMeta ?? defaultLineMeta(t.lines, t.width, t.lineHeightPx, indentPx);
  const pad = (t.lineHeightPx - l.fontSize) / 2;
  const fo = l.colorOpacity != null && l.colorOpacity < 1 ? ` fill-opacity="${n(Math.max(0, l.colorOpacity))}"` : '';
  const hasRuns = Boolean(l.runs?.length && l.runs.some((r) => r.bold || r.italic || r.underline || r.strike || r.color || r.href));
  const rawText = hasRuns ? applyTextCase(l.text, l.textCase) : '';
  const thick = Math.max(1, l.fontSize / 16);
  let searchFrom = 0;

  const lineNodes: string[] = [];
  const runBars: string[] = [];

  t.lines.forEach((line, i) => {
    if (!line) return;
    const m = meta[i];
    const baseY = l.y + m.yOffset + pad + ascent;
    let segs: Array<{ text: string; run?: TextRun }> = [{ text: line }];
    let natW = 0;
    if (hasRuns) {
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
      segs = splitRuns(line, lineOff, l.runs!);
      for (const s of segs) {
        ctx.font = fontFor({
          fontFamily: l.fontFamily,
          fontSize: l.fontSize,
          fontWeight: s.run?.bold ? Math.max(700, l.fontWeight) : l.fontWeight,
          italic: s.run?.italic ?? l.italic,
        });
        natW += ctx.measureText(s.text).width;
      }
      ctx.font = baseFont;
    } else {
      natW = ctx.measureText(line).width;
    }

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
    const totalLetter = l.letterSpacing + just.extraLetterSpace;
    const ws = Math.abs(just.extraLetterSpace) > 1e-4
      ? wordSpaceDeltaForLetterSpacing(just.extraWordSpace, just.extraLetterSpace)
      : just.extraWordSpace;
    const lsAttr = Math.abs(totalLetter) > 1e-4 ? ` letter-spacing="${n(totalLetter)}"` : '';
    const wsAttr = just.mode === 'justify' && Math.abs(ws) > 1e-4 ? ` word-spacing="${n(ws)}"` : '';
    const scaled = just.mode === 'justify' && Math.abs(just.glyphScaleX - 1) > 1e-4;
    const tx = scaled ? 0 : x;

    let content: string;
    if (!hasRuns) {
      content = xmlEscape(line);
    } else {
      let curX = 0;
      content = segs.map((s, si) => {
        const fw = s.run?.bold ? Math.max(700, l.fontWeight) : l.fontWeight;
        const fi = s.run?.italic ?? l.italic;
        ctx.font = fontFor({ fontFamily: l.fontFamily, fontSize: l.fontSize, fontWeight: fw, italic: fi });
        const segW = ctx.measureText(s.text).width;
        const segSpaces = (s.text.match(/[ \u00a0]/g) ?? []).length;
        const segChars = Array.from(s.text).length;
        const letterGaps = Math.max(0, si === segs.length - 1 ? segChars - 1 : segChars);
        const drawnW = (segW + segSpaces * just.extraWordSpace + letterGaps * just.extraLetterSpace) * just.glyphScaleX;
        const barColor = xmlEscape(s.run?.color ?? l.color);
        const barFo = s.run?.colorOpacity != null && s.run.colorOpacity < 1
          ? ` fill-opacity="${n(Math.max(0, s.run.colorOpacity))}"`
          : fo;
        if (l.underline || l.href || s.run?.underline || s.run?.href) {
          runBars.push(`<rect x="${n(x + curX)}" y="${n(baseY + l.fontSize * 0.1)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
        }
        if (l.strike || s.run?.strike) {
          runBars.push(`<rect x="${n(x + curX)}" y="${n(baseY - l.fontSize * 0.3 - thick / 2)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
        }
        curX += drawnW;
        const attrs = [
          s.run?.bold ? ` font-weight="${fw}"` : '',
          s.run?.italic !== undefined ? ` font-style="${s.run.italic ? 'italic' : 'normal'}"` : '',
          s.run?.color ? ` fill="${xmlEscape(s.run.color)}"` : '',
          s.run?.colorOpacity != null && s.run.colorOpacity < 1 ? ` fill-opacity="${n(Math.max(0, s.run.colorOpacity))}"` : '',
        ].join('');
        return attrs ? `<tspan${attrs}>${xmlEscape(s.text)}</tspan>` : xmlEscape(s.text);
      }).join('');
      ctx.font = baseFont;
    }

    const textEl = `<text xml:space="preserve" x="${n(tx)}" y="${n(baseY)}" font-family="${xmlEscape(fontStack(l.fontFamily))}" font-size="${n(l.fontSize)}" font-weight="${l.fontWeight}"${l.italic ? ' font-style="italic"' : ''} fill="${xmlEscape(l.color)}"${fo} text-anchor="start"${lsAttr}${wsAttr}>${content}</text>`;
    lineNodes.push(scaled ? `<g transform="translate(${n(x)} 0) scale(${n(just.glyphScaleX)} 1)">${textEl}</g>` : textEl);
  });

  if ('letterSpacing' in c) c.letterSpacing = '0px';
  const body = lineNodes.join('') + (hasRuns ? runBars.join('') : plainBars);
  return body ? `<g>${body}</g>` : `<g/>`;
}
