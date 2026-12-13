import { ctx2d } from '../../lib/media';
import { colorRgb, rgbHex } from '../../lib/color';
import { setUi, useStore } from '../../store/store';
import type { DesignDoc, Layer, RasterLayer, Subject } from '../types';
import { createItem, deleteItem } from '../libraryVersions';
import type { GradientPaint } from '../shapeSpec';
import { getDoc, mutateDoc } from './actions';
import { cloneCanvas, getBuffer, setBuffer } from './raster';

/* Palettes: built-in sets and the user's (Library entries), the active one (ui.palettes.active), a median-cut
   extractor, and "apply palette" = nearest-color remap of vectors/text/strokes and, pixel by pixel, of raster layers. */

export interface Palette { id: string; name: string; colors: string[] }
export type Rgb = [number, number, number];

export const BUILTIN_PALETTES: readonly Palette[] = [
  { id: 'builtin:basic', name: 'Basic', colors: ['#000000', '#ffffff', '#ff0000', '#00a651', '#0057ff', '#ffd400', '#ff7a00', '#8a2be2'] },
  { id: 'builtin:pastel', name: 'Pastel', colors: ['#ffd6e0', '#ffe8cc', '#fff7b8', '#d4f5d0', '#cdeffa', '#d9d4fa', '#f3d1f4', '#f2f2f2'] },
  { id: 'builtin:earth', name: 'Earth', colors: ['#3b2a20', '#6b4a2f', '#a47148', '#d2b48c', '#8a8d5a', '#566246', '#b5651d', '#efe3cf'] },
  { id: 'builtin:vivid', name: 'Vivid', colors: ['#e63946', '#f77f00', '#fcbf49', '#2a9d8f', '#1d70f5', '#6a2cf0', '#e0218a', '#14213d'] },
  { id: 'builtin:mono', name: 'Mono', colors: ['#000000', '#222222', '#444444', '#666666', '#888888', '#aaaaaa', '#cccccc', '#ffffff'] },
  { id: 'builtin:neon', name: 'Neon', colors: ['#39ff14', '#ff073a', '#00f0ff', '#ff00e5', '#fff01f', '#ff6700', '#bc13fe', '#0a0a0a'] },
];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function parseHex(c: string | null | undefined): Rgb | null {
  if (!c || !HEX.test(c.trim())) return null;
  const h = c.trim().slice(1);
  return colorRgb('#' + (h.length === 3 ? [...h].map((x) => x + x).join('') : h)) as Rgb;
}
const toHex = (rgb: Rgb): string => rgbHex(rgb);

/** Index of the palette color closest to `rgb` (redmean distance, a cheap perceptual weighting). */
function nearestIndex(rgb: Rgb, palette: readonly Rgb[]): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i], rm = (rgb[0] + p[0]) / 2, dr = rgb[0] - p[0], dg = rgb[1] - p[1], db = rgb[2] - p[2];
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
/** The palette color (hex) closest to `color`; an unreadable color or an empty palette returns it unchanged. */
export function nearest(color: string, palette: readonly string[]): string {
  const rgb = parseHex(color), list = palette.map(parseHex).filter((c): c is Rgb => c !== null);
  if (!rgb || !list.length) return color;
  return toHex(list[nearestIndex(rgb, list)]);
}

/** A weighted sample for the quantizer. */
export type Sample = [r: number, g: number, b: number, w: number];

/** Median cut: up to `count` representative colors (weighted mean of each box), most frequent first. */
export function quantize(samples: readonly Sample[], count = 8): string[] {
  if (!samples.length || count < 1) return [];
  let boxes: Sample[][] = [samples.slice()];
  const range = (b: Sample[]) => [0, 1, 2].map((ch) => { let lo = 255, hi = 0; for (const s of b) { if (s[ch] < lo) lo = s[ch]; if (s[ch] > hi) hi = s[ch]; } return hi - lo; });
  while (boxes.length < count) {
    let pick = -1, pr = 0, pch = 0;
    boxes.forEach((b, i) => { const r = range(b), m = Math.max(...r); if (m > pr) { pr = m; pick = i; pch = r.indexOf(m); } });
    if (pick < 0) break;
    const b = boxes[pick].sort((x, y) => x[pch] - y[pch]);
    const half = b.reduce((n, s) => n + s[3], 0) / 2;
    let acc = 0, cut = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += b[i][3]; cut = i + 1; if (acc >= half) break; }
    // Never split equal values of the channel: move the cut to the end of that run (or before it if it reaches the end).
    let up = cut; while (up < b.length && b[up][pch] === b[cut - 1][pch]) up++;
    if (up < b.length) cut = up; else { let dn = cut; while (dn > 0 && b[dn - 1][pch] === b[cut - 1][pch]) dn--; if (dn > 0) cut = dn; }
    boxes.splice(pick, 1, b.slice(0, cut), b.slice(cut));
  }
  return boxes.map((b) => {
    const w = b.reduce((n, s) => n + s[3], 0) || 1;
    return { w, hex: toHex([0, 1, 2].map((ch) => b.reduce((n, s) => n + s[ch] * s[3], 0) / w) as Rgb) };
  }).sort((a, b) => b.w - a.w).map((x) => x.hex).filter((h, i, a) => a.indexOf(h) === i);
}

/** Colors of RGBA pixels (transparent ones skipped), looking at about `maxSamples` of them. */
function samplesFromPixels(data: Uint8ClampedArray, maxSamples = 6000): Sample[] {
  const n = data.length / 4, step = Math.max(1, Math.floor(n / maxSamples)), out: Sample[] = [];
  for (let p = 0; p < n; p += step) if (data[p * 4 + 3] >= 128) out.push([data[p * 4], data[p * 4 + 1], data[p * 4 + 2], 1]);
  return out;
}
/** `count` colors of an image's RGBA pixels. */
export const extractPalette = (data: Uint8ClampedArray, count = 8): string[] => quantize(samplesFromPixels(data), count);

/** Replace every opaque pixel's color by the nearest palette color, in place (alpha kept). Returns the pixels changed. */
export function remapPixels(data: Uint8ClampedArray, palette: readonly string[]): number {
  const list = palette.map(parseHex).filter((c): c is Rgb => c !== null);
  if (!list.length) return 0;
  const cache = new Map<number, Rgb>();
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let to = cache.get(key);
    if (!to) { to = list[nearestIndex([data[i], data[i + 1], data[i + 2]], list)]; cache.set(key, to); }
    if (to[0] !== data[i] || to[1] !== data[i + 1] || to[2] !== data[i + 2]) { data[i] = to[0]; data[i + 1] = to[1]; data[i + 2] = to[2]; changed++; }
  }
  return changed;
}

/* ---- colors of a document ---- */

const mapGradient = (g: GradientPaint | undefined, fn: (c: string) => string): GradientPaint | undefined =>
  g ? { ...g, stops: g.stops.map((s) => { const c = fn(s.color); return c === s.color ? s : { ...s, color: c, colorToken: undefined, colorValue: undefined }; }) } : g;

/** Rewrites each hex color of a vector, text or stroke layer through `fn`; other layers come back as they are. */
function mapLayerColors(l: Layer, fn: (c: string) => string): Layer {
  if (l.type === 'text') { const c = fn(l.color); return c === l.color ? l : { ...l, color: c }; }
  if (l.type !== 'vector') return l;
  const shapes = l.shapes.map((s) => {
    const fill = s.fill ? fn(s.fill) : s.fill, stroke = s.stroke ? fn(s.stroke) : s.stroke;
    const fg = mapGradient(s.fillGradient, fn), sg = mapGradient(s.strokeGradient, fn);
    if (fill === s.fill && stroke === s.stroke && fg === s.fillGradient && sg === s.strokeGradient) return s;
    return {
      ...s, fill, stroke, ...(fg ? { fillGradient: fg } : {}), ...(sg ? { strokeGradient: sg } : {}),
      ...(fill !== s.fill ? { fillToken: undefined, fillColor: undefined } : {}), ...(stroke !== s.stroke ? { strokeToken: undefined, strokeColor: undefined } : {}),
    };
  });
  const strokes = l.strokes?.map((s) => { const c = fn(s.color); return c === s.color ? s : { ...s, color: c, colorToken: undefined }; });
  if (shapes.every((s, i) => s === l.shapes[i]) && (!strokes || strokes.every((s, i) => s === l.strokes![i]))) return l;
  return { ...l, shapes, ...(strokes ? { strokes } : {}) };
}

/** Every hex color the vectors, strokes and texts of the document use (with how many times). */
function vectorColorsOf(doc: DesignDoc): Map<string, number> {
  const seen = new Map<string, number>();
  for (const l of doc.layers) mapLayerColors(l, (c) => { const rgb = parseHex(c); if (rgb) { const h = toHex(rgb); seen.set(h, (seen.get(h) ?? 0) + 1); } return c; });
  return seen;
}

const rasterLayersOf = (doc: DesignDoc): RasterLayer[] => doc.layers.filter((l): l is RasterLayer => l.type === 'raster');
const pixelsOf = (id: string): Uint8ClampedArray | null => { const b = getBuffer(id); return b && b.width && b.height ? ctx2d(b).getImageData(0, 0, b.width, b.height).data : null; };

/** The palette of a document: vector/text/stroke colors plus the quantized raster pixels. Callable from the Document menu. */
export function extractFromDocument(sessionId: string, docId: string, count = 8): string[] {
  const doc = getDoc(sessionId, docId);
  if (!doc) return [];
  const samples: Sample[] = [];
  for (const [hex, n] of vectorColorsOf(doc)) { const c = parseHex(hex)!; samples.push([c[0], c[1], c[2], 400 * n]); }
  for (const l of rasterLayersOf(doc)) { const px = pixelsOf(l.id); if (px) samples.push(...samplesFromPixels(px, 3000)); }
  return quantize(samples, count);
}

/** The palette of one raster layer. */
export function extractFromLayer(sessionId: string, docId: string, layerId: string, count = 8): string[] {
  const l = getDoc(sessionId, docId)?.layers.find((x) => x.id === layerId);
  const px = l?.type === 'raster' ? pixelsOf(l.id) : null;
  return px ? extractPalette(px, count) : [];
}

/** Apply the palette to the whole document: every vector/text/stroke color and every raster layer. One undo step. */
export function applyPaletteToDocument(sessionId: string, docId: string, palette: readonly string[], layerIds?: readonly string[]): number {
  const doc = getDoc(sessionId, docId);
  if (!doc || !palette.length) return 0;
  const only = layerIds ? new Set(layerIds) : null, remapped: Array<[string, HTMLCanvasElement]> = [];
  let changed = 0;
  for (const l of rasterLayersOf(doc)) {
    if ((only && !only.has(l.id)) || l.locked || !l.visible) continue;
    const b = getBuffer(l.id);
    if (!b || !b.width || !b.height) continue;
    const img = ctx2d(b).getImageData(0, 0, b.width, b.height), n = remapPixels(img.data, palette);
    if (!n) continue;
    const out = cloneCanvas(b);   // keeps the placement of a cropped buffer
    ctx2d(out).putImageData(img, 0, 0);
    remapped.push([l.id, out]);
    changed += n;
  }
  const mapColor = (c: string) => (parseHex(c) ? nearest(c, palette) : c);
  const rasterIds = new Set(remapped.map(([id]) => id));
  const layers = doc.layers.map((l) => {
    if ((only && !only.has(l.id)) || l.locked || !l.visible) return l;
    const next = mapLayerColors(l, mapColor);
    if (next !== l) changed++;
    return rasterIds.has(l.id) && next.type === 'raster' ? { ...next, rev: next.rev + 1, paintBaseId: undefined, paintStrokes: undefined, pageFill: undefined } : next;
  });
  if (!changed) return 0;
  mutateDoc(sessionId, docId, (d) => ({ ...d, layers: d.layers.map((l) => layers.find((x) => x.id === l.id) ?? l), updatedAt: Date.now() }));
  for (const [id, canvas] of remapped) setBuffer(id, canvas);
  return changed;
}

/* ---- the user's palettes (Library entries) and the active one ---- */

/** A saved palette is a Library design-system entry flagged `palette` whose tokens are only colors (c1, c2, …): the Library
    and Kit pages show its swatches already, and the delete/save path is the Library's. Only the active id lives in the UI settings. */
export const userPalettes = (library: readonly Subject[] = useStore.getState().library): Palette[] =>
  library.filter((s) => s.palette && s.versionId).map((s) => ({
    id: s.id, name: s.name,
    colors: Object.values(s.tokens ?? {}).flatMap((t) => (t.type === 'color' && typeof t.value === 'string' && parseHex(t.value) ? [toHex(parseHex(t.value)!)] : [])),
  }));
export const allPalettes = (library?: readonly Subject[]): Palette[] => [...BUILTIN_PALETTES, ...userPalettes(library)];
/** The active palette id: Basic until the user picks another one or «None» ('none'), so swatches show from the start. */
export const activeId = (active?: string): string => active ?? BUILTIN_PALETTES[0].id;
export const activePalette = (): Palette | undefined => allPalettes().find((p) => p.id === activeId(useStore.getState().ui.palettes?.active));

/** Save a palette to the Library (design-system entry, colors as tokens) and make it the active one. */
export async function savePalette(name: string, colors: readonly string[]): Promise<Palette | null> {
  const n = name.trim(), list = colors.map(parseHex).filter((c): c is Rgb => c !== null).map(toHex);
  if (!n || !list.length) return null;
  const tokens = Object.fromEntries(list.map((c, i) => [`c${i + 1}`, { type: 'color' as const, value: c }]));
  const { subject } = await createItem({ name: n, kind: 'design-system', space: 'designer', by: 'user', tokens, draft: false, open: false });
  useStore.setState((st) => ({ library: st.library.map((x) => (x.id === subject.id ? { ...x, palette: true } : x)) }));
  setActivePalette(subject.id);
  return { id: subject.id, name: n, colors: list };
}
/** Remove a saved palette from the Library (callers confirm first). */
export async function removePalette(id: string): Promise<void> {
  if (!userPalettes().some((p) => p.id === id)) return;
  await deleteItem(id);
  if (useStore.getState().ui.palettes?.active === id) setActivePalette(undefined);
}
export function setActivePalette(id: string | undefined): void { setUi({ palettes: { active: id } }); }
