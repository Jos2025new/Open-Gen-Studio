import { hslHex, rgbHex } from '../lib/color';
import { TOKEN_TYPES, type KitToken, type KitTokens } from './libraryTypes';

/* Pure flat grouped tokens: alias parsing and validation. */
const NAME_RE = /^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/u;
const ALIAS_RE = /^\{([^{}]+)\}$/;
const COLOR_RE = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([^)]+\)|[a-z]+)$/i;
const DIM_RE = /^-?\d+(\.\d+)?(px|rem|em|%|pt|vw|vh|ch)?$/;

export function parseTokenAlias(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return ALIAS_RE.exec(value.trim())?.[1] ?? null;
}

function validLiteral({ type, value: v }: KitToken): boolean {
  if (type === 'color') return typeof v === 'string' && COLOR_RE.test(v.trim());
  if (type === 'dimension') return (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && DIM_RE.test(v.trim()));
  if (type === 'fontFamily') return typeof v === 'string' && v.trim().length > 0;
  if (type === 'number') return typeof v === 'number' && Number.isFinite(v);
  return type === 'string' && typeof v === 'string';
}

/** The modes the tokens have besides their own value. */
export const tokenModes = (tokens: KitTokens = {}): string[] => [...new Set(Object.values(tokens).flatMap((t) => Object.keys(t.modes ?? {})))];
/** The tokens with the values of one mode. */
export const tokensIn = (tokens: KitTokens, mode?: string): KitTokens => Object.fromEntries(Object.entries(tokens).map(([name, { modes, ...t }]) => [name, { ...t, value: (mode !== undefined ? modes?.[mode] : undefined) ?? t.value }]));

/** The value a token ends in, following its aliases. */
/** The edits made from `base` to `mine`, over what the entry has now: what changed meanwhile and was not edited stays. */
export function mergeTokens(base: KitTokens, mine: KitTokens, live: KitTokens): KitTokens {
  const out: KitTokens = {}, text = JSON.stringify;
  for (const [name, t] of Object.entries(live)) if (!base[name] || mine[name]) out[name] = t;
  for (const [name, t] of Object.entries(mine)) if (text(base[name]) !== text(t)) out[name] = t;
  return out;
}

export function resolveToken(tokens: KitTokens, name: string, mode?: string): string | number | undefined {
  let cur: string | null = name;
  for (let i = 0; cur !== null && i < 20; i++) {
    const value: string | number | undefined = (mode !== undefined ? tokens[cur]?.modes?.[mode] : undefined) ?? tokens[cur]?.value, next = parseTokenAlias(value);
    if (next === null) return value;
    cur = next;
  }
  return undefined;
}

export function validateTokens(tokens: KitTokens): void {
  for (const mode of tokenModes(tokens)) validateTokens(tokensIn(tokens, mode));
  for (const [name, tok] of Object.entries(tokens)) {
    if (!NAME_RE.test(name)) throw new Error(`Invalid token name "${name}".`);
    if (!(TOKEN_TYPES as readonly string[]).includes(tok.type)) throw new Error(`Invalid token type "${String(tok.type)}" for "${name}".`);
    const target = parseTokenAlias(tok.value);
    if (target !== null) {
      const ref = tokens[target];
      if (!ref) throw new Error(`Token "${name}" references missing alias "{${target}}".`);
      if (ref.type !== tok.type) throw new Error(`Token "${name}" alias "{${target}}" has type "${ref.type}", expected "${tok.type}".`);
    } else if (!validLiteral(tok)) throw new Error(`Invalid value for ${tok.type} token "${name}".`);
  }
  const state = new Map<string, 1 | 2>();
  for (const name of Object.keys(tokens)) {
    let cur: string | null = name;
    const path: string[] = [];
    while (cur !== null) {
      const s = state.get(cur);
      if (s === 2) break;
      if (s === 1) throw new Error(`Cycle detected in token aliases: ${[...path.slice(path.indexOf(cur)), cur].join(' -> ')}.`);
      state.set(cur, 1); path.push(cur); cur = parseTokenAlias(tokens[cur]?.value);
    }
    for (const p of path) state.set(p, 2);
  }
}

/* Colors of token files: the W3C object ({ colorSpace, components, alpha, hex }) and the CSS text this app keeps. */
export interface TokenColor { colorSpace: string; components: number[]; alpha?: number; hex?: string; }
const FUNCTIONS = ['oklch', 'oklab', 'lab', 'lch'];
const SPACES = ['srgb-linear', 'display-p3', 'a98-rgb', 'prophoto-rgb', 'rec2020', 'xyz-d65', 'xyz-d50'];
const round = (n: number, d = 4) => Number(n.toFixed(d));
const alphaHex = (a: number) => (a >= 1 ? '' : Math.round(Math.max(0, a) * 255).toString(16).padStart(2, '0'));

/** A W3C color object as CSS text; undefined when it is not one. */
export function colorText(raw: Record<string, unknown>): string | undefined {
  const c = Array.isArray(raw.components) ? raw.components.map((v) => (v === 'none' ? 0 : v)) : [], a = raw.alpha ?? 1, space = String(raw.colorSpace);
  if (typeof a !== 'number' || !Number.isFinite(a)) return undefined;
  if (c.length === 3 && c.every((v): v is number => typeof v === 'number' && Number.isFinite(v))) {
    if (space === 'srgb') return rgbHex(c.map((v) => v * 255)) + alphaHex(a);
    if (space === 'hsl') return hslHex([((c[0] % 360) + 360) % 360, c[1], c[2]]) + alphaHex(a);
    const tail = a < 1 ? ` / ${a}` : '';
    if (FUNCTIONS.includes(space)) return `${space}(${c.join(' ')}${tail})`;
    if (SPACES.includes(space)) return `color(${space} ${c.join(' ')}${tail})`;
  }
  return typeof raw.hex === 'string' ? raw.hex + (raw.hex.length === 7 ? alphaHex(a) : '') : undefined;
}

/** CSS color text as the W3C object; undefined for what it cannot say exactly (other color names, mixed units). */
export function colorObject(text: string): TokenColor | undefined {
  let t = text.trim().toLowerCase();
  t = { transparent: '#00000000', black: '#000000', white: '#ffffff' }[t] ?? t;
  if (/^#[0-9a-f]{3,4}$/.test(t)) t = `#${[...t.slice(1)].map((x) => x + x).join('')}`;
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(t);
  if (hex) return { colorSpace: 'srgb', components: [0, 2, 4].map((i) => round(parseInt(hex[1].slice(i, i + 2), 16) / 255)), alpha: hex[2] ? round(parseInt(hex[2], 16) / 255) : 1, hex: `#${hex[1]}` };
  const fn = /^([a-z]+)\(([^()]+)\)$/.exec(t);
  if (!fn) return undefined;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean), space = fn[1] === 'color' ? parts.shift() ?? '' : { rgba: 'rgb', hsla: 'hsl' }[fn[1]] ?? fn[1];
  const full = space === 'rgb' ? [255, 255, 255] : space === 'hsl' ? [NaN, 100, 100] : space === 'lab' ? [100, 125, 125] : space === 'lch' ? [100, 150, NaN] : space === 'oklab' ? [1, 0.4, 0.4] : space === 'oklch' ? [1, 0.4, NaN] : [1, 1, 1];
  const n = parts.map((p, i) => (/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?(%|deg)?$/.test(p) ? (p.endsWith('%') ? (parseFloat(p) / 100) * (full[i] ?? 1) : parseFloat(p)) : p === 'none' ? 0 : NaN));
  if (n.length < 3 || n.length > 4 || n.some((v) => !Number.isFinite(v))) return undefined;
  const [components, alpha] = [n.slice(0, 3), Math.max(0, Math.min(1, n[3] ?? 1))];
  if (space === 'rgb') return { colorSpace: 'srgb', components: components.map((v) => round(v / 255)), alpha, hex: rgbHex(components) };
  if (space === 'hsl') return { colorSpace: 'hsl', components, alpha, hex: hslHex([((components[0] % 360) + 360) % 360, components[1], components[2]]) };
  return FUNCTIONS.includes(space) || SPACES.includes(space) || space === 'srgb' ? { colorSpace: space, components, alpha } : undefined;
}

/** CSS color text as hex, the only way Penpot writes it; undefined outside sRGB. */
export function colorHex(text: string): string | undefined {
  const c = colorObject(text);
  return c?.hex ? c.hex + alphaHex(c.alpha ?? 1) : c?.colorSpace === 'srgb' ? rgbHex(c.components.map((v) => v * 255)) + alphaHex(c.alpha ?? 1) : undefined;
}
