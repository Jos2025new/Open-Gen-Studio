import { createCanvas, ctx2d } from '../../lib/media';
import type { TextRun } from '../color/paintTypes';
import type { TextLayer } from '../types';
import { fontStack } from './doc';
import { indentOffsetPx } from './richText';
import {
  applyTextCase,
  decorationRects,
  fontFor,
  hasStyledRuns,
  lineOffsetInRaw,
  runFont,
  splitLineRuns,
} from './textLayout';
import {
  computeLineJustification,
  defaultLineMeta,
  forEachSpacedPiece,
  isJustifyAlign,
  listMarkerEnd,
  needsJustifyTransform,
  type LaidOutLine,
} from './textJustify';

let svgMeasureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D {
  if (!svgMeasureCtx) svgMeasureCtx = ctx2d(createCanvas(8, 8));
  return svgMeasureCtx;
}

/** Full SVG markup for a text layer (legacy plain, outlined paths, justified, paragraph-indented, or mixed runs). */
export function renderTextSvg(
  l: TextLayer,
  t: { lines: string[]; width: number; lineHeightPx: number; lineMeta?: LaidOutLine[] },
  ascent: number,
  paths: string[] | undefined,
  xmlEscape: (s: string) => string,
  n: (v: number) => string,
  justifyMode: 'attr' | 'tspan' = 'attr',
): string {
  const indentPx = indentOffsetPx(l);
  const fo = l.colorOpacity != null && l.colorOpacity < 1 ? ` fill-opacity="${n(Math.max(0, l.colorOpacity))}"` : '';
  const decoAttr = paths ? '' : ' data-ogs="text-deco"';
  const bars = decorationRects(l, t, ascent).map((r) => `<rect${decoAttr} x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${xmlEscape(l.color)}"${fo}/>`).join('');
  if (paths) {
    const el = `<g fill="${xmlEscape(l.color)}"${fo}>${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`;
    return bars ? `<g>${el}${bars}</g>` : el;
  }
  const styled = hasStyledRuns(l);
  if (isJustifyAlign(l.align) || l.paragraph || styled) {
    return justifiedTextSvg(l, t, ascent, xmlEscape, n, bars, styled, justifyMode);
  }
  const anchor = l.align === 'center' ? 'middle' : l.align === 'right' ? 'end' : 'start';
  const ax = l.align === 'center' ? l.x + t.width / 2 : l.align === 'right' ? l.x + t.width - indentPx : l.x + indentPx;
  const pad = (t.lineHeightPx - l.fontSize) / 2;
  const spans = t.lines.map((line, i) => `<tspan x="${n(ax)}" y="${n(l.y + i * t.lineHeightPx + pad + ascent)}">${xmlEscape(line)}</tspan>`).join('');
  const spacing = l.letterSpacing ? ` letter-spacing="${n(l.letterSpacing)}"` : '';
  const el = `<text xml:space="preserve" font-family="${xmlEscape(fontStack(l.fontFamily))}" font-size="${n(l.fontSize)}" font-weight="${l.fontWeight}"${l.italic ? ' font-style="italic"' : ''} fill="${xmlEscape(l.color)}"${fo} text-anchor="${anchor}"${spacing}>${spans}</text>`;
  return bars ? `<g>${el}${bars}</g>` : el;
}

function runTspanAttrs(l: TextLayer, run: TextRun | undefined, xmlEscape: (s: string) => string, n: (v: number) => string): string {
  if (!run) return '';
  const fw = run.bold === true ? Math.max(700, l.fontWeight) : run.bold === false ? 400 : l.fontWeight;
  return [
    run.bold !== undefined && fw !== l.fontWeight ? ` font-weight="${fw}"` : '',
    run.italic !== undefined ? ` font-style="${run.italic ? 'italic' : 'normal'}"` : '',
    run.color ? ` fill="${xmlEscape(run.color)}"` : '',
    run.colorOpacity != null && Math.abs(run.colorOpacity - (l.colorOpacity ?? 1)) > 1e-4 ? ` fill-opacity="${n(Math.max(0, Math.min(1, run.colorOpacity)))}"` : '',
  ].join('');
}

/** SVG markup for justified, paragraph-indented, or mixed-run text layers (keeps export.ts < 30 KB). */
function justifiedTextSvg(
  l: TextLayer,
  t: { lines: string[]; width: number; lineHeightPx: number; lineMeta?: LaidOutLine[] },
  ascent: number,
  xmlEscape: (s: string) => string,
  n: (v: number) => string,
  plainBars: string,
  styled: boolean,
  justifyMode: 'attr' | 'tspan',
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
  const rawText = styled ? applyTextCase(l.text, l.textCase) : '';
  const thick = Math.max(1, l.fontSize / 16);
  let searchFrom = 0;

  const lineNodes: string[] = [];
  const runBars: string[] = [];

  t.lines.forEach((line, i) => {
    if (!line) return;
    const m = meta[i];
    const baseY = l.y + m.yOffset + pad + ascent;
    const skipPrefix = m.isFirstLine ? listMarkerEnd(line, l.listStyle) : 0;
    let segs: Array<{ text: string; run?: TextRun }> = [{ text: line }];
    let natW = 0;
    if (styled) {
      const { lineOff, nextFrom } = lineOffsetInRaw(rawText, line, searchFrom);
      searchFrom = nextFrom;
      segs = splitLineRuns(line, lineOff, l.runs!);
      for (const s of segs) {
        ctx.font = runFont(l, s.run);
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
      skipPrefix,
    });
    const x = l.x + m.leftInset + just.offsetX;
    const stretch = needsJustifyTransform(just);
    const scaled = stretch && Math.abs(just.glyphScaleX - 1) > 1e-4;
    const tx = scaled ? 0 : x;
    const useTspan = justifyMode === 'tspan' && stretch;
    const totalLetter = l.letterSpacing + just.extraLetterSpace;
    const lsAttr = (!useTspan || Math.abs(just.extraLetterSpace) <= 1e-4) && Math.abs(totalLetter) > 1e-4 ? ` letter-spacing="${n(totalLetter)}"` : '';
    const wsAttr = !useTspan && stretch && Math.abs(just.extraWordSpace) > 1e-4
      ? ` word-spacing="${n(just.extraWordSpace)}"`
      : '';

    let content: string;
    if (useTspan) {
      let curX = 0;
      let baseOffset = 0;
      const parts: string[] = [];
      segs.forEach((s, si) => {
        ctx.font = runFont(l, s.run);
        const segStart = curX;
        const attrs = runTspanAttrs(l, s.run, xmlEscape, n);
        forEachSpacedPiece(
          s.text,
          just.extraLetterSpace,
          (piece) => {
            const w = ctx.measureText(piece.text).width;
            if (!piece.isSpace) {
              parts.push(`<tspan x="${n(tx + curX)}" y="${n(baseY)}"${attrs}>${xmlEscape(piece.text)}</tspan>`);
            }
            curX += w + piece.spaceCount * just.extraWordSpace + (piece.isLastInLine ? 0 : just.extraLetterSpace);
          },
          { isSegmentEnd: si === segs.length - 1, baseOffset, skipPrefix },
        );
        if (styled) {
          const drawnW = (curX - segStart) * just.glyphScaleX;
          const barColor = xmlEscape(s.run?.color ?? l.color);
          const effBarOp = s.run?.colorOpacity ?? l.colorOpacity ?? 1;
          const barFo = effBarOp < 1 ? ` fill-opacity="${n(Math.max(0, effBarOp))}"` : '';
          if (l.underline || l.href || s.run?.underline || s.run?.href) {
            runBars.push(`<rect data-ogs="text-deco" x="${n(x + segStart * just.glyphScaleX)}" y="${n(baseY + l.fontSize * 0.1)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
          }
          if (l.strike || s.run?.strike) {
            runBars.push(`<rect data-ogs="text-deco" x="${n(x + segStart * just.glyphScaleX)}" y="${n(baseY - l.fontSize * 0.3 - thick / 2)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
          }
        }
        baseOffset += s.text.length;
      });
      ctx.font = baseFont;
      content = parts.join('');
    } else if (!styled) {
      content = xmlEscape(line);
    } else {
      let curX = 0;
      let baseOffset = 0;
      content = segs.map((s, si) => {
        ctx.font = runFont(l, s.run);
        let segUnscaled = 0;
        forEachSpacedPiece(
          s.text,
          just.extraLetterSpace,
          (piece) => {
            segUnscaled += ctx.measureText(piece.text).width
              + piece.spaceCount * just.extraWordSpace
              + (piece.isLastInLine ? 0 : just.extraLetterSpace);
          },
          { isSegmentEnd: si === segs.length - 1, baseOffset, skipPrefix },
        );
        baseOffset += s.text.length;
        const drawnW = segUnscaled * just.glyphScaleX;
        const barColor = xmlEscape(s.run?.color ?? l.color);
        const effBarOp = s.run?.colorOpacity ?? l.colorOpacity ?? 1;
        const barFo = effBarOp < 1 ? ` fill-opacity="${n(Math.max(0, effBarOp))}"` : '';
        if (l.underline || l.href || s.run?.underline || s.run?.href) {
          runBars.push(`<rect data-ogs="text-deco" x="${n(x + curX)}" y="${n(baseY + l.fontSize * 0.1)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
        }
        if (l.strike || s.run?.strike) {
          runBars.push(`<rect data-ogs="text-deco" x="${n(x + curX)}" y="${n(baseY - l.fontSize * 0.3 - thick / 2)}" width="${n(drawnW)}" height="${n(thick)}" fill="${barColor}"${barFo}/>`);
        }
        curX += drawnW;
        const attrs = runTspanAttrs(l, s.run, xmlEscape, n);
        return attrs ? `<tspan${attrs}>${xmlEscape(s.text)}</tspan>` : xmlEscape(s.text);
      }).join('');
      ctx.font = baseFont;
    }

    const textEl = `<text xml:space="preserve" x="${n(tx)}" y="${n(baseY)}" font-family="${xmlEscape(fontStack(l.fontFamily))}" font-size="${n(l.fontSize)}" font-weight="${l.fontWeight}"${l.italic ? ' font-style="italic"' : ''} fill="${xmlEscape(l.color)}"${fo} text-anchor="start"${lsAttr}${wsAttr}>${content}</text>`;
    lineNodes.push(scaled ? `<g transform="translate(${n(x)} 0) scale(${n(just.glyphScaleX)} 1)">${textEl}</g>` : textEl);
  });

  if ('letterSpacing' in c) c.letterSpacing = '0px';
  const body = lineNodes.join('') + (styled ? runBars.join('') : plainBars);
  return body ? `<g>${body}</g>` : `<g/>`;
}
