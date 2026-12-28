import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

// Deterministic font metrics: 10px per character (space = 6px) for exact math without a real canvas.
vi.mock('../src/lib/media', () => ({
  createCanvas: () => ({}),
  ctx2d: () => {
    const calls: Array<{ text: string; x: number; y: number; scaleX: number }> = [];
    let curScaleX = 1;
    let tx = 0;
    const stack: Array<{ scaleX: number; tx: number }> = [];
    const ctx = {
      font: '',
      letterSpacing: '0px',
      fillStyle: '#000',
      globalAlpha: 1,
      textBaseline: 'top',
      textAlign: 'left',
      measureText: (s: string) => ({
        width: Array.from(s).reduce((sum, ch) => sum + (ch === ' ' || ch === '\u00a0' ? 6 : 10), 0),
        emHeightAscent: 12,
      }),
      save: () => stack.push({ scaleX: curScaleX, tx }),
      restore: () => {
        const prev = stack.pop();
        if (prev) { curScaleX = prev.scaleX; tx = prev.tx; }
      },
      translate: (dx: number) => { tx += dx * curScaleX; },
      scale: (sx: number) => { curScaleX *= sx; },
      fillText: (text: string, x: number, y: number) => {
        calls.push({ text, x: tx + x * curScaleX, y, scaleX: curScaleX });
      },
      fillRect: () => undefined,
      __calls: calls,
    };
    return ctx;
  },
}));

import type { DesignDoc, TextLayer } from '../src/engine/types';
import {
  DEFAULT_JUSTIFICATION,
  PT_TO_PX,
  cleanJustification,
  cleanParagraph,
  computeLineJustification,
  isJustifyAlign,
  resolveJustification,
  resolveParagraph,
} from '../src/engine/design/textJustify';
import { decorationRects, drawText, layoutText } from '../src/engine/design/textLayout';
import { textSvg } from '../src/engine/design/export';
import { commands as layerCommands } from '../src/engine/design/layer.commands';
import { exportDocToSearchablePdf } from '../src/engine/pdf/pdfSelectableExport';
import { importPdfToDesignDoc } from '../src/engine/pdf/pdfEditableImport';
import { extractPdfText } from '../src/engine/pdf/pdfInspect';
import { createDoc, insertLayer, newTextLayer } from '../src/engine/design/doc';

const makeText = (o: Partial<TextLayer> = {}): TextLayer => ({
  id: 't1',
  name: 'Text',
  type: 'text',
  visible: true,
  locked: false,
  opacity: 1,
  blend: 'normal',
  x: 10,
  y: 20,
  width: 200,
  text: 'one two three four five six',
  fontFamily: 'Inter',
  fontSize: 16,
  fontWeight: 400,
  color: '#112233',
  align: 'left',
  lineHeight: 1.5,
  letterSpacing: 0,
  ...o,
});

describe('textJustify — Illustrator-style justification engine', () => {
  it('recognizes all 7 alignments and keeps defaults implicit', () => {
    expect(isJustifyAlign('left')).toBe(false);
    expect(isJustifyAlign('center')).toBe(false);
    expect(isJustifyAlign('right')).toBe(false);
    expect(isJustifyAlign('justify-left')).toBe(true);
    expect(isJustifyAlign('justify-center')).toBe(true);
    expect(isJustifyAlign('justify-right')).toBe(true);
    expect(isJustifyAlign('justify-all')).toBe(true);

    expect(cleanJustification(undefined)).toBeUndefined();
    expect(cleanJustification({ ...DEFAULT_JUSTIFICATION })).toBeUndefined();
    expect(cleanParagraph(undefined)).toBeUndefined();
    expect(cleanParagraph({ indentLeft: 0, indentRight: 0, firstLine: 0, spaceBefore: 0, spaceAfter: 0 })).toBeUndefined();
    expect(cleanParagraph({ indentLeft: 12 })).toEqual({ indentLeft: 12 });
  });

  it('distributes leftover space in strict order: word → letter → glyphScale', () => {
    const base = {
      text: 'ab cd ef', // 2 word spaces, 7 letter gaps
      naturalWidth: 72, // 6*10 + 2*6
      spaceWidth: 6,
      align: 'justify-left' as const,
      isLastLineOfParagraph: false,
      fontSize: 16,
    };

    // Tier 1: +2px fits inside word max (2 * 6 * 0.25 = +3px).
    const t1 = computeLineJustification({ ...base, targetWidth: 74 });
    expect(t1.mode).toBe('justify');
    expect(t1.extraWordSpace).toBeCloseTo(1, 5);
    expect(t1.extraLetterSpace).toBeCloseTo(0, 5);
    expect(t1.glyphScaleX).toBeCloseTo(1, 5);
    expect(t1.renderedWidth).toBeCloseTo(74, 5);
    expect(t1.violation).toBe(false);

    // Tier 2: +6px fills word max (+3px) then +3px across 7 letter gaps (max 7 * 0.8 = +5.6px).
    const t2 = computeLineJustification({ ...base, targetWidth: 78 });
    expect(t2.extraWordSpace).toBeCloseTo(1.5, 5);
    expect(t2.extraLetterSpace).toBeCloseTo(3 / 7, 5);
    expect(t2.glyphScaleX).toBeCloseTo(1, 5);
    expect(t2.renderedWidth).toBeCloseTo(78, 5);
    expect(t2.violation).toBe(false);

    // Tier 3: +10px fills word max (+3px) + letter max (+5.6px) = 80.6px, then glyphScale covers +1.4px.
    const t3 = computeLineJustification({ ...base, targetWidth: 82 });
    expect(t3.extraWordSpace).toBeCloseTo(1.5, 5);
    expect(t3.extraLetterSpace).toBeCloseTo(0.8, 5);
    expect(t3.glyphScaleX).toBeCloseTo(82 / 80.6, 5);
    expect(t3.renderedWidth).toBeCloseTo(82, 5);
    expect(t3.violation).toBe(false);
  });

  it('flags violation on huge slack and honors locked [min=opt=max] limits strictly', () => {
    const unlocked = computeLineJustification({
      text: 'hi there',
      naturalWidth: 76,
      spaceWidth: 6,
      targetWidth: 200,
      align: 'justify-left',
      isLastLineOfParagraph: false,
      fontSize: 16,
    });
    expect(unlocked.violation).toBe(true);
    expect(unlocked.renderedWidth).toBeCloseTo(200, 2);

    const locked = computeLineJustification({
      text: 'hi there',
      naturalWidth: 76,
      spaceWidth: 6,
      targetWidth: 200,
      align: 'justify-center',
      justification: {
        wordSpacing: [100, 100, 100],
        letterSpacing: [0, 0, 0],
        glyphScale: [100, 100, 100],
      },
      isLastLineOfParagraph: false,
      fontSize: 16,
    });
    expect(locked.violation).toBe(true);
    expect(locked.extraWordSpace).toBe(0);
    expect(locked.extraLetterSpace).toBe(0);
    expect(locked.glyphScaleX).toBe(1);
    expect(locked.offsetX).toBeCloseTo((200 - 76) / 2, 5);
  });

  it('compresses space in order word → letter → glyphScale when optimal exceeds target', () => {
    const r = computeLineJustification({
      text: 'ab cd ef',
      naturalWidth: 72,
      spaceWidth: 6,
      targetWidth: 66, // deficit -6px
      align: 'justify-left',
      isLastLineOfParagraph: false,
      fontSize: 16,
    });
    // Word min delta = -1.2px each -> -2.4px total; remaining -3.6px into 7 letter gaps (min -0.8px each = -5.6px).
    expect(r.extraWordSpace).toBeCloseTo(-1.2, 5);
    expect(r.extraLetterSpace).toBeCloseTo(-3.6 / 7, 5);
    expect(r.glyphScaleX).toBeCloseTo(1, 5);
    expect(r.renderedWidth).toBeCloseTo(66, 5);
  });

  it('never stretches last line except justify-all', () => {
    const common = { text: 'short last', naturalWidth: 96, spaceWidth: 6, targetWidth: 200, isLastLineOfParagraph: true, fontSize: 16 };
    const jl = computeLineJustification({ ...common, align: 'justify-left' });
    expect(jl.mode).toBe('left');
    expect(jl.offsetX).toBe(0);
    expect(jl.extraWordSpace).toBe(0);

    const jc = computeLineJustification({ ...common, align: 'justify-center' });
    expect(jc.mode).toBe('center');
    expect(jc.offsetX).toBeCloseTo(52, 5);

    const jr = computeLineJustification({ ...common, align: 'justify-right' });
    expect(jr.mode).toBe('right');
    expect(jr.offsetX).toBeCloseTo(104, 5);

    const ja = computeLineJustification({ ...common, align: 'justify-all' });
    expect(ja.mode).toBe('justify');
    expect(ja.renderedWidth).toBeCloseTo(200, 2);
  });

  it('handles adversarial inputs: single word, single char, empty line, zero width, extreme/inverted settings', () => {
    // Single word modes
    expect(computeLineJustification({ text: 'Solo', naturalWidth: 40, spaceWidth: 6, targetWidth: 100, align: 'justify-all', justification: { singleWord: 'left' }, isLastLineOfParagraph: true, fontSize: 16 }).offsetX).toBe(0);
    expect(computeLineJustification({ text: 'Solo', naturalWidth: 40, spaceWidth: 6, targetWidth: 100, align: 'justify-all', justification: { singleWord: 'center' }, isLastLineOfParagraph: true, fontSize: 16 }).offsetX).toBeCloseTo(30, 5);
    expect(computeLineJustification({ text: 'Solo', naturalWidth: 40, spaceWidth: 6, targetWidth: 100, align: 'justify-all', justification: { singleWord: 'right' }, isLastLineOfParagraph: true, fontSize: 16 }).offsetX).toBeCloseTo(60, 5);
    const fullSolo = computeLineJustification({ text: 'Solo', naturalWidth: 40, spaceWidth: 6, targetWidth: 43, align: 'justify-all', justification: { singleWord: 'full' }, isLastLineOfParagraph: true, fontSize: 16 });
    expect(fullSolo.mode).toBe('justify');
    expect(fullSolo.extraLetterSpace).toBeGreaterThan(0);
    expect(fullSolo.renderedWidth).toBeCloseTo(43, 4);

    // Single character word with full justification: no div-by-0, no NaN
    const oneChar = computeLineJustification({ text: 'A', naturalWidth: 10, spaceWidth: 6, targetWidth: 50, align: 'justify-all', justification: { singleWord: 'full' }, isLastLineOfParagraph: true, fontSize: 16 });
    expect(Number.isFinite(oneChar.renderedWidth)).toBe(true);
    expect(Number.isFinite(oneChar.glyphScaleX)).toBe(true);

    // Empty / whitespace-only line
    const empty = computeLineJustification({ text: '   ', naturalWidth: 18, spaceWidth: 6, targetWidth: 200, align: 'justify-all', isLastLineOfParagraph: false, fontSize: 16 });
    expect(empty.mode).toBe('left');
    expect(empty.extraWordSpace).toBe(0);

    // Zero / negative width
    const zeroW = computeLineJustification({ text: 'a b', naturalWidth: 26, spaceWidth: 6, targetWidth: 0, align: 'justify-all', isLastLineOfParagraph: false, fontSize: 16 });
    expect(zeroW.mode).toBe('left');

    // Extreme / inverted / NaN justification & paragraph values
    const badJust = resolveJustification({
      wordSpacing: [200, Number.NaN, 50],
      letterSpacing: [999, -999, 0],
      glyphScale: [-50, 0, 9999],
      autoLeading: Number.POSITIVE_INFINITY,
    });
    expect(badJust.wordSpacing[0]).toBeLessThanOrEqual(badJust.wordSpacing[1]);
    expect(badJust.wordSpacing[1]).toBeLessThanOrEqual(badJust.wordSpacing[2]);
    expect(badJust.glyphScale[0]).toBeGreaterThanOrEqual(10);
    expect(badJust.glyphScale[2]).toBeLessThanOrEqual(400);
    expect(badJust.autoLeading).toBe(120);

    const badPara = resolveParagraph({
      indentLeft: -100,
      indentRight: Number.NaN,
      firstLine: -99999,
      spaceBefore: 99999,
      spaceAfter: -5,
    });
    expect(badPara.indentLeft).toBe(0);
    expect(badPara.indentRight).toBe(0);
    expect(badPara.firstLine).toBe(-2000);
    expect(badPara.spaceBefore).toBe(2000);
    expect(badPara.spaceAfter).toBe(0);
  });
});

describe('layoutText, drawText, decorationRects & textSvg parity', () => {
  it('applies paragraph indents and spaceBefore/spaceAfter cleanly', () => {
    const l = makeText({
      width: 120,
      text: 'alpha beta gamma\ndelta epsilon',
      paragraph: { indentLeft: 9, indentRight: 6, firstLine: 15, spaceBefore: 6, spaceAfter: 9 },
    });
    const t = layoutText(l);
    expect(t.lineMeta).toBeDefined();
    expect(t.lineMeta![0].isFirstLine).toBe(true);
    expect(t.lineMeta![0].leftInset).toBeCloseTo((9 + 15) * PT_TO_PX, 4);
    expect(t.lineMeta![0].rightInset).toBeCloseTo(6 * PT_TO_PX, 4);
    expect(t.lineMeta![1].leftInset).toBeCloseTo(9 * PT_TO_PX, 4);
    const p1Idx = t.lineMeta!.findIndex((m) => m.paraIndex === 1);
    expect(p1Idx).toBeGreaterThan(0);
    const gap = t.lineMeta![p1Idx].yOffset - t.lineMeta![p1Idx - 1].yOffset - t.lineHeightPx;
    expect(gap).toBeCloseTo((6 + 9) * PT_TO_PX, 4);
  });

  it('draws justified text and mixed B/I/U/S runs without errors and matches decoration width', () => {
    const { createCanvas, ctx2d } = { createCanvas: () => ({}), ctx2d: () => {
      const calls: Array<{ text: string; x: number; y: number }> = [];
      return {
        font: '', letterSpacing: '0px', fillStyle: '#000', globalAlpha: 1, textBaseline: 'top', textAlign: 'left',
        measureText: (s: string) => ({ width: Array.from(s).reduce((sum, ch) => sum + (ch === ' ' ? 6 : 10), 0), emHeightAscent: 12 }),
        save: () => undefined, restore: () => undefined, translate: () => undefined, scale: () => undefined,
        fillText: (text: string, x: number, y: number) => calls.push({ text, x, y }),
        fillRect: () => undefined,
        calls,
      };
    } };
    void createCanvas;

    const l = makeText({
      width: 140,
      text: 'alpha beta gamma delta epsilon',
      align: 'justify-left',
      underline: true,
      runs: [{ id: 'r1', start: 0, end: 5, bold: true, color: '#ff0000' }],
    });
    const t = layoutText(l);
    const ctx = ctx2d();
    drawText(ctx as unknown as CanvasRenderingContext2D, l);
    expect(ctx.calls.length).toBeGreaterThan(0);

    const bars = decorationRects(l, t, 12);
    expect(bars.length).toBe(t.lines.length);
    // First wrapped line is justified to fill width=140.
    expect(bars[0].w).toBeCloseTo(140, 1);

    // SVG output preserves justified attrs and mixed run tspans.
    const svg = textSvg(l, t, 12);
    expect(svg).toContain('word-spacing=');
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('fill="#ff0000"');
  });

  it('keeps legacy left/center/right plain SVG output untouched', () => {
    const l = makeText({ width: 200, text: 'Hello world', align: 'left' });
    const t = { lines: ['Hello world'], width: 200, lineHeightPx: 24 };
    const svg = textSvg(l, t, 12);
    expect(svg.startsWith('<text xml:space="preserve"')).toBe(true);
    expect(svg).not.toContain('word-spacing=');
  });

  it('handles minimum width (width: 1) without hanging or producing NaN', () => {
    const l = makeText({ width: 1, text: 'supercalifragilistic expialidocious', align: 'justify-all' });
    const t = layoutText(l);
    expect(t.lines.length).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(t.height)).toBe(true);
    expect(Number.isFinite(t.width)).toBe(true);
  });

  it('handles single-line paragraph with justify-left vs justify-all', () => {
    const base = makeText({ width: 240, text: 'Only one line' });
    const jlSvg = textSvg({ ...base, align: 'justify-left' }, layoutText({ ...base, align: 'justify-left' }), 12);
    expect(jlSvg).not.toContain('word-spacing=');
    const jaSvg = textSvg({ ...base, align: 'justify-all' }, layoutText({ ...base, align: 'justify-all' }), 12);
    expect(jaSvg).toContain('word-spacing=');
  });
});

describe('layer.commands zod schema', () => {
  it('accepts all 7 align values, justification and paragraph; rejects invalid values', () => {
    const addText = layerCommands.find((c) => c.id === 'designer.layer.add_text');
    expect(addText).toBeDefined();
    const ok = addText!.args.safeParse({
      text: 'Hello',
      x: 0,
      y: 0,
      width: 200,
      style: {
        align: 'justify-center',
        justification: {
          wordSpacing: [85, 100, 120],
          letterSpacing: [-2, 0, 4],
          glyphScale: [98, 100, 102],
          autoLeading: 125,
          singleWord: 'full',
        },
        paragraph: {
          indentLeft: 12,
          indentRight: 6,
          firstLine: -6,
          spaceBefore: 4,
          spaceAfter: 8,
        },
      },
    });
    expect(ok.success).toBe(true);

    const bad = addText!.args.safeParse({
      text: 'Hello',
      x: 0,
      y: 0,
      width: 200,
      style: { align: 'justify-bogus' },
    });
    expect(bad.success).toBe(false);

    const badTuple = addText!.args.safeParse({
      text: 'Hello',
      x: 0,
      y: 0,
      width: 200,
      style: { justification: { wordSpacing: [80, 100] } },
    });
    expect(badTuple.success).toBe(false);
  });
});

describe('PDF selectable export & editable import justification', () => {
  it('exports justified multi-paragraph text to selectable PDF preserving readable text', async () => {
    let doc: DesignDoc = createDoc('Justify PDF Test', 595, 842, '#ffffff');
    const layer = newTextLayer(
      'Body',
      'The quick brown fox jumps over the lazy dog repeatedly to create a full multi-line justified paragraph.\nSecond paragraph after spacing.',
      { x: 56, y: 80, width: 320 },
      {
        fontFamily: 'Inter',
        fontSize: 16,
        fontWeight: 400,
        color: '#111115',
        align: 'justify-left',
        lineHeight: 1.4,
        paragraph: { indentLeft: 12, firstLine: 18, spaceAfter: 10 },
        justification: { wordSpacing: [80, 100, 125], letterSpacing: [-5, 0, 5], glyphScale: [97, 100, 103] },
      },
    );
    doc = insertLayer(doc, layer, 'top');

    const res = await exportDocToSearchablePdf(doc, { allPages: true, fontBytes: () => null });
    expect(res.pageCount).toBe(1);
    expect(res.textLayersExported).toBe(1);
    const extracted = await extractPdfText(res.bytes);
    expect(extracted.fullText).toContain('quick');
    expect(extracted.fullText).toContain('Second');
    expect(extracted.fullText).toContain('paragraph');
  });

  it('detects justified alignment when importing a justified multi-line PDF paragraph', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([595, 842]);
    const fontSize = 12;
    const leftX = 60;
    const rightX = 460;
    const drawJustifiedLine = (words: string[], y: number, stretch: boolean) => {
      const joined = words.join(' ');
      const natW = font.widthOfTextAtSize(joined, fontSize);
      const extra = stretch && words.length > 1 ? (rightX - leftX - natW) / (words.length - 1) : 0;
      let cx = leftX;
      for (const w of words) {
        page.drawText(w, { x: cx, y, size: fontSize, font, color: rgb(0.1, 0.1, 0.1) });
        cx += font.widthOfTextAtSize(w + ' ', fontSize) + extra;
      }
    };

    // 3-line justified paragraph
    drawJustifiedLine(['Open', 'Gen', 'Studio', 'builds', 'sharp', 'vector', 'and', 'typographic', 'layouts'], 760, true);
    drawJustifiedLine(['with', 'exact', 'left', 'and', 'right', 'margins', 'across', 'every', 'full', 'line'], 744, true);
    drawJustifiedLine(['and', 'a', 'short', 'last', 'line.'], 728, false);

    // 3-line ragged-left paragraph far below
    page.drawText('Short ragged line one', { x: leftX, y: 600, size: fontSize, font });
    page.drawText('A much longer ragged second line of prose here', { x: leftX, y: 584, size: fontSize, font });
    page.drawText('Tiny end.', { x: leftX, y: 568, size: fontSize, font });

    const bytes = await pdf.save();
    const imported = await importPdfToDesignDoc(bytes, 'justify-import.pdf', { skipRaster: true });
    const textLayers = imported.doc.layers.filter((l): l is TextLayer => l.type === 'text');
    expect(textLayers.length).toBeGreaterThanOrEqual(2);
    const justLayer = textLayers.find((l) => l.text.includes('Open Gen Studio'));
    const raggedLayer = textLayers.find((l) => l.text.includes('Short ragged'));
    expect(justLayer?.align).toBe('justify-left');
    expect(raggedLayer?.align).toBe('left');
  });
});
