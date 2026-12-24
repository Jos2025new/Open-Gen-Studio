import type { DesignDoc, TextLayer, TextStyle } from '../types';
import type { HeadingLevel, TextListStyle } from '../shapeSpec';
import type { TextRun } from '../color/paintTypes';
import { pageAtPoint, pagesOf } from './pages';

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

  // 1. Block-level prefix on first line (heading / bullet / numbered) + per-line checklist triggers on ANY line
  const headingMatch = /^(#{1,6})\s+(.*)$/s.exec(text);
  if (headingMatch) {
    const level = headingMatch[1].length as HeadingLevel;
    const removed = text.length - headingMatch[2].length;
    text = headingMatch[2];
    existingRuns = shiftRuns(existingRuns, 0, -removed);
    Object.assign(patch, headingPatch(level));
    changed = true;
  } else {
    const bulletMatch = /^[-*]\s+(?!\[[ xX]\])(.*)$/s.exec(text);
    if (bulletMatch && (!current?.listStyle || current.listStyle === 'none')) {
      const removed = text.length - bulletMatch[1].length;
      text = bulletMatch[1];
      existingRuns = shiftRuns(existingRuns, 0, -removed);
      patch.listStyle = 'bullet';
      changed = true;
    } else {
      const numMatch = /^1\.\s+(.*)$/s.exec(text);
      if (numMatch && (!current?.listStyle || current.listStyle === 'none')) {
        const removed = text.length - numMatch[1].length;
        text = numMatch[1];
        existingRuns = shiftRuns(existingRuns, 0, -removed);
        patch.listStyle = 'number';
        changed = true;
      }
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

  // 2. Inline Markdown parsing: [label](url), **bold**, ~~strike~~, *italic*
  const tokenRe = /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*/g;
  if (tokenRe.test(text)) {
    tokenRe.lastIndex = 0;
    const newRuns: TextRun[] = [];
    const edits: Array<{ at: number; oldLen: number; newLen: number }> = [];
    let out = '';
    let last = 0;
    let runIdx = existingRuns.reduce((max, r) => {
      const m = /^run_md_(\d+)$/.exec(r.id);
      return m ? Math.max(max, Number(m[1])) : max;
    }, existingRuns.length);
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(text)) !== null) {
      if (m.index > last) out += text.slice(last, m.index);
      const start = out.length;
      if (m[1] !== undefined && m[2] !== undefined) {
        const href = normalizeHref(m[2]);
        if (href) {
          out += m[1];
          newRuns.push({ id: `run_md_${++runIdx}`, start, end: out.length, underline: true, href });
          edits.push({ at: m.index, oldLen: m[0].length, newLen: m[1].length });
        } else {
          out += m[0];
        }
      } else if (m[3] !== undefined) {
        out += m[3];
        newRuns.push({ id: `run_md_${++runIdx}`, start, end: out.length, bold: true });
        edits.push({ at: m.index, oldLen: m[0].length, newLen: m[3].length });
      } else if (m[4] !== undefined) {
        out += m[4];
        newRuns.push({ id: `run_md_${++runIdx}`, start, end: out.length, strike: true });
        edits.push({ at: m.index, oldLen: m[0].length, newLen: m[4].length });
      } else if (m[5] !== undefined) {
        out += m[5];
        newRuns.push({ id: `run_md_${++runIdx}`, start, end: out.length, italic: true });
        edits.push({ at: m.index, oldLen: m[0].length, newLen: m[5].length });
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) out += text.slice(last);
    if (out !== text || newRuns.length > 0) {
      // Remap any previously existing runs around the replaced inline tokens
      if (existingRuns.length > 0 && edits.length > 0) {
        let cumulative = 0;
        for (const ed of edits) {
          existingRuns = shiftRuns(existingRuns, ed.at + cumulative, ed.newLen - ed.oldLen);
          cumulative += ed.newLen - ed.oldLen;
        }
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
): string | null {
  const rawLines = layer.text.split('\n');
  const hasChecks = layer.listStyle === 'check' || rawLines.some((l) => /^[\t \u2003]*(?:☐|☑) /.test(l));
  if (!hasChecks) return null;

  const lineH = layer.fontSize * (layer.lineHeight || 1.2);
  if (!(lineH > 0)) return null;
  const li = Math.floor((py - layer.y) / lineH);
  if (li < 0 || li >= rawLines.length) return null;

  const line = rawLines[li];
  const leadMatch = /^([\t \u2003]*)(.*)$/.exec(line);
  const lead = leadMatch ? leadMatch[1] : '';
  const body = leadMatch ? leadMatch[2] : line;
  const isCheckLine = layer.listStyle === 'check' || body.startsWith('☐ ') || body.startsWith('☑ ');
  if (!isCheckLine) return null;

  const lineIndentPx = lead.length * layer.fontSize;
  const indentPx = indentOffsetPx(layer) + lineIndentPx;
  const totalW = boxWidth ?? (layer.width > 0 ? layer.width : Math.max(layer.fontSize * 2, body.length * layer.fontSize * 0.6 + indentPx));
  const estLineW = Math.max(layer.fontSize, (body.startsWith('☐ ') || body.startsWith('☑ ') ? body.length : body.length + 2) * layer.fontSize * 0.58);
  const startX = layer.align === 'center'
    ? layer.x + Math.max(0, (totalW - estLineW) / 2)
    : layer.align === 'right'
      ? layer.x + Math.max(0, totalW - indentPx - estLineW)
      : layer.x + indentPx;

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

/** Extract all visible heading text layers across pages, ordered by page then top-to-bottom, left-to-right. */
export function extractDocumentOutline(doc: DesignDoc): OutlineEntry[] {
  const pages = pagesOf(doc);
  const entries: OutlineEntry[] = [];
  for (const layer of doc.layers) {
    if (layer.type !== 'text' || !layer.visible || !layer.headingLevel) continue;
    const firstLine = (layer.text.split('\n')[0] ?? '').replace(/^[\t \u2003]*(?:☐|☑)\s*/, '');
    const title = firstLine.replace(/\s+/g, ' ').trim() || layer.name || `Heading ${layer.headingLevel}`;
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
