import { addDoc } from './docActions';
import * as D from './doc';
import { addPage } from './pageOps';
import { pagesOf } from './pages';
import { setBuffer } from './raster';
import { headingPatch } from './richText';
import { importSvg, describeReport } from './svgImport';
import { setUi, toast } from '../../store/store';
import type { ProjectDocument } from '../../store/documents';
import { getDocumentBlob, readFullDocumentText } from '../documentFiles';
import { importPdfToDesignDoc, type PdfImportOptions, type PdfImportReport } from '../pdf/pdfEditableImport';
import type { TextStyle } from '../types';

const A4_W = 794;
const A4_H = 1123;
const MARGIN_X = 72;
const MARGIN_TOP = 72;
const MARGIN_BOTTOM = 72;
const MAX_IMPORT_TEXT_PAGES = 20;
const MAX_IMPORT_TEXT_BLOCKS = 400;

interface TextBlock {
  text: string;
  style: Partial<TextStyle>;
  gapAfter: number;
}

/** Convert plain text or Markdown into Designer rich-text blocks (headings, lists, paragraphs). */
export function parseTextBlocks(raw: string): TextBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: TextBlock[] = [];
  let para: string[] = [];

  const flushPara = () => {
    if (!para.length) return;
    blocks.push({
      text: para.join('\n'),
      style: { ...headingPatch(null), color: '#1a1a1f', align: 'left', lineHeight: 1.5 },
      gapAfter: 18,
    });
    para = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushPara();
      continue;
    }
    const hMatch = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hMatch) {
      flushPara();
      const level = Math.min(4, hMatch[1].length) as 1 | 2 | 3 | 4;
      blocks.push({
        text: hMatch[2].trim(),
        style: { ...headingPatch(level), color: '#111115', align: 'left', lineHeight: 1.2 },
        gapAfter: level <= 2 ? 22 : 16,
      });
      continue;
    }
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      flushPara();
      blocks.push({
        text: bulletMatch[1].trim(),
        style: { ...headingPatch(null), color: '#1a1a1f', align: 'left', lineHeight: 1.45, listStyle: 'bullet' },
        gapAfter: 10,
      });
      continue;
    }
    const numMatch = /^\d+\.\s+(.*)$/.exec(line);
    if (numMatch) {
      flushPara();
      blocks.push({
        text: numMatch[1].trim(),
        style: { ...headingPatch(null), color: '#1a1a1f', align: 'left', lineHeight: 1.45, listStyle: 'number' },
        gapAfter: 10,
      });
      continue;
    }
    para.push(line);
  }
  flushPara();
  if (!blocks.length) {
    blocks.push({
      text: raw.trim() || 'Empty document',
      style: { ...headingPatch(null), color: '#1a1a1f', align: 'left', lineHeight: 1.5 },
      gapAfter: 16,
    });
  }
  return blocks;
}

function estimateBlockHeight(block: TextBlock, contentWidth: number): number {
  const fontSize = block.style.fontSize ?? 16;
  const lineHeight = block.style.lineHeight ?? 1.45;
  const charsPerLine = Math.max(12, Math.floor(contentWidth / (fontSize * 0.54)));
  const lines = block.text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return Math.ceil(lines * fontSize * lineHeight);
}

/** Open a .md, .txt or .docx document as paginated A4 Pages with editable Designer text layers. */
function openTextDocInDesigner(sessionId: string, name: string, rawText: string): void {
  const baseName = name.replace(/\.[^.]+$/, '') || 'Document';
  let design = D.createDoc(baseName, A4_W, A4_H, '#ffffff');
  const contentW = A4_W - MARGIN_X * 2;
  const blocks = parseTextBlocks(rawText).slice(0, MAX_IMPORT_TEXT_BLOCKS);

  let page = pagesOf(design)[0];
  let cursorY = MARGIN_TOP;
  let blockIndex = 0;

  for (const block of blocks) {
    const h = estimateBlockHeight(block, contentW);
    if (cursorY + h > A4_H - MARGIN_BOTTOM && cursorY > MARGIN_TOP) {
      if (pagesOf(design).length >= MAX_IMPORT_TEXT_PAGES) break;
      const added = addPage(design, { width: A4_W, height: A4_H, background: '#ffffff' });
      design = added.doc;
      page = added.page;
      cursorY = MARGIN_TOP;
    }
    blockIndex++;
    const layer = D.newTextLayer(
      block.text.slice(0, 28) || `Text ${blockIndex}`,
      block.text,
      { x: page.x + MARGIN_X, y: page.y + cursorY, width: contentW },
      block.style,
    );
    design = D.insertLayer(design, layer, 'top');
    cursorY += h + block.gapAfter;
  }

  addDoc(sessionId, design);
  setUi({ workspace: 'designer', home: false, space: undefined, omni: false, panel: null, lightbox: null });
  const count = pagesOf(design).length;
  if (typeof window !== 'undefined') toast(`Opened “${baseName}” in Designer (${count} ${count === 1 ? 'page' : 'pages'}).`, 'success');
}

/** Open a PDF document in Designer: each PDF page becomes its own Designer Page with editable TextLayers. */
export async function openPdfDocInDesigner(
  sessionId: string,
  doc: ProjectDocument,
  opts: PdfImportOptions & { switchWorkspace?: boolean } = {},
): Promise<{ designDocId: string; report: PdfImportReport } | null> {
  const blob = await getDocumentBlob(doc.id);
  if (!blob) {
    if (typeof window !== 'undefined') toast('PDF file bytes are not available locally.', 'error');
    return null;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const imported = await importPdfToDesignDoc(bytes, doc.name, { mode: 'editable', ...opts });
  addDoc(sessionId, imported.doc);
  for (const [layerId, canvas] of imported.buffers) setBuffer(layerId, canvas);
  if (opts.switchWorkspace !== false) {
    setUi({ workspace: 'designer', home: false, space: undefined, omni: false, panel: null, lightbox: null });
  }
  const { importedPages, totalPdfPages, textLayers } = imported.report;
  const baseName = doc.name.replace(/\.[^.]+$/, '') || 'PDF';
  if (typeof window !== 'undefined') {
    toast(
      `Opened “${baseName}” in Designer (${importedPages}${totalPdfPages > importedPages ? ` of ${totalPdfPages}` : ''} ${importedPages === 1 ? 'page' : 'pages'}, ${textLayers} text ${textLayers === 1 ? 'layer' : 'layers'}).`,
      'success',
    );
  }
  return { designDocId: imported.doc.id, report: imported.report };
}

/** Open any ProjectDocument (.md, .txt, .docx, .pdf, .svg) in Designer using its native Pages & layers engine. */
export async function openDocumentInDesigner(
  sessionId: string,
  doc: ProjectDocument,
  pdfOpts?: PdfImportOptions,
): Promise<void> {
  if (doc.format === 'svg') {
    const svgText = await readFullDocumentText(doc);
    const res = await importSvg(svgText, doc.name.replace(/\.[^.]+$/, '') || 'SVG');
    if ('error' in res) {
      toast(res.error, 'error');
      return;
    }
    addDoc(sessionId, res.doc);
    for (const [layerId, canvas] of res.buffers) setBuffer(layerId, canvas);
    setUi({ workspace: 'designer', home: false, space: undefined, omni: false, panel: null, lightbox: null });
    toast(`SVG imported: ${describeReport(res.report)}`, 'info', 7000);
    return;
  }
  if (doc.format === 'pdf') {
    await openPdfDocInDesigner(sessionId, doc, pdfOpts);
    return;
  }
  const fullText = await readFullDocumentText(doc);
  openTextDocInDesigner(sessionId, doc.name, fullText);
}
