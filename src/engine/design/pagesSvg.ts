import { uid } from '../../lib/id';
import type { DesignDoc, Page } from '../types';
import { PAGE_1_ID, pagesOf } from './pages';
import { mapBox, type Mat } from './matrix';

/** Emit `<sodipodi:namedview>` with one `<inkscape:page>` element per page (Inkscape 1.2+ multi-page SVG format). */
export function pagesNamedViewSvg(doc: Pick<DesignDoc, 'width' | 'height' | 'background' | 'page1' | 'pages'>, esc: (s: string) => string): string {
  const pages = pagesOf(doc);
  const items = pages.map((pg, idx) => {
    const id = idx === 0 ? PAGE_1_ID : pg.id;
    const bg = pg.background ? ` data-background="${esc(pg.background)}"` : '';
    return `  <inkscape:page x="${pg.x}" y="${pg.y}" width="${pg.width}" height="${pg.height}" id="${esc(id)}" inkscape:label="${esc(pg.name)}"${bg}/>`;
  });
  return `<sodipodi:namedview id="namedview1">\n${items.join('\n')}\n</sodipodi:namedview>`;
}

function xmlUnescape(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function attrVal(tag: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = tag.match(re);
  const raw = m ? (m[1] ?? m[2] ?? null) : null;
  return raw !== null ? xmlUnescape(raw) : null;
}

function numAttr(tag: string, name: string, fallback = 0): number {
  const v = attrVal(tag, name);
  const n = v !== null ? Number.parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Extract pages from raw SVG text (before sanitization strips sodipodi/inkscape metadata):
 * 1) Inkscape 1.2+ `<inkscape:page x y width height id inkscape:label/>` inside `<sodipodi:namedview>`.
 * 2) Illustrator artboard metadata/rects (`<rect ... data-artboard="true">` or `id="Artboard_..."`).
 */
export function parseSvgPages(svgText: string, toPage?: Mat): Page[] {
  const pages = readSvgPages(svgText);
  if (!toPage) return pages.map((p) => ({ ...p, width: Math.max(1, Math.round(p.width)), height: Math.max(1, Math.round(p.height)) }));
  // Page rects are in user units: the same viewBox→page matrix as the layers (mm units, viewBox origin ≠ 0).
  return pages.map((p) => {
    const b = mapBox(toPage, { x: p.x, y: p.y, w: p.width, h: p.height });
    return { ...p, x: Math.round(b.x * 1000) / 1000, y: Math.round(b.y * 1000) / 1000, width: Math.max(1, Math.round(b.w)), height: Math.max(1, Math.round(b.h)) };
  });
}

/** Candidate Illustrator artboard rects; only those `isArtboardRect` accepts in a file `fromIllustrator` are pages. */
export const ARTBOARD_SELECTOR = 'rect[id^="Artboard"], rect[data-artboard="true"], rect[data-artboard="1"]';

/** The file was written by Illustrator: its generator comment or Adobe's namespaces / XMP packet. */
export function fromIllustrator(svgText: string): boolean {
  return /Generator:\s*Adobe Illustrator/i.test(svgText) || /\bxmlns:(?:i|x)\s*=\s*["'][^"']*ns\.adobe\.com/i.test(svgText) || /<x:xmpmeta\b/i.test(svgText);
}

/**
 * An artboard rect is a plain page frame: no stroke, gradient, pattern, filter, mask, clip or transform. Anything
 * else (Figma or Sketch name frames «Artboard» too) is user art and stays an object.
 */
export function isArtboardRect(attr: (name: string) => string | null): boolean {
  const style = (attr('style') ?? '').toLowerCase();
  const stroke = attr('stroke');
  if (stroke && stroke.trim() !== 'none') return false;
  if (/(?:^|;)\s*stroke\s*:\s*(?!none\b)/.test(style)) return false;
  if (/url\(/i.test(attr('fill') ?? '') || /url\(/.test(style)) return false;
  return !['filter', 'mask', 'clip-path', 'transform'].some((a) => attr(a)) && !/(?:^|;)\s*(?:filter|mask|clip-path)\s*:/.test(style);
}

function readSvgPages(svgText: string): Page[] {
  const stripped = svgText.replace(/<!--[\s\S]*?-->/g, '');
  const pages: Page[] = [];
  // 1. Inkscape <inkscape:page .../>
  const seenIds = new Set<string>([PAGE_1_ID]);
  const inkRe = /<inkscape:page\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = inkRe.exec(stripped))) {
    const attrs = m[1];
    const w = numAttr(attrs, 'width', 0);
    const h = numAttr(attrs, 'height', 0);
    if (w <= 0 || h <= 0) continue;
    const x = numAttr(attrs, 'x', 0);
    const y = numAttr(attrs, 'y', 0);
    const rawId = attrVal(attrs, 'id');
    const label = attrVal(attrs, 'inkscape:label') || `Page ${pages.length + 1}`;
    const bg = attrVal(attrs, 'data-background');
    let id: string;
    if (pages.length === 0) {
      id = PAGE_1_ID;
    } else if (rawId && !seenIds.has(rawId)) {
      id = rawId;
      seenIds.add(id);
    } else {
      id = uid('pg');
      seenIds.add(id);
    }
    pages.push({
      id,
      name: label,
      x,
      y,
      width: w,
      height: h,
      background: bg || null,
    });
  }
  if (pages.length > 0) return pages;

  // 2. Illustrator artboards encoded as <rect id="Artboard_..." ...> or data-artboard, only in Illustrator files
  if (!fromIllustrator(svgText)) return pages;
  const aiRe = /<rect\b([^>]*(?:id\s*=\s*["']Artboard[^"']*["']|data-artboard\s*=\s*["'](?:true|1)["'])[^>]*)\/?>/gi;
  while ((m = aiRe.exec(stripped))) {
    const attrs = m[1];
    if (!isArtboardRect((a) => attrVal(attrs, a))) continue;
    const w = numAttr(attrs, 'width', 0);
    const h = numAttr(attrs, 'height', 0);
    if (w <= 0 || h <= 0) continue;
    const x = numAttr(attrs, 'x', 0);
    const y = numAttr(attrs, 'y', 0);
    const name = attrVal(attrs, 'data-name') || attrVal(attrs, 'id') || `Artboard ${pages.length + 1}`;
    const fill = attrVal(attrs, 'fill');
    pages.push({
      id: pages.length === 0 ? PAGE_1_ID : uid('pg'),
      name,
      x,
      y,
      width: w,
      height: h,
      background: fill && fill !== 'none' ? fill : null,
    });
  }
  return pages;
}
