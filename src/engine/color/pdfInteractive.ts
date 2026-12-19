import type { DesignDoc, TextLayer } from '../types';
import type { pagesOf } from '../design/pages';
import { layerBox } from '../design/render';
import { extractDocumentOutline, normalizeHref } from '../design/richText';
import { PdfWriter, pdfEscape, pdfNum } from './pdfx4Objects';

type PageSpec = ReturnType<typeof pagesOf>[number];

export interface PdfPageMeta {
  page: PageSpec;
  pageObjId: number;
  marginPt: number;
  scalePt: number;
}

/** Collect all interactive hyperlinks (layer.href + run.href) on a given page and emit PDF /Annot /Subtype /Link objects. */
export function buildPageLinkAnnots(
  writer: PdfWriter,
  doc: DesignDoc,
  meta: PdfPageMeta,
  pageIdBySpecId: Map<string, number>,
): number[] {
  const { page, marginPt, scalePt } = meta;
  const pageRight = page.x + page.width;
  const pageBottom = page.y + page.height;
  const annotIds: number[] = [];

  for (const layer of doc.layers) {
    if (layer.type !== 'text' || !layer.visible) continue;
    const hrefs = collectLayerHrefs(layer);
    if (hrefs.length === 0) continue;

    let measured: ReturnType<typeof layerBox> = null;
    try {
      measured = layerBox(layer);
    } catch {
      measured = null;
    }
    const box = measured ?? {
      x: layer.x,
      y: layer.y,
      w: Math.max(layer.width || layer.text.length * layer.fontSize * 0.6, layer.fontSize),
      h: Math.max(layer.fontSize * (layer.lineHeight || 1.2), layer.fontSize),
    };
    // Skip layers completely outside this page.
    if (box.x + box.w < page.x || box.x > pageRight || box.y + box.h < page.y || box.y > pageBottom) continue;

    const x1 = marginPt + (box.x - page.x) * scalePt;
    const x2 = marginPt + (box.x + box.w - page.x) * scalePt;
    const y2 = marginPt + (page.height - (box.y - page.y)) * scalePt;
    const y1 = marginPt + (page.height - (box.y + box.h - page.y)) * scalePt;
    const rect = `[${pdfNum(x1)} ${pdfNum(y1)} ${pdfNum(x2)} ${pdfNum(y2)}]`;

    for (const href of hrefs) {
      if (href.startsWith('#page:')) {
        const targetId = href.slice('#page:'.length);
        const targetObj = pageIdBySpecId.get(targetId);
        if (!targetObj) continue;
        annotIds.push(
          writer.addObj(`<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /Dest [${targetObj} 0 R /Fit] >>`),
        );
      } else {
        annotIds.push(
          writer.addObj(`<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /A << /S /URI /URI (${pdfEscape(href)}) >> >>`),
        );
      }
    }
  }
  return annotIds;
}

function collectLayerHrefs(layer: TextLayer): string[] {
  const seen = new Set<string>();
  const top = normalizeHref(layer.href);
  if (top) seen.add(top);
  if (layer.runs) {
    for (const run of layer.runs) {
      const h = normalizeHref(run.href);
      if (h) seen.add(h);
    }
  }
  return [...seen];
}

/** Encode a PDF text string: ASCII literal `(...)` or UTF-16BE hex `<FEFF...>` for full Unicode (accents, ñ, emoji). */
function pdfTextString(raw: string): string {
  const clean = raw.replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(clean)) return `(${pdfEscape(clean)})`;
  let hex = 'FEFF';
  for (let i = 0; i < clean.length; i++) {
    hex += clean.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

/** Build a PDF /Outlines bookmark dictionary from semantic document headings (H1–H6) targeting exported pages. */
export function buildPdfOutlines(
  writer: PdfWriter,
  doc: DesignDoc,
  exportedPages: PdfPageMeta[],
): number | null {
  const byPageId = new Map<string, PdfPageMeta>();
  for (const m of exportedPages) byPageId.set(m.page.id, m);

  const headings = extractDocumentOutline(doc).filter((h) => byPageId.has(h.pageId));
  if (headings.length === 0) return null;

  const rootId = writer.alloc();
  const itemIds = headings.map(() => writer.alloc());

  headings.forEach((h, i) => {
    const meta = byPageId.get(h.pageId)!;
    const xPt = meta.marginPt + (h.x - meta.page.x) * meta.scalePt;
    const yPt = meta.marginPt + (meta.page.height - (h.y - meta.page.y)) * meta.scalePt;
    const parts = [
      `/Title ${pdfTextString(h.title)}`,
      `/Parent ${rootId} 0 R`,
      `/Dest [${meta.pageObjId} 0 R /XYZ ${pdfNum(xPt)} ${pdfNum(yPt)} null]`,
    ];
    if (i > 0) parts.push(`/Prev ${itemIds[i - 1]} 0 R`);
    if (i < itemIds.length - 1) parts.push(`/Next ${itemIds[i + 1]} 0 R`);
    writer.setObj(itemIds[i], `<< ${parts.join(' ')} >>`);
  });

  writer.setObj(
    rootId,
    `<< /Type /Outlines /First ${itemIds[0]} 0 R /Last ${itemIds[itemIds.length - 1]} 0 R /Count ${itemIds.length} >>`,
  );
  return rootId;
}
