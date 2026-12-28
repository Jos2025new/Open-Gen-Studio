import type { DesignDoc, PageRole, TextLayer, TextStyle } from '../types';
import type { HeadingLevel, TextListStyle } from '../shapeSpec';
import type { TextRun } from '../color/paintTypes';
import { pageAtPoint, pageNumbersOf, pagesOf } from './pages';
import { PT_TO_PX, lastLineAlignOf, resolveParagraph, type LaidOutLine } from './textJustify';

export interface HeadingPreset {
  level: HeadingLevel | null;
  label: string;
  short: string;
  fontSize: number;
  fontWeight: number;
}

export const HEADING_PRESETS: readonly HeadingPreset[] = [
  { level: 1, label: 'Heading 1', short: 'H1', fontSize: 48, fontWeight: 700 },
  { level: 2, label: 'Heading 2', short: 'H2', fontSize: 36, fontWeight: 700 },
  { level: 3, label: 'Heading 3', short: 'H3', fontSize: 26, fontWeight: 600 },
  { level: 4, label: 'Heading 4', short: 'H4', fontSize: 20, fontWeight: 600 },
  { level: null, label: 'Body', short: 'Body', fontSize: 16, fontWeight: 400 },
];

export const MAX_TEXT_INDENT = 6;

function headingPresetFor(level: HeadingLevel | null | undefined): HeadingPreset {
  if (!level) return HEADING_PRESETS[HEADING_PRESETS.length - 1];
  return HEADING_PRESETS.find((p) => p.level === level) ?? {
    level,
    label: `Heading ${level}`,
    short: `H${level}`,
    fontSize: Math.max(14, 24 - (level - 3) * 3),
    fontWeight: 600,
  };
}

/** Patch to apply a semantic heading level (or Body when level is null). */
export function headingPatch(level: HeadingLevel | null): Partial<TextStyle> {
  const p = headingPresetFor(level);
  return {
    headingLevel: level ?? undefined,
    fontSize: p.fontSize,
    fontWeight: p.fontWeight,
  };
}

/** Reset rich text formatting back to clean body text while keeping text content & position. */
export function clearTextFormattingPatch(): Partial<TextStyle> {
  return {
    headingLevel: undefined,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    textCase: undefined,
    listStyle: undefined,
    indent: 0,
    href: undefined,
    paragraph: undefined,
    justification: undefined,
    runs: undefined,
  };
}

/** Clamp indentation level to [0, MAX_TEXT_INDENT]. */
export function clampIndent(indent: number | undefined): number {
  if (!Number.isFinite(indent)) return 0;
  return Math.max(0, Math.min(MAX_TEXT_INDENT, Math.round(indent!)));
}

/** Horizontal indent offset in page px for a text layer. */
export function indentOffsetPx(l: Pick<TextLayer, 'indent' | 'fontSize'>): number {
  const level = clampIndent(l.indent);
  return level > 0 ? level * l.fontSize * 1.25 : 0;
}

/** Prefix string for a paragraph index given a list style (keeps leading per-line indent before the marker). */
export function formatListParagraph(rawLine: string, listStyle: TextListStyle | undefined, paraIndex: number): string {
  const indentMatch = /^([\t \u2003]*)(.*)$/.exec(rawLine);
  const lead = indentMatch ? indentMatch[1] : '';
  const body = indentMatch ? indentMatch[2] : rawLine;
  const prefix = listPrefixFor(listStyle, paraIndex, body);
  return `${lead}${prefix}${body}`;
}

/** Prefix string for a paragraph index given a list style. */
export function listPrefixFor(listStyle: TextListStyle | undefined, paraIndex: number, rawLine = ''): string {
  if (!listStyle || listStyle === 'none') return '';
  if (listStyle === 'bullet') return '• ';
  if (listStyle === 'number') return `${paraIndex + 1}. `;
  if (listStyle === 'check') {
    if (rawLine.startsWith('☑ ') || rawLine.startsWith('☐ ')) return '';
    return '☐ ';
  }
  return '';
}

const INDENT_UNIT = '\u2003';

/** Indent or outdent only the line(s) covered by [selStart, selEnd], returning updated text and selection range. */
export function indentSelectedLines(
  text: string,
  selStart: number,
  selEnd: number,
  delta: 1 | -1,
): { text: string; start: number; end: number } {
  const s0 = Math.max(0, Math.min(text.length, selStart));
  const s1 = Math.max(s0, Math.min(text.length, selEnd));
  const lineStart = s0 === 0 ? 0 : text.lastIndexOf('\n', s0 - 1) + 1;
  const lineEndIdx = text.indexOf('\n', s1);
  const blockEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
  const block = text.slice(lineStart, blockEnd);
  const lines = block.split('\n');
  let firstDelta = 0;
  let totalDelta = 0;
  const updated = lines.map((line, i) => {
    if (delta > 0) {
      if (i === 0) firstDelta = INDENT_UNIT.length;
      totalDelta += INDENT_UNIT.length;
      return INDENT_UNIT + line;
    }
    let removed = 0;
    let out = line;
    if (out.startsWith(INDENT_UNIT)) { out = out.slice(INDENT_UNIT.length); removed = INDENT_UNIT.length; }
    else if (out.startsWith('\t')) { out = out.slice(1); removed = 1; }
    else if (out.startsWith('  ')) { out = out.slice(2); removed = 2; }
    else if (out.startsWith(' ')) { out = out.slice(1); removed = 1; }
    if (i === 0) firstDelta = -removed;
    totalDelta -= removed;
    return out;
  });
  const nextText = text.slice(0, lineStart) + updated.join('\n') + text.slice(blockEnd);
  return {
    text: nextText,
    start: Math.max(lineStart, s0 + firstDelta),
    end: Math.max(lineStart, s1 + totalDelta),
  };
}

/** Validate and normalize a hyperlink (allows https://, http://, mailto:, or internal #page:<id>). */
export function normalizeHref(raw: string | undefined | null): string | undefined {
  const s = (raw ?? '').trim();
  if (!s || /[\x00-\x1f\x7f\s]/.test(s)) return undefined;
  if (/^#page:[a-zA-Z0-9_-]+$/.test(s)) return s;
  const candidate = /^(https?:\/\/|mailto:)/i.test(s)
    ? s
    : /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^\x00-\x1f\x7f\s]*)?$/i.test(s)
      ? `https://${s}`
      : '';
  if (!candidate) return undefined;
  try {
    const u = new URL(candidate);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      if (!u.hostname) return undefined;
      return candidate;
    }
    if (u.protocol === 'mailto:') {
      return candidate.slice('mailto:'.length).trim().length > 0 ? candidate : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function shiftRuns(runs: TextRun[], at: number, delta: number): TextRun[] {
  if (!runs.length || delta === 0) return runs;
  const out: TextRun[] = [];
  for (const r of runs) {
    const start = r.start >= at ? Math.max(at, r.start + delta) : r.start;
    const end = r.end > at ? Math.max(at, r.end + delta) : r.end;
    if (end > start) out.push({ ...r, start, end });
  }
  return out;
}

export interface AutoMarkdownResult {
  changed: boolean;
  text: string;
  patch: Partial<TextStyle>;
}

/**
 * Convert Obsidian/Markdown shortcuts typed or pasted into a text layer into real TextStyle + runs[].
 * - Block triggers (only on first line when single-line or leading): `# `..`###### `, `- ` / `* `, `1. `, `- [ ] ` / `- [x] `
 * - Inline triggers: `**bold**`, `*italic*`, `~~strike~~`, `[label](url)`
 */
export function applyAutoMarkdown(input: string, current?: Partial<TextStyle>): AutoMarkdownResult {
  let text = input;
  const patch: Partial<TextStyle> = {};
  let changed = false;
  let existingRuns: TextRun[] = current?.runs?.length ? current.runs.map((r) => ({ ...r })) : [];

  const stripListPrefix = (src: string, lineRe: RegExp): string => {
    let off = 0;
    return src.split('\n').map((ln) => {
      const lm = lineRe.exec(ln);
      if (!lm) { off += ln.length + 1; return ln; }
      existingRuns = shiftRuns(existingRuns, off, -lm[1].length);
      off += lm[2].length + 1;
      return lm[2];
    }).join('\n');
  };

  // 1. Block-level prefix on first line (heading / bullet / numbered) + per-line checklist triggers on ANY line
  const headingMatch = /^(#{1,6})\s+(.*)$/s.exec(text);
  if (headingMatch) {
    const level = headingMatch[1].length as HeadingLevel;
    const removed = text.length - headingMatch[2].length;
    text = headingMatch[2];
    existingRuns = shiftRuns(existingRuns, 0, -removed);
    Object.assign(patch, headingPatch(level));
    changed = true;
  } else if (!current?.listStyle || current.listStyle === 'none') {
    if (/^[-*]\s+(?!\[[ xX]\])/s.test(text)) {
      text = stripListPrefix(text, /^([-*]\s+)(?!\[[ xX]\])(.*)$/);
      patch.listStyle = 'bullet';
      changed = true;
    } else if (/^1\.\s+/s.test(text)) {
      text = stripListPrefix(text, /^(\d+\.\s+)(.*)$/);
      patch.listStyle = 'number';
      changed = true;
    }
  }

  // Per-line checklist trigger: matches `- [ ] `, `- [x] `, `[ ] `, `[x] ` on ANY line (preserving leading indent).
  // Only set layer-wide listStyle='check' if every non-empty line is a checklist item so headings/body lines stay clean.
  const lines = text.split('\n');
  let checkChanged = false;
  let lineOffset = 0;
  const nextLines = lines.map((line) => {
    const cm = /^([\t \u2003]*)(?:-\s+)?\[([ xX])\]\s(.*)$/.exec(line);
    if (!cm) {
      lineOffset += line.length + 1;
      return line;
    }
    checkChanged = true;
    const checked = cm[2].toLowerCase() === 'x';
    const nextLine = `${cm[1]}${checked ? '☑ ' : '☐ '}${cm[3]}`;
    const delta = nextLine.length - line.length;
    existingRuns = shiftRuns(existingRuns, lineOffset + cm[1].length, delta);
    lineOffset += nextLine.length + 1;
    return nextLine;
  });
  if (checkChanged) {
    text = nextLines.join('\n');
    const nonEmpty = nextLines.filter((l) => l.trim().length > 0);
    const allCheck = nonEmpty.length > 0 && nonEmpty.every((l) => /^[\t \u2003]*(?:☐|☑)\s/.test(l));
    if (allCheck) patch.listStyle = 'check';
    changed = true;
  }

  // 2. Inline Markdown parsing (strict linear O(n), skips URLs, no regex backtracking): [label](url), **bold**, ~~strike~~, *italic*
  interface InlineEdit { rawStart: number; innerStart: number; innerEnd: number; rawEnd: number; outStart: number }
  const newRuns: TextRun[] = [];
  const edits: InlineEdit[] = [];
  let out = '';
  let last = 0;
  let runIdx = existingRuns.reduce((max, r) => {
    const m = /^run_md_(\d+)$/.exec(r.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, existingRuns.length);

  let eol = -1;
  let noCloseBracketAt = -1;
  let noCloseBoldAt = -1;
  let noCloseStrikeAt = -1;
  let noCloseItalicAt = -1;

  let i = 0;
  while (i < text.length) {
    if (i >= eol) {
      const nl = text.indexOf('\n', i);
      eol = nl < 0 ? text.length : nl;
    }
    const ch = text[i];
    // Skip bare URLs so `*` or `~` inside URLs (e.g. https://a.com/*x*/y) are never parsed as inline markdown.
    if (
      (ch === 'h' && (text.startsWith('https://', i) || text.startsWith('http://', i)))
      || (ch === 'm' && text.startsWith('mailto:', i))
    ) {
      const prev = i > 0 ? text[i - 1] : '';
      if (!prev || /[\s(]/.test(prev)) {
        let end = i;
        while (end < eol && !/\s/.test(text[end])) end += 1;
        i = end;
        continue;
      }
    }
    if (ch === '[' && noCloseBracketAt !== eol) {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket < 0 || closeBracket >= eol) {
        noCloseBracketAt = eol;
      } else if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2 && closeParen < eol) {
          const urlRaw = text.slice(closeBracket + 2, closeParen);
          if (!/\s/.test(urlRaw)) {
            const href = normalizeHref(urlRaw);
            if (href) {
              if (i > last) out += text.slice(last, i);
              const outStart = out.length;
              const label = text.slice(i + 1, closeBracket);
              out += label;
              newRuns.push({ id: `run_md_${++runIdx}`, start: outStart, end: out.length, underline: true, href });
              edits.push({ rawStart: i, innerStart: i + 1, innerEnd: closeBracket, rawEnd: closeParen + 1, outStart });
              last = closeParen + 1;
              i = last;
              continue;
            }
          }
        }
      }
    } else if (ch === '*' && text[i + 1] === '*' && noCloseBoldAt !== eol) {
      const close = text.indexOf('**', i + 2);
      if (close < 0 || close >= eol) {
        noCloseBoldAt = eol;
      } else if (close > i + 2) {
        const body = text.slice(i + 2, close);
        if (body.length > 0 && !/^\s|\s$/.test(body) && !body.includes('*')) {
          if (i > last) out += text.slice(last, i);
          const outStart = out.length;
          out += body;
          newRuns.push({ id: `run_md_${++runIdx}`, start: outStart, end: out.length, bold: true });
          edits.push({ rawStart: i, innerStart: i + 2, innerEnd: close, rawEnd: close + 2, outStart });
          last = close + 2;
          i = last;
          continue;
        }
      }
    } else if (ch === '~' && text[i + 1] === '~' && noCloseStrikeAt !== eol) {
      const close = text.indexOf('~~', i + 2);
      if (close < 0 || close >= eol) {
        noCloseStrikeAt = eol;
      } else if (close > i + 2) {
        const body = text.slice(i + 2, close);
        if (body.length > 0 && !/^\s|\s$/.test(body) && !body.includes('~')) {
          if (i > last) out += text.slice(last, i);
          const outStart = out.length;
          out += body;
          newRuns.push({ id: `run_md_${++runIdx}`, start: outStart, end: out.length, strike: true });
          edits.push({ rawStart: i, innerStart: i + 2, innerEnd: close, rawEnd: close + 2, outStart });
          last = close + 2;
          i = last;
          continue;
        }
      }
    } else if (ch === '*' && text[i + 1] !== '*' && text[i + 1] !== undefined && !/\s/.test(text[i + 1]) && noCloseItalicAt !== eol) {
      const close = text.indexOf('*', i + 1);
      if (close < 0 || close >= eol) {
        noCloseItalicAt = eol;
      } else if (close > i + 1 && text[close + 1] !== '*' && !/\s/.test(text[close - 1])) {
        const body = text.slice(i + 1, close);
        if (body.length > 0) {
          if (i > last) out += text.slice(last, i);
          const outStart = out.length;
          out += body;
          newRuns.push({ id: `run_md_${++runIdx}`, start: outStart, end: out.length, italic: true });
          edits.push({ rawStart: i, innerStart: i + 1, innerEnd: close, rawEnd: close + 1, outStart });
          last = close + 1;
          i = last;
          continue;
        }
      }
    }
    i += 1;
  }

  if (edits.length > 0) {
    if (last < text.length) out += text.slice(last);
    // Exact index mapping for previously existing runs across removed inline delimiters
    if (existingRuns.length > 0) {
      const mapPos = (pos: number): number => {
        let delta = 0;
        for (const ed of edits) {
          if (pos <= ed.rawStart) return pos + delta;
          if (pos < ed.innerStart) return ed.outStart;
          if (pos <= ed.innerEnd) return ed.outStart + (pos - ed.innerStart);
          if (pos <= ed.rawEnd) return ed.outStart + (ed.innerEnd - ed.innerStart);
          delta += (ed.innerEnd - ed.innerStart) - (ed.rawEnd - ed.rawStart);
        }
        return pos + delta;
      };
      existingRuns = existingRuns
        .map((r) => ({ ...r, start: mapPos(r.start), end: mapPos(r.end) }))
        .filter((r) => r.end > r.start);
    }
    const merged = [...existingRuns, ...newRuns].sort((a, b) => a.start - b.start);
    text = out;
    changed = true;
    if (merged.length === 1 && merged[0].start === 0 && merged[0].end === out.length && merged[0].href) {
      patch.href = merged[0].href;
      patch.underline = true;
    }
    if (merged.length > 0) patch.runs = merged;
  }
  if (changed && !('runs' in patch) && current?.runs?.length) {
    patch.runs = existingRuns.length > 0 ? existingRuns : undefined;
  }

  return { changed, text, patch };
}

/** Toggle a checklist item (`☐ ` ↔ `☑ `) if `(px, py)` hits its checkbox box on a TextLayer. Returns new text or null. */
export function toggleChecklistAtPoint(
  layer: TextLayer,
  px: number,
  py: number,
  boxWidth?: number,
  lineMeta?: readonly LaidOutLine[],
): string | null {
  const rawLines = layer.text.split('\n');
  const hasChecks = layer.listStyle === 'check' || rawLines.some((l) => /^[\t \u2003]*(?:☐|☑) /.test(l));
  if (!hasChecks) return null;

  const lineH = layer.fontSize * (layer.lineHeight || 1.2);
  if (!(lineH > 0)) return null;
  const relY = py - layer.y;
  const hitMeta = lineMeta?.find((m) => relY >= m.yOffset && relY < m.yOffset + lineH);
  if (hitMeta && !hitMeta.isFirstLine) return null;
  const li = hitMeta ? hitMeta.paraIndex : Math.floor(relY / lineH);
  if (li < 0 || li >= rawLines.length) return null;

  const line = rawLines[li];
  const leadMatch = /^([\t \u2003]*)(.*)$/.exec(line);
  const lead = leadMatch ? leadMatch[1] : '';
  const body = leadMatch ? leadMatch[2] : line;
  const isCheckLine = layer.listStyle === 'check' || body.startsWith('☐ ') || body.startsWith('☑ ');
  if (!isCheckLine) return null;

  const para = resolveParagraph(layer.paragraph);
  const lineIndentPx = lead.length * layer.fontSize;
  const leftInset = hitMeta
    ? hitMeta.leftInset + lineIndentPx
    : Math.max(0, indentOffsetPx(layer) + para.indentLeft * PT_TO_PX + (li === 0 ? para.firstLine * PT_TO_PX : 0)) + lineIndentPx;
  const rightInset = hitMeta ? hitMeta.rightInset : para.indentRight * PT_TO_PX;
  const totalW = boxWidth ?? (layer.width > 0 ? layer.width : Math.max(layer.fontSize * 2, body.length * layer.fontSize * 0.6 + leftInset));
  const estLineW = Math.max(layer.fontSize, (body.startsWith('☐ ') || body.startsWith('☑ ') ? body.length : body.length + 2) * layer.fontSize * 0.58);
  const effAlign = lastLineAlignOf(layer.align);
  const startX = effAlign === 'center'
    ? layer.x + Math.max(0, (totalW - estLineW - rightInset) / 2)
    : effAlign === 'right'
      ? layer.x + Math.max(0, totalW - rightInset - estLineW)
      : layer.x + leftInset;

  const hitW = Math.max(20, layer.fontSize * 1.25);
  if (px < startX - 6 || px > startX + hitW) return null;

  const next = [...rawLines];
  if (body.startsWith('☑ ')) next[li] = `${lead}☐ ${body.slice(2)}`;
  else if (body.startsWith('☐ ')) next[li] = `${lead}☑ ${body.slice(2)}`;
  else next[li] = `${lead}☑ ${body}`;
  return next.join('\n');
}

export interface OutlineEntry {
  layerId: string;
  pageId: string;
  pageName: string;
  pageIndex: number;
  level: HeadingLevel;
  title: string;
  x: number;
  y: number;
}

export interface OutlinePageGroup {
  pageId: string;
  pageName: string;
  pageIndex: number;
  pageNumber: number | null;
  role?: PageRole;
  x: number;
  y: number;
  width: number;
  height: number;
  headings: OutlineEntry[];
}

/** Extract all visible heading text layers across pages (excluding pages with `excludeFromOutline`), ordered by page then top-to-bottom, left-to-right. */
export function extractDocumentOutline(doc: DesignDoc): OutlineEntry[] {
  const pages = pagesOf(doc);
  const entries: OutlineEntry[] = [];
  for (const layer of doc.layers) {
    if (layer.type !== 'text' || !layer.visible || !layer.headingLevel) continue;
    const firstNonEmpty = layer.text
      .split('\n')
      .map((l) => l.replace(/^[\t \u2003]*(?:☐|☑)\s*/, '').replace(/\s+/g, ' ').trim())
      .find((l) => l.length > 0);
    const title = firstNonEmpty || layer.name || `Heading ${layer.headingLevel}`;
    let pageIndex = 0;
    const hit = pageAtPoint(doc, layer.x, layer.y);
    if (hit) {
      const idx = pages.findIndex((p) => p.id === hit.id);
      if (idx >= 0) pageIndex = idx;
    } else {
      let bestDist = Infinity;
      for (let i = 0; i < pages.length; i++) {
        const pg = pages[i];
        const dx = layer.x < pg.x ? pg.x - layer.x : layer.x > pg.x + pg.width ? layer.x - (pg.x + pg.width) : 0;
        const dy = layer.y < pg.y ? pg.y - layer.y : layer.y > pg.y + pg.height ? layer.y - (pg.y + pg.height) : 0;
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          pageIndex = i;
        }
      }
    }
    const pg = pages[pageIndex] ?? pages[0];
    if (pg.excludeFromOutline) continue;
    entries.push({
      layerId: layer.id,
      pageId: pg.id,
      pageName: pg.name || `Page ${pageIndex + 1}`,
      pageIndex,
      level: layer.headingLevel,
      title,
      x: layer.x,
      y: layer.y,
    });
  }
  entries.sort((a, b) => a.pageIndex - b.pageIndex || a.y - b.y || a.x - b.x);
  return entries;
}

/** Structured Outline grouped by included pages (with role & logical page number) + their H1–H6 headings. */
export function extractDocumentOutlineTree(doc: DesignDoc): OutlinePageGroup[] {
  const pages = pagesOf(doc);
  const numbers = pageNumbersOf(pages);
  const headings = extractDocumentOutline(doc);
  const byPage = new Map<string, OutlineEntry[]>();
  for (const h of headings) {
    const list = byPage.get(h.pageId);
    if (list) list.push(h);
    else byPage.set(h.pageId, [h]);
  }
  const groups: OutlinePageGroup[] = [];
  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i];
    if (pg.excludeFromOutline) continue;
    groups.push({
      pageId: pg.id,
      pageName: pg.name || `Page ${i + 1}`,
      pageIndex: i,
      pageNumber: numbers.get(pg.id) ?? null,
      ...(pg.role ? { role: pg.role } : {}),
      x: pg.x,
      y: pg.y,
      width: pg.width,
      height: pg.height,
      headings: byPage.get(pg.id) ?? [],
    });
  }
  return groups;
}

export type InlineFormatProp = 'bold' | 'italic' | 'underline' | 'strike';

interface CharFlags {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  href?: string;
}

function sameCharFlags(a: CharFlags, b: CharFlags): boolean {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.strike) === Boolean(b.strike)
    && a.color === b.color
    && a.href === b.href;
}

function hasAnyFlag(f: CharFlags): boolean {
  return Boolean(f.bold || f.italic || f.underline || f.strike || f.color || f.href);
}

/**
 * Toggle bold, italic, underline, or strike on a character range `[start, end)` of a TextLayer.
 * - Full selection (`0..text.length`) toggles the layer-level style and clears that flag from runs.
 * - Partial selection writes minimal merged `runs[]` (demoting layer-level flag into runs if needed).
 */
export function toggleTextRangeStyle(
  layer: Pick<TextLayer, 'text' | 'fontWeight' | 'italic' | 'underline' | 'strike' | 'runs'>,
  rawStart: number,
  rawEnd: number,
  prop: InlineFormatProp,
): Partial<TextLayer> {
  const len = layer.text.length;
  const start = Math.max(0, Math.min(len, Math.floor(rawStart)));
  const end = Math.max(start, Math.min(len, Math.floor(rawEnd)));
  const baseOn = prop === 'bold'
    ? (layer.fontWeight ?? 400) >= 600
    : Boolean(layer[prop]);

  if (len === 0 || start >= end || (start === 0 && end === len)) {
    const cleaned = (layer.runs ?? [])
      .map((r) => {
        const next = { ...r };
        delete next[prop];
        return next;
      })
      .filter((r) => hasAnyFlag(r));
    const basePatch: Partial<TextLayer> = prop === 'bold'
      ? { fontWeight: baseOn ? 400 : 700 }
      : { [prop]: !baseOn };
    return { ...basePatch, runs: cleaned.length ? cleaned : undefined };
  }

  // Build per-character flags combining existing runs + (if demoting) the layer base flag.
  const chars: CharFlags[] = Array.from({ length: len }, () => ({}));
  for (const r of layer.runs ?? []) {
    const rs = Math.max(0, Math.min(len, r.start));
    const re = Math.max(rs, Math.min(len, r.end));
    for (let i = rs; i < re; i++) {
      if (r.bold) chars[i].bold = true;
      if (r.italic) chars[i].italic = true;
      if (r.underline) chars[i].underline = true;
      if (r.strike) chars[i].strike = true;
      if (r.color) chars[i].color = r.color;
      if (r.href) chars[i].href = r.href;
    }
  }

  const patch: Partial<TextLayer> = {};
  if (baseOn) {
    // Demote layer-level flag to every character so we can cleanly turn it off inside [start, end).
    for (let i = 0; i < len; i++) chars[i][prop] = true;
    if (prop === 'bold') patch.fontWeight = 400;
    else patch[prop] = false;
  }

  let allOnInSelection = true;
  for (let i = start; i < end; i++) {
    if (!chars[i][prop]) { allOnInSelection = false; break; }
  }
  const nextVal = !allOnInSelection;
  for (let i = start; i < end; i++) {
    if (nextVal) chars[i][prop] = true;
    else delete chars[i][prop];
  }

  // Collapse adjacent identical styled characters back into minimal TextRun[].
  const nextRuns: TextRun[] = [];
  let idx = 0;
  let i = 0;
  while (i < len) {
    if (!hasAnyFlag(chars[i])) { i++; continue; }
    const flags = chars[i];
    let j = i + 1;
    while (j < len && sameCharFlags(chars[j], flags)) j++;
    nextRuns.push({
      id: `run_sel_${++idx}`,
      start: i,
      end: j,
      ...(flags.bold ? { bold: true } : {}),
      ...(flags.italic ? { italic: true } : {}),
      ...(flags.underline ? { underline: true } : {}),
      ...(flags.strike ? { strike: true } : {}),
      ...(flags.color ? { color: flags.color } : {}),
      ...(flags.href ? { href: flags.href } : {}),
    });
    i = j;
  }

  return { ...patch, runs: nextRuns.length ? nextRuns : undefined };
}

/** Shift & trim existing `runs[]` indices cleanly when text is edited via typing/pasting/deleting. */
export function adjustRunsForTextEdit(
  runs: readonly TextRun[] | undefined,
  prevText: string,
  nextText: string,
): TextRun[] | undefined {
  if (!runs?.length) return undefined;
  if (prevText === nextText) return [...runs];

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix
    && prevText[prevText.length - 1 - suffix] === nextText[nextText.length - 1 - suffix]
  ) suffix++;

  const oldEnd = prevText.length - suffix;
  const newEnd = nextText.length - suffix;
  const delta = newEnd - oldEnd;

  const out: TextRun[] = [];
  for (const r of runs) {
    let s = r.start;
    let e = r.end;
    if (e <= prefix) {
      // Completely before edit
    } else if (s >= oldEnd) {
      s += delta;
      e += delta;
    } else {
      if (s > prefix && s < oldEnd) s = newEnd;
      e = e >= oldEnd ? e + delta : prefix;
    }
    s = Math.max(0, Math.min(nextText.length, s));
    e = Math.max(s, Math.min(nextText.length, e));
    if (e > s) out.push({ ...r, start: s, end: e });
  }
  return out.length ? out : undefined;
}
