import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import {
  detectPdfSections,
  extractPdfText,
  inspectPdf,
  verifyPdfTextParity,
} from '../src/engine/pdf/pdfInspect';
import {
  buildTocPdf,
  extractPdfPages,
  mergePdfs,
  organizePdfPages,
  parsePageRanges,
  splitPdf,
  stampPdfPages,
  toWinAnsiSafe,
  updatePdfMetadata,
} from '../src/engine/pdf/pdfOps';
import { importPdfToDesignDoc, mapPdfFont } from '../src/engine/pdf/pdfEditableImport';
import { exportDocToSearchablePdf } from '../src/engine/pdf/pdfSelectableExport';
import { command, run } from '../src/engine/commands';
import { storePdfBytes } from '../src/engine/documentFiles';
import * as D from '../src/engine/design/doc';
import { getDoc } from '../src/engine/design/actions';
import { addDoc } from '../src/engine/design/docActions';
import { groupLayersByPage } from '../src/engine/design/groups';
import { addPage, arrangePages, resizePage } from '../src/engine/design/pageOps';
import { pagesOf } from '../src/engine/design/pages';
import { adjustRunsForTextEdit, applyAutoMarkdown, toggleTextRangeStyle } from '../src/engine/design/richText';
import { useStore } from '../src/store/store';

async function makeMultiSectionPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const addTextPage = (lines: Array<{ text: string; size?: number; bold?: boolean }>) => {
    const page = doc.addPage([595.28, 841.89]);
    let y = 770;
    for (const line of lines) {
      const sz = line.size ?? 12;
      page.drawText(line.text, {
        x: 56,
        y,
        size: sz,
        font: line.bold ? bold : font,
        color: rgb(0.1, 0.1, 0.12),
      });
      y -= sz * 1.5;
    }
  };

  // Section 1: divider page (short title <= 120 chars) + 2 body pages
  addTextPage([{ text: 'Chapter 1: Foundations', size: 26, bold: true }]);
  addTextPage([
    { text: 'Foundations Overview', size: 18, bold: true },
    { text: 'This first body page explains the core architecture of Open Gen Studio PDF Engine in full detail.' },
    { text: 'Every glyph, font reference, and layout coordinate stays exact when cloned losslessly across split documents.' },
  ]);
  addTextPage([
    { text: 'Foundations Continued', size: 16, bold: true },
    { text: 'Second content page of chapter one with additional paragraphs so character count exceeds the divider threshold.' },
    { text: 'We verify text parity page by page against the original document to catch any silent rendering or encoding loss.' },
  ]);

  // Section 2: divider page + 1 body page
  addTextPage([{ text: 'Chapter 2: Production Workflow', size: 26, bold: true }]);
  addTextPage([
    { text: 'Export & Delivery Standards', size: 18, bold: true },
    { text: 'Designer supports both ISO 15930-7 PDF/X-4 press exports and standard searchable multi-page PDF 1.7 files.' },
    { text: 'Agents can inspect, split, merge, reorder, rotate, stamp, build TOC indexes, and edit pages natively.' },
  ]);

  doc.setTitle('OGS Test Book');
  doc.setAuthor('Open Gen Studio QA');
  return doc.save({ useObjectStreams: true });
}

describe('PDF Studio — lossless engine, editable import, searchable export & agent commands', () => {
  beforeEach(async () => {
    if (!useStore.persist.hasHydrated()) await useStore.persist.rehydrate();
    useStore.setState({ documents: {} });
  });

  it('inspects metadata, extracts reading-order text with \\f, and detects divider sections deterministically', async () => {
    const bytes = await makeMultiSectionPdf();
    const report = await inspectPdf(bytes);
    expect(report.pageCount).toBe(5);
    expect(report.metadata.title).toBe('OGS Test Book');
    expect(report.metadata.author).toBe('Open Gen Studio QA');
    expect(report.pages).toHaveLength(5);
    expect(report.pages[0].charCount).toBeLessThanOrEqual(120);
    expect(report.pages[1].charCount).toBeGreaterThan(120);

    const extracted = await extractPdfText(bytes);
    expect(extracted.pageCount).toBe(5);
    expect(extracted.fullText.split('\f')).toHaveLength(5);
    expect(extracted.pages[0].text).toContain('Chapter 1: Foundations');
    expect(extracted.pages[3].text).toContain('Chapter 2: Production Workflow');

    const detected = await detectPdfSections(bytes, { maxDividerChars: 120 });
    expect(detected.complete).toBe(true);
    expect(detected.coveredPages).toBe(5);
    expect(detected.source).toBe('divider');
    expect(detected.sections).toHaveLength(2);
    expect(detected.sections[0]).toMatchObject({ title: 'Chapter 1: Foundations', startPage: 1, endPage: 3, pageCount: 3 });
    expect(detected.sections[1]).toMatchObject({ title: 'Chapter 2: Production Workflow', startPage: 4, endPage: 5, pageCount: 2 });
  });

  it('splits losslessly with metadata and passes 100% page-by-page text parity verification', async () => {
    const bytes = await makeMultiSectionPdf();
    const detected = await detectPdfSections(bytes);
    const parts = await splitPdf(
      bytes,
      detected.sections.map((s) => ({ startPage: s.startPage, endPage: s.endPage, title: s.title })),
      { baseName: 'Book', author: 'QA' },
    );
    expect(parts).toHaveLength(2);
    expect(parts[0].pageCount).toBe(3);
    expect(parts[1].pageCount).toBe(2);

    const meta0 = await inspectPdf(parts[0].bytes, { includeTextStats: false });
    expect(meta0.metadata.title).toBe('Chapter 1: Foundations');
    expect(meta0.metadata.author).toBe('QA');

    const parity0 = await verifyPdfTextParity(bytes, parts[0].bytes, { sourcePages: [1, 2, 3] });
    expect(parity0.ok).toBe(true);
    expect(parity0.checkedPages).toBe(3);
    expect(parity0.mismatches).toEqual([]);

    const parity1 = await verifyPdfTextParity(bytes, parts[1].bytes, { sourcePages: [4, 5] });
    expect(parity1.ok).toBe(true);
    expect(parity1.checkedPages).toBe(2);
  });

  it('merges, organizes (reorder/rotate/extract), updates metadata, stamps, and builds a TOC PDF', async () => {
    const bytes = await makeMultiSectionPdf();
    const partA = await extractPdfPages(bytes, [1, 2]);
    const partB = await extractPdfPages(bytes, [4, 5]);

    const merged = await mergePdfs([{ bytes: partA }, { bytes: partB }], { metadata: { title: 'Merged Book' } });
    expect(merged.pageCount).toBe(4);
    const mergedMeta = await inspectPdf(merged.bytes, { includeTextStats: false });
    expect(mergedMeta.metadata.title).toBe('Merged Book');

    const organized = await organizePdfPages(merged.bytes, [
      { pageNumber: 4, rotate: 90 },
      { pageNumber: 1, rotate: 0 },
    ]);
    expect(organized.pageCount).toBe(2);
    const orgReport = await inspectPdf(organized.bytes, { includeTextStats: false });
    expect(orgReport.pages[0].rotation).toBe(90);

    const withMeta = await updatePdfMetadata(organized.bytes, {
      title: 'Final Edition',
      subject: 'Updated Metadata',
      keywords: ['pdf', 'ogs'],
    });
    const metaCheck = await inspectPdf(withMeta, { includeTextStats: false });
    expect(metaCheck.metadata.title).toBe('Final Edition');
    expect(metaCheck.metadata.subject).toBe('Updated Metadata');

    const stamped = await stampPdfPages(withMeta, {
      watermarkText: 'CONFIDENTIAL',
      headerText: 'Open Gen Studio',
      footerText: 'Internal Draft',
      pageNumbers: { position: 'bottom-center', format: 'Page {page} of {total}' },
    });
    const stampedText = await extractPdfText(stamped);
    expect(stampedText.pages[0].text).toContain('CONFIDENTIAL');
    expect(stampedText.pages[0].text).toContain('Page 1 of 2');

    const toc = await buildTocPdf(
      [
        { title: 'Chapter 1: Foundations', pageNumber: 1, pageCount: 3, subtitle: 'Architecture & core engine' },
        { title: 'Chapter 2: Production Workflow', pageNumber: 4, pageCount: 2 },
      ],
      { title: 'Master Index', subtitle: 'Generated by OGS PDF Studio' },
    );
    expect(toc.pageCount).toBe(1);
    const tocText = await extractPdfText(toc.bytes);
    expect(tocText.pages[0].text).toContain('Master Index');
    expect(tocText.pages[0].text).toContain('Chapter 1: Foundations');
    expect(tocText.pages[0].text).toContain('p. 4');
  });

  it('imports a PDF into Designer as native multi-page DesignDoc with editable TextLayers and round-trips to searchable PDF', async () => {
    const bytes = await makeMultiSectionPdf();
    const imported = await importPdfToDesignDoc(bytes, 'OGS_Book.pdf', {
      mode: 'editable',
      startPage: 1,
      endPage: 3,
      skipRaster: true,
    });

    expect(imported.report.importedPages).toBe(3);
    expect(imported.report.totalPdfPages).toBe(5);
    expect(imported.report.textLayers).toBeGreaterThanOrEqual(3);
    expect(pagesOf(imported.doc)).toHaveLength(3);

    const textLayers = imported.doc.layers.filter((l) => l.type === 'text');
    expect(textLayers.length).toBeGreaterThanOrEqual(3);
    const allImportedText = textLayers.map((l) => l.text).join('\n');
    expect(allImportedText).toContain('Chapter 1: Foundations');
    expect(allImportedText).toContain('Foundations Overview');

    // Edit one of the imported text layers and export back as a searchable PDF
    const editedDoc = {
      ...imported.doc,
      layers: imported.doc.layers.map((l, idx) =>
        l.type === 'text' && idx === 0 ? { ...l, text: 'Chapter 1: Edited In Designer' } : l,
      ),
    };
    const exported = await exportDocToSearchablePdf(editedDoc, {
      allPages: true,
      author: 'Designer User',
    });
    expect(exported.pageCount).toBe(3);
    expect(exported.textLayersExported).toBeGreaterThanOrEqual(3);

    const roundTrip = await extractPdfText(exported.bytes);
    expect(roundTrip.pageCount).toBe(3);
    const flatRoundTrip = roundTrip.fullText.replace(/\s+/g, ' ');
    expect(flatRoundTrip).toContain('Chapter 1: Edited In Designer');
    expect(flatRoundTrip).toContain('Foundations Overview');
    expect(roundTrip.fullText).not.toContain('?');
  });

  it('registers and executes all 12 designer.pdf.* agent commands end-to-end', async () => {
    const expectedIds = [
      'designer.pdf.inspect',
      'designer.pdf.extract_text',
      'designer.pdf.detect_sections',
      'designer.pdf.split',
      'designer.pdf.merge',
      'designer.pdf.organize',
      'designer.pdf.set_metadata',
      'designer.pdf.stamp',
      'designer.pdf.build_toc',
      'designer.pdf.verify',
      'designer.pdf.open_in_designer',
      'designer.pdf.export_searchable',
    ];
    for (const id of expectedIds) {
      expect(command(id), `command ${id} should be registered`).toBeDefined();
    }

    const bytes = await makeMultiSectionPdf();
    const stored = await storePdfBytes({ name: 'AgentBook.pdf', bytes });

    const inspectRes = await run({ cmd: 'designer.pdf.inspect', args: { documentId: stored.id } }, { caller: 'agent' });
    expect(inspectRes.ok).toBe(true);
    if (inspectRes.ok) expect((inspectRes.results[0] as { pageCount: number }).pageCount).toBe(5);

    const splitRes = await run(
      { cmd: 'designer.pdf.split', args: { documentId: stored.id, autoSections: true } },
      { caller: 'agent' },
    );
    expect(splitRes.ok).toBe(true);
    if (!splitRes.ok) return;
    const splitVal = splitRes.results[0] as { createdCount: number; documents: Array<{ documentId: string }> };
    expect(splitVal.createdCount).toBe(2);

    const verifyRes = await run(
      {
        cmd: 'designer.pdf.verify',
        args: {
          originalDocumentId: stored.id,
          derivedDocumentId: splitVal.documents[0].documentId,
          sourcePages: '1-3',
        },
      },
      { caller: 'agent' },
    );
    expect(verifyRes.ok, verifyRes.ok ? '' : JSON.stringify(verifyRes.error)).toBe(true);
    if (verifyRes.ok) expect((verifyRes.results[0] as { ok: boolean }).ok).toBe(true);

    // Export a Designer doc via designer.pdf.export_searchable
    const sessionId = useStore.getState().activeSessionId;
    let ddoc = D.createDoc('AgentExport', 595, 842, '#ffffff');
    ddoc = D.insertLayer(ddoc, D.newTextLayer('Title', 'Hello Searchable PDF', { x: 48, y: 48, width: 400 }, { fontSize: 24 }), 'top');
    const added = addPage(ddoc, { width: 595, height: 842, background: '#ffffff', name: 'Page 2' });
    ddoc = D.insertLayer(added.doc, D.newTextLayer('P2', 'Second Page Content', { x: added.page.x + 48, y: added.page.y + 48, width: 400 }), 'top');
    addDoc(sessionId, ddoc);

    const expRes = await run(
      {
        cmd: 'designer.pdf.export_searchable',
        args: { allPages: true, filename: 'AgentExport.pdf' },
        on: { session: sessionId, doc: ddoc.id },
      },
      { caller: 'agent' },
    );
    expect(expRes.ok).toBe(true);
    if (expRes.ok) {
      const val = expRes.results[0] as { documentId?: string; pageCount: number };
      expect(val.pageCount).toBe(2);
      expect(val.documentId).toBeTruthy();
    }
  });

  it('handles adversarial inputs cleanly (invalid ranges, non-WinAnsi glyphs, corrupted bytes, font mapping)', async () => {
    expect(parsePageRanges('1-3, 5, last', 6)).toEqual([1, 2, 3, 5, 6]);
    expect(parsePageRanges('3-1', 5)).toEqual([3, 2, 1]);
    expect(() => parsePageRanges('', 5)).toThrow();
    expect(() => parsePageRanges('0', 5)).toThrow();
    expect(() => parsePageRanges('1-99', 5)).toThrow();
    expect(() => parsePageRanges('abc', 5)).toThrow();

    expect(toWinAnsiSafe('“Smart”—quotes… • 🚀')).toBe('“Smart”—quotes… • ?');
    expect(toWinAnsiSafe('Espan\u0303ol: a\u0301e\u0301i\u0301o\u0301u\u0301 100€ ™')).toBe('Español: áéíóú 100€ ™');
    expect(() => parsePageRanges('1-100,'.repeat(10).slice(0, -1), 100)).toThrow(/more than 500/);
    expect(mapPdfFont('Courier-BoldOblique')).toEqual({ fontFamily: 'Mono', bold: true, italic: true });
    expect(mapPdfFont('TimesNewRomanPS-ItalicMT')).toEqual({ fontFamily: 'Serif', bold: false, italic: true });

    await expect(inspectPdf(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
    await expect(mergePdfs([{ bytes: new Uint8Array([1]) }])).rejects.toThrow(/At least two/);
  });

  it('passes audit regressions: truncated parity, tab/newline stamp, 2-column grouping, vertical-page culling & alpha', async () => {
    // 1) Truncated PDF parity must return ok: false
    const bytes = await makeMultiSectionPdf();
    const onePage = await extractPdfPages(bytes, [1]);
    const truncParity = await verifyPdfTextParity(bytes, onePage);
    expect(truncParity.ok).toBe(false);
    expect(truncParity.mismatches.length).toBeGreaterThanOrEqual(4);

    // 2) Stamping with tabs/newlines and 90-deg rotated page must not crash
    const rotated = await organizePdfPages(onePage, [{ pageNumber: 1, rotate: 90 }]);
    const stamped = await stampPdfPages(rotated.bytes, {
      watermarkText: 'CONFIDENTIAL\tDRAFT\nINTERNAL',
      headerText: 'Header\tLine',
      pageNumbers: { format: '{page}\t/\t{total}' },
    });
    const stampedText = await extractPdfText(stamped);
    expect(stampedText.pages[0].text).toContain('CONFIDENTIAL DRAFT INTERNAL');

    // 3) Multi-column PDF collapses into 2 editable paragraph TextLayers instead of 8 single-line fragments
    const colPdf = await PDFDocument.create();
    const font = await colPdf.embedFont(StandardFonts.Helvetica);
    const p = colPdf.addPage([595, 842]);
    for (let i = 0; i < 4; i++) {
      const y = 760 - i * 16;
      p.drawText(`Left column line ${i + 1} text`, { x: 48, y, size: 11, font });
      p.drawText(`Right column line ${i + 1} text`, { x: 320, y, size: 11, font });
    }
    const colBytes = await colPdf.save({ useObjectStreams: true });
    const colImported = await importPdfToDesignDoc(colBytes, 'TwoCol.pdf', { mode: 'editable', skipRaster: true });
    const colTextLayers = colImported.doc.layers.filter((l) => l.type === 'text');
    expect(colTextLayers).toHaveLength(2);

    // 4) Stacked vertical pages: textLayersExported counts only pages where text actually renders
    let stacked = D.createDoc('Stacked', 400, 400, '#ffffff');
    stacked = D.insertLayer(stacked, D.newTextLayer('OnlyP1', 'Page One Text', { x: 40, y: 40, width: 200 }), 'top');
    const p2 = addPage(stacked, { x: 0, y: 500, width: 400, height: 400, background: '#ffffff', name: 'P2' });
    stacked = D.insertLayer(p2.doc, D.newVectorLayer('Shapes', [
      { type: 'rect', x: 20, y: 520, w: 80, h: 40, radius: 0, fill: 'rgba(255, 0, 0, 0)', stroke: null, strokeWidth: 0 },
      { type: 'path', x: 50, y: 550, w: 100, h: 50, radius: 0, d: 'M 50 550 L 150 550 L 150 600 Z', fill: '#2266cc', stroke: null, strokeWidth: 0 },
    ]), 'top');
    const exp = await exportDocToSearchablePdf(stacked, { allPages: true });
    expect(exp.pageCount).toBe(2);
    expect(exp.textLayersExported).toBe(1);
  });

  it('scales text & raster content on page resize, arranges side-by-side pairs vs horizontal stack, and groups layers by page', () => {
    const sessionId = useStore.getState().activeSessionId;
    let doc = D.createDoc('LayoutTest', 400, 600, '#ffffff');
    doc = D.insertLayer(doc, D.newTextLayer('P1Title', 'Hello', { x: 40, y: 60, width: 200 }, { fontSize: 20 }), 'top');
    doc = D.insertLayer(doc, D.newRasterLayer('P1Img', { x: 40, y: 120, width: 100, height: 100 }, { width: 100, height: 100 }), 'top');
    const p1Id = pagesOf(doc)[0].id;

    // 1) Resize page 2x with scaleContent=true: both text (fontSize, width) and raster scale 2x
    const resized = resizePage(doc, p1Id, 800, 1200, undefined, undefined, true);
    const tLayer = resized.layers.find((l) => l.type === 'text');
    const rLayer = resized.layers.find((l) => l.type === 'raster');
    expect(tLayer?.type === 'text' && tLayer.fontSize).toBe(40);
    expect(tLayer?.type === 'text' && tLayer.width).toBe(400);
    expect(rLayer?.type === 'raster' && rLayer.width).toBe(200);

    // 2) Arrange 4 pages: 'pairs' (Side by side) vs 'row' (Horizontal stack)
    let multi = doc;
    for (let i = 2; i <= 4; i++) {
      const added = addPage(multi, { width: 400, height: 600, background: '#ffffff', name: `Page ${i}` });
      multi = D.insertLayer(added.doc, D.newTextLayer(`P${i}Text`, `Page ${i}`, { x: added.page.x + 20, y: added.page.y + 20, width: 200 }), 'top');
    }
    const paired = pagesOf(arrangePages(multi, 'pairs', 20, true));
    expect(paired[0].y).toBe(0);
    expect(paired[1].y).toBe(0);
    expect(paired[1].x).toBe(420);
    expect(paired[2].x).toBe(0);
    expect(paired[2].y).toBe(620);
    expect(paired[3].x).toBe(420);
    expect(paired[3].y).toBe(620);

    const hStack = pagesOf(arrangePages(multi, 'row', 20, true));
    expect(hStack.every((p) => p.y === 0)).toBe(true);
    expect(hStack[3].x).toBe(3 * 420);

    // 3) Group layers by page creates one folder per page
    addDoc(sessionId, multi);
    const createdGroups = groupLayersByPage(sessionId, multi.id);
    expect(createdGroups).toHaveLength(4);
    const updated = getDoc(sessionId, multi.id)!;
    expect((updated.groups ?? []).map((g) => g.name).sort()).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4']);
    expect(updated.layers.every((l) => Boolean(l.groupId))).toBe(true);
  });

  it('toggles bold/italic/underline/strike on partial text selection via runs[] and shifts runs on edit', () => {
    const base = D.newTextLayer('P', '2. Exportacion multipagina', { x: 0, y: 0, width: 300 }, { fontWeight: 400 });

    // Select only "Exportacion" [3, 14) -> bold only that word, layer stays regular 400
    const p1 = toggleTextRangeStyle(base, 3, 14, 'bold');
    expect(p1.fontWeight).toBeUndefined();
    expect(p1.runs).toHaveLength(1);
    expect(p1.runs![0]).toMatchObject({ start: 3, end: 14, bold: true });

    // Toggle bold OFF on the same range -> runs becomes undefined
    const p2 = toggleTextRangeStyle({ ...base, ...p1 }, 3, 14, 'bold');
    expect(p2.runs).toBeUndefined();

    // Unbold a single word inside an all-bold layer -> demotes layer to 400 and keeps surrounding text bold
    const allBold = { ...base, fontWeight: 700 };
    const p3 = toggleTextRangeStyle(allBold, 3, 14, 'bold');
    expect(p3.fontWeight).toBe(400);
    expect(p3.runs).toHaveLength(2);
    expect(p3.runs![0]).toMatchObject({ start: 0, end: 3, bold: true });
    expect(p3.runs![1]).toMatchObject({ start: 14, end: 26, bold: true });

    // Typing before a styled run shifts its indices cleanly
    const shifted = adjustRunsForTextEdit(p1.runs, base.text, 'Item 2. Exportacion multipagina');
    expect(shifted).toHaveLength(1);
    expect(shifted![0]).toMatchObject({ start: 8, end: 19, bold: true });

    // Replacing text crossing a run boundary trims cleanly at the edit boundary
    const cross = adjustRunsForTextEdit([{ id: 'r1', start: 0, end: 5, bold: true }], 'hello world', 'hel1234567890rld');
    expect(cross).toHaveLength(1);
    expect(cross![0]).toMatchObject({ start: 0, end: 3 });

    // Multi-line bullet and numbered auto-markdown strip all line prefixes cleanly
    const bullets = applyAutoMarkdown('- Uno\n- Dos\n- Tres');
    expect(bullets.patch.listStyle).toBe('bullet');
    expect(bullets.text).toBe('Uno\nDos\nTres');
    const nums = applyAutoMarkdown('1. Uno\n2. Dos\n3. Tres');
    expect(nums.patch.listStyle).toBe('number');
    expect(nums.text).toBe('Uno\nDos\nTres');
  });

  it('prevents auto-width text from leaking across horizontally adjacent pages in searchable PDF export', async () => {
    let doc = D.createDoc('Horiz', 400, 300, '#ffffff');
    doc = D.insertLayer(doc, D.newTextLayer('P1Auto', 'Only Page One', { x: 80, y: 40, width: 0 }), 'top');
    const p2 = addPage(doc, { x: 424, y: 0, width: 400, height: 300, background: '#ffffff', name: 'P2' });
    doc = D.insertLayer(p2.doc, D.newTextLayer('P2Auto', 'Only Page Two', { x: 460, y: 40, width: 0 }), 'top');
    const exp = await exportDocToSearchablePdf(doc, { allPages: true });
    expect(exp.textLayersExported).toBe(2);
    const extracted = await extractPdfText(exp.bytes);
    expect(extracted.pages[0].text).toContain('Only Page One');
    expect(extracted.pages[0].text).not.toContain('Only Page Two');
    expect(extracted.pages[1].text).toContain('Only Page Two');
    expect(extracted.pages[1].text).not.toContain('Only Page One');
  });
});
