import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

// Deterministic font metrics: 10px per grapheme (space = 6px, bold = 12px) so math & parity are exact without a real canvas.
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
      measureText: (s: string) => {
        const isBold = /\b700\b/.test(ctx.font);
        const charW = isBold ? 12 : 10;
        const width = Array.from(s).reduce((sum, ch) => {
          if (ch === '\u0301') return sum;
          return sum + (ch === ' ' || ch === '\u00a0' ? 6 : charW);
        }, 0);
        return { width, emHeightAscent: 12 };
      },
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
  forEachSpacedPiece,
  isJustifyAlign,
  listMarkerEnd,
  resolveJustification,
  resolveParagraph,
  splitGraphemes,
} from '../src/engine/design/textJustify';
import { decorationRects, drawText, layoutText } from '../src/engine/design/textLayout';
import { clearTextFormattingPatch, toggleChecklistAtPoint } from '../src/engine/design/richText';
import { textSvg } from '../src/engine/design/export';
import { commands as layerCommands } from '../src/engine/design/layer.commands';
import { normalizeLayer } from '../src/engine/planSteps/layer';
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
  it('recognizes all 7 alignments, uses glyphScale [100,100,100] default, omits default fields in clean*', () => {
    expect(DEFAULT_JUSTIFICATION.glyphScale).toEqual([100, 100, 100]);
    expect('autoLeading' in DEFAULT_JUSTIFICATION).toBe(false);
    expect(isJustifyAlign('left')).toBe(false);
    expect(isJustifyAlign('justify-left')).toBe(true);
    expect(isJustifyAlign('justify-all')).toBe(true);

    expect(cleanJustification(undefined)).toBeUndefined();
    expect(cleanJustification({ ...DEFAULT_JUSTIFICATION })).toBeUndefined();
    // Only non-default fields are serialized.
    expect(cleanJustification({ singleWord: 'center' })).toEqual({ singleWord: 'center' });
    expect(cleanParagraph(undefined)).toBeUndefined();
    expect(cleanParagraph({ indentLeft: 0, spaceAfter: 0 })).toBeUndefined();
    expect(cleanParagraph({ indentLeft: 12 })).toEqual({ indentLeft: 12 });
  });

  it('distributes leftover space in strict order: word → letter → glyphScale', () => {
    const base = {
      text: 'ab cd ef', // 2 word spaces, 7 letter gaps
      naturalWidth: 72,
      spaceWidth: 6,
      align: 'justify-left' as const,
      justification: { glyphScale: [97, 100, 103] as [number, number, number] },
      isLastLineOfParagraph: false,
      fontSize: 16,
    };

    const t1 = computeLineJustification({ ...base, targetWidth: 74 });
    expect(t1.extraWordSpace).toBeCloseTo(1, 5);
    expect(t1.extraLetterSpace).toBeCloseTo(0, 5);
    expect(t1.glyphScaleX).toBeCloseTo(1, 5);
    expect(t1.renderedWidth).toBeCloseTo(74, 5);

    const t2 = computeLineJustification({ ...base, targetWidth: 78 });
    expect(t2.extraWordSpace).toBeCloseTo(1.5, 5);
    expect(t2.extraLetterSpace).toBeCloseTo(3 / 7, 5);
    expect(t2.glyphScaleX).toBeCloseTo(1, 5);
    expect(t2.renderedWidth).toBeCloseTo(78, 5);

    const t3 = computeLineJustification({ ...base, targetWidth: 82 });
    expect(t3.extraWordSpace).toBeCloseTo(1.5, 5);
    expect(t3.extraLetterSpace).toBeCloseTo(0.8, 5);
    expect(t3.glyphScaleX).toBeCloseTo(82 / 80.6, 5);
    expect(t3.renderedWidth).toBeCloseTo(82, 5);
    expect(t3.violation).toBe(false);
  });

  it('respects locked wordSpacing in Tier 4 and overflows singleWord=full into letter spacing', () => {
    const lockedWord = computeLineJustification({
      text: 'hi there',
      naturalWidth: 76,
      spaceWidth: 6,
      targetWidth: 200,
      align: 'justify-left',
      justification: { wordSpacing: [100, 100, 100], letterSpacing: [-5, 0, 5], glyphScale: [100, 100, 100] },
      isLastLineOfParagraph: false,
      fontSize: 16,
    });
    expect(lockedWord.violation).toBe(true);
    expect(lockedWord.extraWordSpace).toBe(0);
    expect(lockedWord.extraLetterSpace).toBeCloseTo(0.8, 5);

    const soloFull = computeLineJustification({
      text: 'Solo',
      naturalWidth: 40,
      spaceWidth: 6,
      targetWidth: 100,
      align: 'justify-all',
      justification: { singleWord: 'full', letterSpacing: [0, 0, 5] },
      isLastLineOfParagraph: true,
      fontSize: 16,
    });
    expect(soloFull.violation).toBe(true);
    expect(soloFull.renderedWidth).toBeCloseTo(100, 3);
  });

  it('applies optimal spacing on last line and compresses symmetrically down to min', () => {
    const lastOpt = computeLineJustification({
      text: 'end line',
      naturalWidth: 76,
      spaceWidth: 6,
      targetWidth: 200,
      align: 'justify-left',
      justification: { wordSpacing: [80, 120, 140], letterSpacing: [0, 2, 5], glyphScale: [100, 100, 100] },
      isLastLineOfParagraph: true,
      fontSize: 16,
    });
    expect(lastOpt.mode).toBe('left');
    expect(lastOpt.extraWordSpace).toBeCloseTo(1.2, 5);
    expect(lastOpt.extraLetterSpace).toBeCloseTo(0.32, 5);

    const compressed = computeLineJustification({
      text: 'ab cd ef',
      naturalWidth: 72,
      spaceWidth: 6,
      targetWidth: 66,
      align: 'justify-left',
      isLastLineOfParagraph: false,
      fontSize: 16,
    });
    expect(compressed.extraWordSpace).toBeCloseTo(-1.2, 5);
    expect(compressed.extraLetterSpace).toBeCloseTo(-3.6 / 7, 5);
    expect(compressed.renderedWidth).toBeCloseTo(66, 5);
  });

  it('handles single char, empty line, zero width, grapheme clusters, list marker space & extreme values', () => {
    // Combining accent stays as 1 grapheme cluster
    expect(splitGraphemes('e\u0301a')).toEqual(['e\u0301', 'a']);

    // Bullet list marker trailing space is never stretched
    const markerLen = listMarkerEnd('• one two', 'bullet');
    expect(markerLen).toBe(2);
    const spaces: number[] = [];
    forEachSpacedPiece('• one two', 0, (p) => { if (p.isSpace) spaces.push(p.spaceCount); }, { skipPrefix: markerLen });
    expect(spaces).toEqual([0, 1]);

    // U+2003 em-space is not stretched
    const emSpaces: number[] = [];
    forEachSpacedPiece('\u2003one two', 0, (p) => { if (p.isSpace) emSpaces.push(p.spaceCount); });
    expect(emSpaces).toEqual([1]);

    const oneChar = computeLineJustification({ text: 'A', naturalWidth: 10, spaceWidth: 6, targetWidth: 50, align: 'justify-all', justification: { singleWord: 'full' }, isLastLineOfParagraph: true, fontSize: 16 });
    expect(Number.isFinite(oneChar.renderedWidth)).toBe(true);
    expect(computeLineJustification({ text: '   ', naturalWidth: 18, spaceWidth: 6, targetWidth: 200, align: 'justify-all', isLastLineOfParagraph: false, fontSize: 16 }).mode).toBe('left');
    expect(computeLineJustification({ text: 'a b', naturalWidth: 26, spaceWidth: 6, targetWidth: 0, align: 'justify-all', isLastLineOfParagraph: false, fontSize: 16 }).mode).toBe('left');

    const badJust = resolveJustification({ wordSpacing: [200, Number.NaN, 50], letterSpacing: [999, -999, 0], glyphScale: [-50, 0, 9999] });
    expect(badJust.wordSpacing[0]).toBeLessThanOrEqual(badJust.wordSpacing[1]);
    expect(badJust.glyphScale[0]).toBeGreaterThanOrEqual(10);
    const badPara = resolveParagraph({ indentLeft: -100, indentRight: Number.NaN, firstLine: -99999, spaceBefore: 99999, spaceAfter: -5 });
    expect(badPara.indentLeft).toBe(0);
    expect(badPara.firstLine).toBe(-2000);
    expect(badPara.spaceBefore).toBe(2000);
  });
});

describe('layoutText, drawText, decorationRects, SVG parity & richText', () => {
  it('clamps negative firstLine indent >= 0, applies indents/spacing & measures bold runs on wrap', () => {
    const clamped = layoutText(makeText({ width: 200, text: 'hello world', paragraph: { firstLine: -50 } }));
    expect(clamped.lineMeta![0].leftInset).toBe(0);

    const para = layoutText(makeText({
      width: 120,
      text: 'alpha beta gamma\ndelta epsilon',
      paragraph: { indentLeft: 9, indentRight: 6, firstLine: 15, spaceBefore: 6, spaceAfter: 9 },
    }));
    expect(para.lineMeta![0].leftInset).toBeCloseTo((9 + 15) * PT_TO_PX, 4);
    const p1Idx = para.lineMeta!.findIndex((m) => m.paraIndex === 1);
    expect(para.lineMeta![p1Idx].yOffset - para.lineMeta![p1Idx - 1].yOffset - para.lineHeightPx).toBeCloseTo((6 + 9) * PT_TO_PX, 4);

    // Bold run widens characters (12px vs 10px), so wrapping occurs earlier than regular text.
    const regular = layoutText(makeText({ width: 110, text: 'abcdef ghijk' }));
    const bold = layoutText(makeText({ width: 110, text: 'abcdef ghijk', runs: [{ id: 'b', start: 0, end: 12, bold: true }] }));
    expect(regular.lines.length).toBe(2);
    expect(bold.lines.length).toBe(2);
    const tightReg = layoutText(makeText({ width: 130, text: 'abcdef ghijk' }));
    const tightBold = layoutText(makeText({ width: 130, text: 'abcdef ghijk', runs: [{ id: 'b', start: 0, end: 12, bold: true }] }));
    expect(tightReg.lines.length).toBe(1);
    expect(tightBold.lines.length).toBe(2);
  });

  it('matches SVG word-spacing directly (no extraLetter subtraction) and supports tspan mode for svg2pdf', () => {
    const l = makeText({
      width: 100,
      text: 'ab cd ef',
      align: 'justify-all',
      underline: true,
      justification: { wordSpacing: [100, 100, 125], letterSpacing: [0, 0, 5], glyphScale: [100, 100, 100] },
    });
    const t = layoutText(l);
    const just = computeLineJustification({
      text: 'ab cd ef',
      naturalWidth: 72,
      spaceWidth: 6,
      targetWidth: 100,
      align: 'justify-all',
      justification: l.justification,
      isLastLineOfParagraph: true,
      fontSize: 16,
    });
    const svg = textSvg(l, t, 12);
    expect(svg).toContain(`word-spacing="${Math.round(just.extraWordSpace * 1000) / 1000}"`);
    const bars = decorationRects(l, t, 12);
    expect(bars[0].w).toBeCloseTo(just.renderedWidth, 4);

    // tspan mode emits explicit x per piece (for svg2pdf.js parity)
    const pdfSvg = textSvg(l, t, 12, undefined, 'tspan');
    expect(pdfSvg).not.toContain('word-spacing=');
    expect(pdfSvg).not.toContain('letter-spacing=');
    expect(pdfSvg).toContain('<tspan x=');
  });

  it('clears paragraph/justification in clearTextFormattingPatch and honors lineMeta in toggleChecklistAtPoint', () => {
    const cleared = clearTextFormattingPatch();
    expect('paragraph' in cleared && cleared.paragraph).toBeUndefined();
    expect('justification' in cleared && cleared.justification).toBeUndefined();

    const checkLayer = makeText({
      x: 10, y: 20, width: 200, fontSize: 16, lineHeight: 1.5,
      listStyle: 'check',
      text: '☐ First\n☐ Second',
      paragraph: { spaceAfter: 24 },
    });
    const lay = layoutText(checkLayer);
    const p1Y = checkLayer.y + lay.lineMeta![1].yOffset + 8;
    expect(toggleChecklistAtPoint(checkLayer, 14, p1Y, lay.width, lay.lineMeta)).toBe('☐ First\n☑ Second');
  });

  it('draws mixed runs justified cleanly and leaves legacy left SVG untouched', () => {
    const l = makeText({
      width: 140,
      text: 'alpha beta gamma delta epsilon',
      align: 'justify-left',
      underline: true,
      runs: [{ id: 'r1', start: 0, end: 5, bold: true, color: '#ff0000' }],
    });
    const t = layoutText(l);
    const ctx = {
      font: '', letterSpacing: '0px', fillStyle: '#000', globalAlpha: 1, textBaseline: 'top', textAlign: 'left',
      measureText: (s: string) => ({ width: Array.from(s).reduce((sum, ch) => sum + (ch === ' ' ? 6 : 10), 0), emHeightAscent: 12 }),
      save: () => undefined, restore: () => undefined, translate: () => undefined, scale: () => undefined,
      fillText: () => undefined, fillRect: () => undefined,
    };
    expect(() => drawText(ctx as unknown as CanvasRenderingContext2D, l)).not.toThrow();
    const svg = textSvg(l, t, 12);
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('fill="#ff0000"');

    const legacy = makeText({ width: 200, text: 'Hello world', align: 'left' });
    expect(textSvg(legacy, { lines: ['Hello world'], width: 200, lineHeightPx: 24 }, 12).startsWith('<text xml:space="preserve"')).toBe(true);
  });
});

describe('layer.commands zod schema & planSteps normalization', () => {
  it('accepts all 7 aligns, null reset, rejects autoLeading, and normalizes agent plan steps', async () => {
    const setCmd = layerCommands.find((c) => c.id === 'designer.layer.set');
    expect(setCmd).toBeDefined();
    expect(setCmd!.args.safeParse({ layer: 't1', style: { align: 'justify-center', justification: null, paragraph: null } }).success).toBe(true);
    expect(setCmd!.args.safeParse({ layer: 't1', style: { justification: { autoLeading: 120 } } }).success).toBe(false);
    expect(setCmd!.args.safeParse({ layer: 't1', style: { align: 'justify-bogus' } }).success).toBe(false);

    const steps: Array<{ style?: TextLayer }> = [];
    const errors: string[] = [];
    await normalizeLayer(
      {
        id: 's1',
        kind: 'layer',
        layer_type: 'text',
        text: 'Hello',
        target: 'new',
        style: {
          align: 'justify-right',
          justification: { wordSpacing: [90, 100, 120] },
          paragraph: { indentLeft: 12, spaceAfter: 8 },
        },
      } as never,
      { ctx: { workspace: 'designer' }, errors, steps, expectImage: () => false } as never,
    );
    expect(errors).toEqual([]);
    expect(steps[0]?.style?.align).toBe('justify-right');
    expect(steps[0]?.style?.justification).toEqual({ wordSpacing: [90, 100, 120] });
    expect(steps[0]?.style?.paragraph).toEqual({ indentLeft: 12, spaceAfter: 8 });
  });
});

describe('PDF selectable export (single BT..ET TJ/Tc/Tz + runs[]) & editable import', () => {
  it('exports justified text with runs[] via compact TJ/Tc/Tz preserving readable text', async () => {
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
        runs: [{ id: 'r1', start: 4, end: 9, bold: true, color: '#cc0000' }],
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

  it('imports PDF text as left-aligned without broken justify heuristic', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([595, 842]);
    page.drawText('Open Gen Studio builds sharp vector and typographic layouts', { x: 60, y: 760, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText('with exact left and right margins across every full line', { x: 60, y: 744, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawText('and a short last line.', { x: 60, y: 728, size: 12, font, color: rgb(0.1, 0.1, 0.1) });

    const bytes = await pdf.save();
    const imported = await importPdfToDesignDoc(bytes, 'import.pdf', { skipRaster: true });
    const textLayers = imported.doc.layers.filter((l): l is TextLayer => l.type === 'text');
    expect(textLayers.length).toBeGreaterThanOrEqual(1);
    expect(textLayers.every((l) => l.align === 'left')).toBe(true);
  });

  it('preserves Unicode (— € •) in bold Inter runs and emits ExtGState for run.colorOpacity', async () => {
    let doc: DesignDoc = createDoc('Unicode Bold Run PDF', 595, 842, '#ffffff');
    const txt = 'Price — €10 • ok';
    const layer = newTextLayer(
      'UnicodeBody',
      txt,
      { x: 50, y: 80, width: 320 },
      {
        fontFamily: 'Inter',
        fontSize: 16,
        fontWeight: 400,
        color: '#111115',
        align: 'left',
        runs: [
          { id: 'r1', start: 6, end: 13, bold: true, colorOpacity: 0.4, color: '#0055aa' },
        ],
      },
    );
    doc = insertLayer(doc, layer, 'top');

    // Use real bundled Inter WOFF (default loader, not null).
    const res = await exportDocToSearchablePdf(doc, { allPages: true });
    expect(res.textLayersExported).toBe(1);
    const extracted = await extractPdfText(res.bytes);
    expect(extracted.fullText).toContain('—');
    expect(extracted.fullText).toContain('€');
    expect(extracted.fullText).toContain('•');

    // Verify page resources include both translucent (0.4) and opaque (1) ExtGState entries.
    const loaded = await PDFDocument.load(res.bytes);
    const resources = loaded.getPage(0).node.Resources();
    const extGState = resources?.lookup(loaded.context.obj('ExtGState') as never) as { entries?: () => Array<[unknown, unknown]> } | undefined;
    const gsEntries = extGState?.entries?.() ?? [];
    const alphas = gsEntries.map(([, ref]) => {
      const d = loaded.context.lookup(ref as never) as { lookup?: (k: unknown) => { asNumber?: () => number } };
      return d.lookup?.(loaded.context.obj('ca'))?.asNumber?.();
    }).filter((v): v is number => typeof v === 'number');
    expect(alphas.some((a) => Math.abs(a - 0.4) < 0.01)).toBe(true);
    expect(alphas.some((a) => Math.abs(a - 1) < 0.01)).toBe(true);
  });
});
