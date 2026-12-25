import type { DesignDoc, TextLayer } from '../types';
import type { pagesOf } from '../design/pages';
import { layerBox } from '../design/render';
import { extractDocumentOutlineTree, normalizeHref } from '../design/richText';
import { PdfWriter, pdfEscape, pdfNum, pdfTextString } from './pdfx4Objects';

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

    for (const item of hrefs) {
      const subBox = item.start !== undefined && item.end !== undefined
        ? runSubBox(layer, box, item.start, item.end)
        : box;
      const x1 = marginPt + (subBox.x - page.x) * scalePt;
      const x2 = marginPt + (subBox.x + subBox.w - page.x) * scalePt;
      const y2 = marginPt + (page.height - (subBox.y - page.y)) * scalePt;
      const y1 = marginPt + (page.height - (subBox.y + subBox.h - page.y)) * scalePt;
      const rect = `[${pdfNum(x1)} ${pdfNum(y1)} ${pdfNum(x2)} ${pdfNum(y2)}]`;

      if (item.href.startsWith('#page:')) {
        const targetId = item.href.slice('#page:'.length);
        const targetObj = pageIdBySpecId.get(targetId);
        if (!targetObj) continue;
        annotIds.push(
          writer.addObj(`<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /Dest [${targetObj} 0 R /Fit] >>`),
        );
      } else {
        annotIds.push(
          writer.addObj(`<< /Type /Annot /Subtype /Link /Rect ${rect} /Border [0 0 0] /A << /S /URI /URI (${pdfEscape(encodePdfUri(item.href))}) >> >>`),
        );
      }
    }
  }
  return annotIds;
}

interface HrefTarget {
  href: string;
  start?: number;
  end?: number;
}

function encodePdfUri(href: string): string {
  try {
    return encodeURI(decodeURI(href));
  } catch {
    return encodeURI(href);
  }
}

function runSubBox(
  layer: TextLayer,
  box: { x: number; y: number; w: number; h: number },
  start: number,
  end: number,
): { x: number; y: number; w: number; h: number } {
  const text = layer.text || '';
  if (!text.length || end <= start) return box;
  const clampedStart = Math.max(0, Math.min(text.length, start));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(text.length, end));
  const lines = text.split('\n');
  let offset = 0;
  let lineIdx = 0;
  let colStart = 0;
  let colEnd = 1;
  let lineLen = 1;
  for (let i = 0; i < lines.length; i++) {
    const len = lines[i].length;
    if (clampedStart <= offset + len) {
      lineIdx = i;
      colStart = clampedStart - offset;
      colEnd = Math.min(len, clampedEnd - offset);
      lineLen = Math.max(1, len);
      break;
    }
    offset += len + 1;
  }
  const lineH = lines.length > 0 ? box.h / lines.length : box.h;
  const fracStart = Math.max(0, Math.min(1, colStart / lineLen));
  const fracEnd = Math.max(fracStart + 0.05, Math.min(1, Math.max(colEnd, colStart + 1) / lineLen));
  return {
    x: box.x + box.w * fracStart,
    y: box.y + lineIdx * lineH,
    w: Math.max(1, box.w * (fracEnd - fracStart)),
    h: Math.max(1, lineH),
  };
}

function collectLayerHrefs(layer: TextLayer): HrefTarget[] {
  const targets: HrefTarget[] = [];
  const seen = new Set<string>();
  const top = normalizeHref(layer.href);
  if (top) {
    seen.add(`top:${top}`);
    targets.push({ href: top });
  }
  if (layer.runs) {
    for (const run of layer.runs) {
      const h = normalizeHref(run.href);
      if (!h) continue;
      if (top && h === top && run.start === 0 && run.end === layer.text.length) continue;
      const key = `${run.start}:${run.end}:${h}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ href: h, start: run.start, end: run.end });
    }
  }
  return targets;
}

/**
 * Build a PDF /Outlines bookmark dictionary from pages (with semantic role/name, respecting `excludeFromOutline`)
 * and their semantic headings (H1–H6) targeting exported pages.
 */
export function buildPdfOutlines(
  writer: PdfWriter,
  doc: DesignDoc,
  exportedPages: PdfPageMeta[],
): number | null {
  const byPageId = new Map<string, PdfPageMeta>();
  for (const m of exportedPages) byPageId.set(m.page.id, m);

  const groups = extractDocumentOutlineTree(doc).filter((g) => byPageId.has(g.pageId));
  if (groups.length === 0) return null;

  const totalHeadings = groups.reduce((acc, g) => acc + g.headings.length, 0);
  const usePageNodes = groups.length > 1 || groups.some((g) => Boolean(g.role));
  if (!usePageNodes && totalHeadings === 0) return null;

  const rootId = writer.alloc();

  if (!usePageNodes) {
    const headings = groups[0].headings;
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

  const pageItemIds = groups.map(() => writer.alloc());
  let totalCount = groups.length;

  groups.forEach((group, gi) => {
    const meta = byPageId.get(group.pageId)!;
    const pageItemId = pageItemIds[gi];
    const childIds = group.headings.map(() => writer.alloc());
    totalCount += childIds.length;

    group.headings.forEach((h, hi) => {
      const xPt = meta.marginPt + (h.x - meta.page.x) * meta.scalePt;
      const yPt = meta.marginPt + (meta.page.height - (h.y - meta.page.y)) * meta.scalePt;
      const cParts = [
        `/Title ${pdfTextString(h.title)}`,
        `/Parent ${pageItemId} 0 R`,
        `/Dest [${meta.pageObjId} 0 R /XYZ ${pdfNum(xPt)} ${pdfNum(yPt)} null]`,
      ];
      if (hi > 0) cParts.push(`/Prev ${childIds[hi - 1]} 0 R`);
      if (hi < childIds.length - 1) cParts.push(`/Next ${childIds[hi + 1]} 0 R`);
      writer.setObj(childIds[hi], `<< ${cParts.join(' ')} >>`);
    });

    const pParts = [
      `/Title ${pdfTextString(group.pageName)}`,
      `/Parent ${rootId} 0 R`,
      `/Dest [${meta.pageObjId} 0 R /Fit]`,
    ];
    if (gi > 0) pParts.push(`/Prev ${pageItemIds[gi - 1]} 0 R`);
    if (gi < pageItemIds.length - 1) pParts.push(`/Next ${pageItemIds[gi + 1]} 0 R`);
    if (childIds.length > 0) {
      pParts.push(`/First ${childIds[0]} 0 R`, `/Last ${childIds[childIds.length - 1]} 0 R`, `/Count ${childIds.length}`);
    }
    writer.setObj(pageItemId, `<< ${pParts.join(' ')} >>`);
  });

  writer.setObj(
    rootId,
    `<< /Type /Outlines /First ${pageItemIds[0]} 0 R /Last ${pageItemIds[pageItemIds.length - 1]} 0 R /Count ${totalCount} >>`,
  );
  return rootId;
}
