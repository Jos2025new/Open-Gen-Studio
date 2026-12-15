import type { DesignDoc, Layer, VectorShape } from '../types';
import { getDoc, mutateDoc } from './docActions';
import type { ObjectPick } from './objectSelection';
import { pagesOf, withPages } from './pages';
import { nearest } from './palettes';

export interface ParsedPalette {
  name: string;
  colors: string[];
}

export interface RecolorMapping {
  from: string;
  to: string;
  count: number;
}

const toHex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

function normalizeHex(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return null;
}

/** Parse a GIMP Palette (.gpl) file into a name + deduplicated hex color list. */
export function parseGplPalette(text: string, fallbackName = 'Imported palette'): ParsedPalette {
  let name = fallbackName;
  const colors: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line === 'GIMP Palette' || line.startsWith('Columns:')) continue;
    if (line.startsWith('Name:')) {
      const n = line.slice(5).trim();
      if (n) name = n;
      continue;
    }
    const m = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+.*)?$/);
    if (m) {
      const hex = `#${toHex2(Number(m[1]))}${toHex2(Number(m[2]))}${toHex2(Number(m[3]))}`;
      if (!seen.has(hex)) { seen.add(hex); colors.push(hex); }
    }
  }
  return { name, colors };
}

/** Parse JSON (`{ name?, colors: string[] }` or `string[]`) or plain text / CSS containing hex colors. */
export function parsePaletteText(text: string, filename = 'Imported palette'): ParsedPalette {
  const fallbackName = filename.replace(/\.[^.]+$/, '').trim() || 'Imported palette';
  if (/^\s*GIMP Palette\b/i.test(text) || filename.toLowerCase().endsWith('.gpl')) {
    return parseGplPalette(text, fallbackName);
  }
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const data = JSON.parse(trimmed) as unknown;
      const rawList = Array.isArray(data) ? data : (data as { colors?: unknown }).colors;
      const rawName = !Array.isArray(data) && typeof (data as { name?: unknown }).name === 'string'
        ? (data as { name: string }).name.trim()
        : fallbackName;
      if (Array.isArray(rawList)) {
        const seen = new Set<string>();
        const colors: string[] = [];
        for (const c of rawList) {
          if (typeof c !== 'string') continue;
          const hex = normalizeHex(c);
          if (hex && !seen.has(hex)) { seen.add(hex); colors.push(hex); }
        }
        return { name: rawName || fallbackName, colors };
      }
    } catch {
      // fall through to regex extraction
    }
  }
  const seen = new Set<string>();
  const colors: string[] = [];
  for (const m of text.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) {
    const hex = normalizeHex(m[0]);
    if (hex && !seen.has(hex)) { seen.add(hex); colors.push(hex); }
  }
  // Support bare 6-digit hex lines (e.g. Lospec .hex files without leading '#')
  if (!colors.length) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (/^[0-9a-fA-F]{6}$/.test(line)) {
        const hex = `#${line.toLowerCase()}`;
        if (!seen.has(hex)) { seen.add(hex); colors.push(hex); }
      }
    }
  }
  return { name: fallbackName, colors };
}

function collectLayerColors(layer: Layer, counts: Map<string, number>, pickedIds?: Set<string>): void {
  const add = (c: string | null | undefined) => {
    if (!c) return;
    const hex = normalizeHex(c);
    if (hex) counts.set(hex, (counts.get(hex) ?? 0) + 1);
  };
  if (layer.type === 'vector') {
    for (const s of layer.shapes) {
      if (s.locked || s.hidden) continue;
      if (pickedIds && !pickedIds.has(s.id)) continue;
      add(s.fill);
      add(s.stroke);
      for (const stop of s.fillGradient?.stops ?? []) add(stop.color);
      for (const stop of s.strokeGradient?.stops ?? []) add(stop.color);
    }
    for (const st of layer.strokes ?? []) {
      if (pickedIds && !pickedIds.has(st.id)) continue;
      add(st.color);
    }
  } else if (layer.type === 'text') {
    add(layer.color);
  }
}

/** Build a non-destructive preview table of how colors in the document/selection map to `palette`. */
export function previewRecolorMap(
  doc: DesignDoc | undefined,
  palette: readonly string[],
  layerIds?: readonly string[],
  picks?: readonly ObjectPick[],
): RecolorMapping[] {
  if (!doc || !palette.length) return [];
  const counts = new Map<string, number>();
  const pickByLayer = picks?.length ? new Map(picks.map((p) => [p.layerId, new Set(p.ids)])) : null;
  const layerSet = layerIds?.length ? new Set(layerIds) : null;
  if (!pickByLayer && !layerSet) {
    for (const pg of pagesOf(doc)) {
      if (!pg.background) continue;
      const bg = normalizeHex(pg.background);
      if (bg) counts.set(bg, (counts.get(bg) ?? 0) + 1);
    }
  }
  for (const l of doc.layers) {
    if (l.locked || !l.visible) continue;
    if (pickByLayer) {
      const ids = pickByLayer.get(l.id);
      if (ids) collectLayerColors(l, counts, ids);
    } else if (!layerSet || layerSet.has(l.id)) {
      collectLayerColors(l, counts);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([from, count]) => ({ from, to: nearest(from, palette), count }));
}

function remapColor(c: string | null | undefined, map: ReadonlyMap<string, string>): { value: string | null | undefined; changed: boolean } {
  if (!c) return { value: c, changed: false };
  const hex = normalizeHex(c);
  if (!hex) return { value: c, changed: false };
  const next = map.get(hex);
  return next && next !== hex ? { value: next, changed: true } : { value: c, changed: false };
}

function remapShape(s: VectorShape, map: ReadonlyMap<string, string>): { shape: VectorShape; count: number } {
  let count = 0;
  const fill = remapColor(s.fill, map); if (fill.changed) count++;
  const stroke = remapColor(s.stroke, map); if (stroke.changed) count++;
  const fillGradient = s.fillGradient
    ? { ...s.fillGradient, stops: s.fillGradient.stops.map((st) => { const r = remapColor(st.color, map); if (r.changed) count++; return r.changed ? { ...st, color: r.value! } : st; }) }
    : undefined;
  const strokeGradient = s.strokeGradient
    ? { ...s.strokeGradient, stops: s.strokeGradient.stops.map((st) => { const r = remapColor(st.color, map); if (r.changed) count++; return r.changed ? { ...st, color: r.value! } : st; }) }
    : undefined;
  if (!count) return { shape: s, count: 0 };
  return {
    shape: {
      ...s,
      fill: fill.value ?? null,
      ...(fill.changed ? { fillToken: undefined, fillColor: undefined } : {}),
      stroke: stroke.value ?? null,
      ...(stroke.changed ? { strokeToken: undefined, strokeColor: undefined } : {}),
      ...(fillGradient ? { fillGradient } : {}),
      ...(strokeGradient ? { strokeGradient } : {}),
    },
    count,
  };
}

/** Apply an explicit previewed color mapping to unlocked visible layers/selection in one undo step (no-op if 0 changed). */
export function applyColorMapToDocument(
  sessionId: string,
  docId: string,
  mappings: readonly Pick<RecolorMapping, 'from' | 'to'>[],
  layerIds?: readonly string[],
  picks?: readonly ObjectPick[],
): number {
  const map = new Map<string, string>();
  for (const m of mappings) {
    const f = normalizeHex(m.from), t = normalizeHex(m.to);
    if (f && t && f !== t) map.set(f, t);
  }
  if (!map.size) return 0;
  const pickByLayer = picks?.length ? new Map(picks.map((p) => [p.layerId, new Set(p.ids)])) : null;
  const layerSet = layerIds?.length ? new Set(layerIds) : null;
  const compute = (doc: DesignDoc): { doc: DesignDoc; changed: number } => {
    let count = 0;
    const pages = pagesOf(doc);
    let pageBgChanged = false;
    const nextPages = !pickByLayer && !layerSet ? pages.map((pg) => {
      const r = remapColor(pg.background, map);
      if (!r.changed) return pg;
      count++;
      pageBgChanged = true;
      return { ...pg, background: r.value ?? null };
    }) : pages;
    const p1BgChanged = pageBgChanged && nextPages[0].background !== pages[0].background;
    const layers = doc.layers.map((l) => {
      if (l.locked || !l.visible) return l;
      if (pickByLayer && !pickByLayer.has(l.id)) return l;
      if (!pickByLayer && layerSet && !layerSet.has(l.id)) return l;
      if (l.type === 'vector') {
        const ids = pickByLayer?.get(l.id);
        let layerChanged = false;
        const shapes = l.shapes.map((s) => {
          if (s.locked || s.hidden) return s;
          if (ids && !ids.has(s.id)) return s;
          const r = remapShape(s, map);
          if (r.count) { count += r.count; layerChanged = true; }
          return r.shape;
        });
        const strokes = l.strokes?.map((st) => {
          if (ids && !ids.has(st.id)) return st;
          const r = remapColor(st.color, map);
          if (!r.changed) return st;
          count++;
          layerChanged = true;
          return { ...st, color: r.value! };
        });
        return layerChanged ? { ...l, shapes, ...(strokes ? { strokes } : {}) } : l;
      }
      if (l.type === 'text') {
        const r = remapColor(l.color, map);
        if (r.changed) { count++; return { ...l, color: r.value!, colorToken: undefined, colorValue: undefined }; }
      }
      return l;
    });
    if (!count) return { doc, changed: 0 };
    const withBg = pageBgChanged ? withPages(doc, nextPages, doc.activePageId) : doc;
    return {
      doc: { ...withBg, ...(p1BgChanged ? { backgroundToken: undefined } : {}), layers, updatedAt: Date.now() },
      changed: count,
    };
  };
  const current = getDoc(sessionId, docId);
  if (!current) return 0;
  const pre = compute(current);
  if (!pre.changed) return 0;
  mutateDoc(sessionId, docId, () => pre.doc);
  return pre.changed;
}
