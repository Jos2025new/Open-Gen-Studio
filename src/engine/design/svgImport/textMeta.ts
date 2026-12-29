import type { TextRun } from '../../color/paintTypes';
import type { TextAlign, TextLayer } from '../../types';
import { uid } from '../../../lib/id';
import { apply, mapBox, multiply, type Mat } from '../matrix';
import { parsePaint } from './styles';

export type ImportedTextProps = Omit<
  TextLayer,
  'id' | 'type' | 'name' | 'visible' | 'locked' | 'opacity' | 'blend' | 'groupId'
>;

export const SAFE_HREF_RE = /^(?:https?:\/\/|mailto:|#page:)/i;

const VALID_ALIGNS = new Set<TextAlign>([
  'left', 'center', 'right',
  'justify-left', 'justify-center', 'justify-right', 'justify-all',
]);
const VALID_CASES = new Set(['upper', 'lower', 'title']);
const VALID_LISTS = new Set(['none', 'bullet', 'number']);
const FP_TEXT_ATTRS = new Set(['id', 'class', 'href', 'xlink:href', 'font-family', 'xml:space', 'data-ogs']);
const MAX_FONT_SIZE = 10_000;

export const isPlainTranslateScale = (m: Mat): boolean =>
  Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && m[0] > 0 && Math.abs(m[0] - m[3]) < 1e-5;

export const isIdentityMat = (m: Mat): boolean =>
  Math.abs(m[0] - 1) < 1e-6 && Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6
  && Math.abs(m[3] - 1) < 1e-6 && Math.abs(m[4]) < 1e-6 && Math.abs(m[5]) < 1e-6;

/** Shared XML entity unescape for attributes and text nodes. */
export function unescapeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Shared heuristic bounding box for a TextLayer (respects multiline and `transform`). */
export function estimateTextBox(
  l: Pick<TextLayer, 'text' | 'x' | 'y' | 'width' | 'fontSize' | 'lineHeight' | 'transform'>,
): { x: number; y: number; w: number; h: number } {
  const lines = l.text.split('\n');
  const maxCols = Math.max(1, ...lines.map((ln) => ln.length));
  const estW = l.width > 0 ? l.width : Math.max(l.fontSize, maxCols * l.fontSize * 0.56);
  const estH = Math.max(1, lines.length) * l.fontSize * l.lineHeight;
  const raw = { x: l.x, y: l.y, w: estW, h: estH };
  return l.transform ? mapBox(l.transform, raw) : raw;
}

function safeColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes(';') || /url\(/i.test(raw)) return undefined;
  const p = parsePaint(raw);
  return p.kind === 'color' ? p.color : undefined;
}

function sanitizeRuns(raw: unknown, textLen: number): TextRun[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: TextRun[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const start = typeof r.start === 'number' && Number.isFinite(r.start) ? Math.max(0, Math.min(textLen, Math.round(r.start))) : -1;
    const end = typeof r.end === 'number' && Number.isFinite(r.end) ? Math.max(0, Math.min(textLen, Math.round(r.end))) : -1;
    if (start < 0 || end <= start) continue;
    const col = safeColor(r.color);
    const run: TextRun = {
      id: typeof r.id === 'string' && r.id ? r.id : uid('run'),
      start,
      end,
      ...(typeof r.bold === 'boolean' ? { bold: r.bold } : {}),
      ...(typeof r.italic === 'boolean' ? { italic: r.italic } : {}),
      ...(typeof r.underline === 'boolean' ? { underline: r.underline } : {}),
      ...(typeof r.strike === 'boolean' ? { strike: r.strike } : {}),
      ...(col ? { color: col } : {}),
      ...(typeof r.colorOpacity === 'number' && Number.isFinite(r.colorOpacity) ? { colorOpacity: Math.max(0, Math.min(1, r.colorOpacity)) } : {}),
      ...(typeof r.href === 'string' && SAFE_HREF_RE.test(r.href) ? { href: r.href } : {}),
    };
    out.push(run);
  }
  return out.length ? out : undefined;
}

/**
 * Deterministic 32-bit FNV-1a fingerprint of an SVG text fragment, invariant to XML attribute order,
 * `xmlns*` added by `XMLSerializer`, whitespace between tags, and `roundSvgNumbers` rounding to 2 decimals.
 */
function hashSvgFragment(markup: string): string {
  const tokens: string[] = [];
  const tokenRe = /<(\/?)([A-Za-z_][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(markup)) !== null) {
    if (m[5] !== undefined) {
      const txt = unescapeXml(m[5]);
      if (txt.trim().length > 0 || txt === ' ') tokens.push(`T:${txt}`);
      continue;
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (isClose) {
      tokens.push(`</${tag}>`);
      continue;
    }
    const attrs: Array<[string, string]> = [];
    const attrRe = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(m[3])) !== null) {
      const name = am[1].toLowerCase();
      if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
      let val = unescapeXml(am[2] ?? am[3] ?? '').trim();
      if (!FP_TEXT_ATTRS.has(name)) {
        val = val.replace(/-?\d*\.\d+/g, (num) => String(+(+num).toFixed(2)));
      }
      attrs.push([name, val]);
    }
    attrs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    tokens.push(`<${tag}${attrs.map(([k, v]) => ` ${k}=${v}`).join('')}>`);
    if (m[4] === '/') tokens.push(`</${tag}>`);
  }
  const canonical = tokens.join('');
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Encodes a TextLayer's semantic metadata (+ canonical DOM fingerprint) into `data-ogs-text` for lossless round-trip. */
export function encodeLayerTextMeta(l: TextLayer, innerSvg?: string): string {
  const payload: Record<string, unknown> = {
    v: 1,
    ...(innerSvg !== undefined ? { fp: hashSvgFragment(innerSvg) } : {}),
    text: l.text,
    x: l.x,
    y: l.y,
    width: l.width,
    fontFamily: l.fontFamily,
    fontSize: l.fontSize,
    fontWeight: l.fontWeight,
    lineHeight: l.lineHeight,
    letterSpacing: l.letterSpacing,
    color: l.color,
    align: l.align,
  };
  if (l.italic) payload.italic = true;
  if (l.underline) payload.underline = true;
  if (l.strike) payload.strike = true;
  if (l.textCase) payload.textCase = l.textCase;
  if (l.headingLevel) payload.headingLevel = l.headingLevel;
  if (l.listStyle && l.listStyle !== 'none') payload.listStyle = l.listStyle;
  if (l.indent) payload.indent = l.indent;
  if (l.href && SAFE_HREF_RE.test(l.href)) payload.href = l.href;
  if (l.justification) payload.justification = l.justification;
  if (l.paragraph) payload.paragraph = l.paragraph;
  if (l.colorOpacity != null && l.colorOpacity < 1) payload.colorOpacity = l.colorOpacity;
  if (l.runs?.length) payload.runs = l.runs;
  if (l.transform) payload.transform = l.transform;
  return JSON.stringify(payload);
}

/** Decodes `data-ogs-text` into an editable TextLayer payload, applying `ctm` (viewBox/fit transform). */
export function decodeLayerTextMeta(raw: string, ctm: Mat): { layer: ImportedTextProps; box: { x: number; y: number; w: number; h: number }; fp?: string } | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (typeof m.text !== 'string') return null;
    const fp = typeof m.fp === 'string' && m.fp.length === 8 ? m.fp : undefined;
    const x = typeof m.x === 'number' && Number.isFinite(m.x) ? m.x : 0;
    const y = typeof m.y === 'number' && Number.isFinite(m.y) ? m.y : 0;
    const width = typeof m.width === 'number' && Number.isFinite(m.width) && m.width >= 0 ? Math.min(100_000, m.width) : 0;
    const fontSize = typeof m.fontSize === 'number' && Number.isFinite(m.fontSize) && m.fontSize > 0 ? Math.min(MAX_FONT_SIZE, m.fontSize) : 16;
    const fontWeight = typeof m.fontWeight === 'number' && Number.isFinite(m.fontWeight) ? Math.max(100, Math.min(900, m.fontWeight)) : 400;
    const lineHeight = typeof m.lineHeight === 'number' && Number.isFinite(m.lineHeight) && m.lineHeight > 0 ? Math.max(0.2, Math.min(10, m.lineHeight)) : 1.3;
    const letterSpacing = typeof m.letterSpacing === 'number' && Number.isFinite(m.letterSpacing) ? Math.max(-500, Math.min(500, m.letterSpacing)) : 0;
    const color = safeColor(m.color) ?? '#111115';
    const align: TextAlign = typeof m.align === 'string' && VALID_ALIGNS.has(m.align as TextAlign) ? (m.align as TextAlign) : 'left';
    const storedTransform = Array.isArray(m.transform) && m.transform.length === 6 && m.transform.every((v) => typeof v === 'number' && Number.isFinite(v))
      ? (m.transform as [number, number, number, number, number, number])
      : undefined;

    let finalX = x, finalY = y, finalW = width, finalSize = fontSize, finalLs = letterSpacing;
    let finalTransform: [number, number, number, number, number, number] | undefined = storedTransform;

    if (!isIdentityMat(ctm)) {
      if (!storedTransform && isPlainTranslateScale(ctm)) {
        const s = ctm[0];
        [finalX, finalY] = apply(ctm, x, y);
        finalW = width * s;
        finalSize = Math.min(MAX_FONT_SIZE, fontSize * s);
        finalLs = letterSpacing * s;
      } else {
        finalTransform = storedTransform ? multiply(ctm, storedTransform) : ([...ctm] as [number, number, number, number, number, number]);
      }
    }

    const runs = sanitizeRuns(m.runs, m.text.length);
    const layer: ImportedTextProps = {
      text: m.text,
      x: finalX,
      y: finalY,
      width: finalW,
      fontFamily: typeof m.fontFamily === 'string' && m.fontFamily ? m.fontFamily : 'Inter',
      fontSize: finalSize,
      fontWeight,
      lineHeight,
      letterSpacing: finalLs,
      color,
      align,
      ...(m.italic === true ? { italic: true } : {}),
      ...(m.underline === true ? { underline: true } : {}),
      ...(m.strike === true ? { strike: true } : {}),
      ...(typeof m.textCase === 'string' && VALID_CASES.has(m.textCase) ? { textCase: m.textCase as TextLayer['textCase'] } : {}),
      ...(typeof m.headingLevel === 'number' && m.headingLevel >= 1 && m.headingLevel <= 6 ? { headingLevel: m.headingLevel as TextLayer['headingLevel'] } : {}),
      ...(typeof m.listStyle === 'string' && VALID_LISTS.has(m.listStyle) && m.listStyle !== 'none' ? { listStyle: m.listStyle as TextLayer['listStyle'] } : {}),
      ...(typeof m.indent === 'number' && Number.isFinite(m.indent) && m.indent > 0 ? { indent: Math.min(6, Math.round(m.indent)) } : {}),
      ...(typeof m.href === 'string' && SAFE_HREF_RE.test(m.href) ? { href: m.href } : {}),
      ...(m.justification && typeof m.justification === 'object' ? { justification: m.justification as TextLayer['justification'] } : {}),
      ...(m.paragraph && typeof m.paragraph === 'object' ? { paragraph: m.paragraph as TextLayer['paragraph'] } : {}),
      ...(typeof m.colorOpacity === 'number' && Number.isFinite(m.colorOpacity) && m.colorOpacity < 1 ? { colorOpacity: Math.max(0, Math.min(1, m.colorOpacity)) } : {}),
      ...(runs ? { runs } : {}),
      ...(finalTransform ? { transform: finalTransform } : {}),
    };
    const box = estimateTextBox(layer);
    return { layer, box, ...(fp ? { fp } : {}) };
  } catch {
    return null;
  }
}

/** Verifies via canonical DOM fingerprint that the visible SVG subtree inside `<g data-ogs-text>` was not edited externally. */
export function textMetaMatchesDom(gEl: Element, expectedFp: string | undefined, serializer: XMLSerializer): boolean {
  if (!expectedFp) return false;
  const domInner = Array.from(gEl.childNodes)
    .map((n) => (n.nodeType === 3 ? (n.textContent ?? '') : n.nodeType === 1 ? serializer.serializeToString(n) : ''))
    .join('');
  return hashSvgFragment(domInner) === expectedFp;
}
