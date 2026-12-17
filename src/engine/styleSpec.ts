/* Pure visual style specification: palette percentages, exact or descriptive fonts, and prompt combination. */

export const STYLE_FONT_KINDS = ['exact', 'type'] as const;
export type StyleFontKind = (typeof STYLE_FONT_KINDS)[number];

export interface StyleColor {
  /** 6-digit hex (#rrggbb). */
  hex: string;
  /** Combination percentage (0–100). */
  pct: number;
  /** Optional role, e.g. "dominant", "secondary", "accent", "outline". */
  role?: string;
}

export interface StyleFont {
  /** Exact font family ("Outfit") or descriptive font classification ("Bold rounded geometric sans"). */
  name: string;
  kind: StyleFontKind;
  /** Optional usage role, e.g. "heading", "body", "display". */
  role?: string;
}

export interface VisualStyleSpec {
  colors?: StyleColor[];
  fonts?: StyleFont[];
}

export interface StyleSubjectLike {
  id: string;
  name: string;
  kind?: string;
  description?: string;
  frontalAssetId?: string;
  refAssetIds: string[];
  styleSpec?: VisualStyleSpec;
}

/** A Library entry saved as a visual style (Studio Style bar): kind 'style' with styleSpec, never a capture style. Older @Style references stay mentionable references. */
export const isVisualStyle = (s: { kind?: string; styleSpec?: unknown; capture?: unknown } | null | undefined): boolean =>
  Boolean(s && s.kind === 'style' && s.styleSpec && !s.capture);

const HEX6 = /^#?[0-9a-f]{6}$/i;
const PHOTO_STYLE = /\b(photo-?real\w*|photograph\w*|35 ?mm|dslr|live[- ]action|cinematic film)\b/i;

export function normalizeStyleHex(raw: string): string | null {
  const clean = raw.trim();
  if (!HEX6.test(clean)) return null;
  return (clean.startsWith('#') ? clean : `#${clean}`).toLowerCase();
}

export function normalizeStyleColors(colors: readonly StyleColor[] | undefined): StyleColor[] {
  if (!colors?.length) return [];
  const out: StyleColor[] = [];
  for (const c of colors.slice(0, 12)) {
    const hex = normalizeStyleHex(c.hex);
    if (!hex) continue;
    const pct = Math.max(0, Math.min(100, Math.round(Number.isFinite(c.pct) ? c.pct : 0)));
    const role = c.role?.trim();
    out.push({ hex, pct, ...(role ? { role: role.slice(0, 40) } : {}) });
  }
  return out;
}

/** Scales non-zero color weights so they sum to 100% (or splits evenly when all are 0). */
export function rebalanceStyleColors(colors: readonly StyleColor[]): StyleColor[] {
  const clean = normalizeStyleColors(colors);
  if (!clean.length) return [];
  const total = clean.reduce((acc, c) => acc + c.pct, 0);
  if (total <= 0) {
    const base = Math.floor(100 / clean.length);
    return clean.map((c, i) => ({ ...c, pct: i === 0 ? 100 - base * (clean.length - 1) : base }));
  }
  let used = 0;
  return clean.map((c, i) => {
    if (i === clean.length - 1) return { ...c, pct: Math.max(0, 100 - used) };
    const pct = Math.round((c.pct / total) * 100);
    used += pct;
    return { ...c, pct };
  });
}

function normalizeStyleFonts(fonts: readonly StyleFont[] | undefined): StyleFont[] {
  if (!fonts?.length) return [];
  const out: StyleFont[] = [];
  for (const f of fonts.slice(0, 8)) {
    const name = f.name?.trim();
    if (!name) continue;
    const kind: StyleFontKind = f.kind === 'type' ? 'type' : 'exact';
    const role = f.role?.trim();
    out.push({ name: name.slice(0, 100), kind, ...(role ? { role: role.slice(0, 40) } : {}) });
  }
  return out;
}

export function normalizeVisualStyleSpec(spec: VisualStyleSpec | undefined): VisualStyleSpec | undefined {
  if (!spec) return undefined;
  const colors = normalizeStyleColors(spec.colors);
  const fonts = normalizeStyleFonts(spec.fonts);
  if (!colors.length && !fonts.length) return undefined;
  return { ...(colors.length ? { colors } : {}), ...(fonts.length ? { fonts } : {}) };
}

/** Ordered hex colors (highest percentage first) of a saved style. */
export function styleColors(subject: Pick<StyleSubjectLike, 'styleSpec'> | null | undefined): string[] {
  const list = [...(subject?.styleSpec?.colors ?? [])].sort((a, b) => b.pct - a.pct);
  return [...new Set(list.map((c) => normalizeStyleHex(c.hex)).filter((c): c is string => Boolean(c)))];
}

export function formatColorsLine(colors: readonly StyleColor[] | undefined): string {
  const list = normalizeStyleColors(colors);
  if (!list.length) return '';
  return list.map((c) => `${c.pct}% ${c.hex.toUpperCase()}${c.role ? ` (${c.role})` : ''}`).join(', ');
}

export function formatFontsLine(fonts: readonly StyleFont[] | undefined): string {
  const list = normalizeStyleFonts(fonts);
  if (!list.length) return '';
  return list.map((f) => `${f.kind === 'exact' ? `"${f.name}"` : f.name}${f.role ? ` (${f.role})` : ''}`).join(', ');
}

/** Compact visual clause describing only the style's aesthetic, palette ratio and typography. */
function formatStylePromptClause(style: StyleSubjectLike | null | undefined): string {
  if (!style || style.kind !== 'style') return '';
  const parts: string[] = [];
  const desc = style.description?.trim();
  if (desc) parts.push(desc.replace(/[.]+$/, ''));
  const palette = formatColorsLine(style.styleSpec?.colors);
  if (palette) parts.push(`Color palette combination: ${palette}`);
  const fonts = formatFontsLine(style.styleSpec?.fonts);
  if (fonts) parts.push(`Typography style: ${fonts}`);
  if (!parts.length) return style.name.trim() ? `${style.name.trim()} visual style` : '';
  return `${parts.join('. ')}.`;
}

export function isPhotographicStyle(style: StyleSubjectLike | null | undefined): boolean {
  return Boolean(style?.description && PHOTO_STYLE.test(style.description));
}

const STYLE_PROMPT_MARKER = 'Visual style';

/**
 * Combines a user/step prompt with the active visual style.
 * When a character or subject is present, its identity stays first and the style explicitly governs only aesthetic rendering.
 */
export function combinePromptWithStyle(
  prompt: string,
  style: StyleSubjectLike | null | undefined,
  opts: { hasCharacterOrSubject?: boolean; allowEmptyBase?: boolean } = {},
): string {
  const base = prompt.trim();
  if ((!base && !opts.allowEmptyBase) || !style || style.kind !== 'style') return prompt;
  const clause = formatStylePromptClause(style);
  if (!clause) return prompt;
  // Idempotent across plan revisions and multi-pass normalization.
  if (base.includes(clause) || /\bVisual style(?:\s*\([^)]*\))?:/i.test(base)) return prompt;
  const lead = opts.hasCharacterOrSubject
    ? `${STYLE_PROMPT_MARKER} (apply strictly to rendering, linework, shading, color palette and medium only; prioritize and preserve the character or subject identity, features, proportions and outfit unchanged):`
    : `${STYLE_PROMPT_MARKER}:`;
  return base ? `${base}\n\n${lead} ${clause}` : `${lead} ${clause}`;
}
