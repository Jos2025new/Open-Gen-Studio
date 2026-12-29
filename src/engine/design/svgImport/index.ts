import type { DesignDoc, Layer, LayerGroup, ObjectGroup, ShapeSpec, TextLayer, VectorLayer } from '../../types';
import { uid } from '../../../lib/id';
import { pinPaintMode } from '../paintMode';
import { normalizeObjectTree } from '../objectTreeNormalize';
import { createDoc, newRasterLayer, newTextLayer, newVectorLayer } from '../doc';
import { withPages } from '../pages';
import { ARTBOARD_SELECTOR, fromIllustrator, isArtboardRect, parseSvgPages } from '../pagesSvg';
import { sanitizeSvg } from './sanitize';
import { walkSvg, type Item, type Own, type Place, type RasterItem } from './structure';
import { defaultRasterizer, type Rasterizer } from './rasterize';
import { unsafeUseExpansion } from './useBudget';

/** Elements that <use> may produce in one import (a legit icon sheet stays far below). */
export const MAX_USE_ELEMENTS = 100_000;

/*
 * Import an SVG as a document, in the model the export writes: its layers are layers, its groups are object groups
 * inside them, editable shapes where the model can hold them, raster layers for the rest. See docs/inkscape-importacion.md.
 */

export interface ImportReport {
  editable: number;
  rasterized: number;
  /** Why elements were rasterized: gradient, text, clip-path… → count. */
  reasons: Record<string, number>;
  /** What the sanitizer removed (script, external href…) → count. */
  removed: Record<string, number>;
  warnings: string[];
}
export interface SvgImport { doc: DesignDoc; buffers: Map<string, HTMLCanvasElement>; report: ImportReport }

/** «12 editable, 5 rasterized (gradient ×2, text ×3)», plus what was removed or skipped. */
export function describeReport(r: ImportReport): string {
  const why = Object.entries(r.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(', ');
  const removed = Object.entries(r.removed).map(([k, v]) => `${k} ×${v}`).join(', ');
  return `${r.editable} editable, ${r.rasterized} rasterized${why ? ` (${why})` : ''}.${removed ? ` Removed for safety: ${removed}.` : ''}${r.warnings.length ? ` ${r.warnings.join('. ')}.` : ''}`;
}

type ShapeItem = Extract<Item, { kind: 'shape' }>;
const top = (p: Place): Place => (p.parent?.name != null ? top(p.parent) : p);
const whole = (i: Exclude<Item, { kind: 'empty-layer' }>, k: 'hidden' | 'locked') => i.place[k] || i[k] || i.groups.some((g) => g[k]);

/**
 * One vector layer from consecutive shapes of one SVG layer: its groups become object groups with their name, state,
 * opacity and blend; each shape keeps its name and its own hidden and lock. A shape's own opacity goes to its fill or
 * stroke when it has only one of them (the same picture); otherwise, and for a blend of its own, it gets a group of one.
 */
function vectorLayer(name: string, items: ShapeItem[]): VectorLayer {
  const ids = new Map<number, string>(), groups: ObjectGroup[] = [];
  const look = (o: Own): Partial<ObjectGroup> => ({ ...(o.hidden ? { hidden: true } : {}), ...(o.locked ? { locked: true } : {}), ...(o.opacity < 1 ? { opacity: o.opacity } : {}), ...(o.blend !== 'normal' ? { blend: o.blend } : {}) });
  const layer = newVectorLayer(name, items.map((i) => {
    let parentId: string | undefined;
    for (const g of i.groups) {
      if (!ids.has(g.id)) { ids.set(g.id, uid('og')); groups.push({ id: ids.get(g.id)!, name: g.name, parentId, ...look(g) }); }
      parentId = ids.get(g.id);
    }
    const s = i.shape, paints = +(!!s.fill || !!s.fillGradient) + +((!!s.stroke || !!s.strokeGradient) && s.strokeWidth > 0);
    const fold = i.blend === 'normal' && i.opacity < 1 && paints <= 1;
    if (!fold && (i.opacity < 1 || i.blend !== 'normal')) { const id = uid('og'); groups.push({ id, name: i.label ?? 'Group', parentId, ...look({ ...i, hidden: false, locked: false }) }); parentId = id; }
    return {
      ...s, ...(fold ? { fillOpacity: (s.fillOpacity ?? 1) * i.opacity, strokeOpacity: (s.strokeOpacity ?? 1) * i.opacity } : {}),
      ...(parentId ? { groupId: parentId } : {}), ...(i.label ? { name: i.label } : {}), ...(i.hidden ? { hidden: true } : {}), ...(i.locked ? { locked: true } : {}),
    } as ShapeSpec;
  }));
  const p = items[0].place;
  const codeSpec = p.codeSpec
    ? { kind: p.codeSpec.kind, params: { ...(p.codeSpec.params ?? {}) }, ...(p.codeSpec.textLayerId ? { textLayerId: p.codeSpec.textLayerId } : {}) }
    : undefined;
  return normalizeObjectTree({
    ...layer,
    visible: !p.hidden,
    locked: p.locked,
    opacity: p.opacity,
    blend: p.blend,
    ...(groups.length ? { objectGroups: groups } : {}),
    ...(codeSpec ? { codeSpec } : {}),
  });
}

/** Parse, sanitize, walk and rasterize; the document is built here but not stored. */
export async function importSvg(text: string, name: string, rasterizer: Rasterizer = defaultRasterizer): Promise<SvgImport | { error: string }> {
  const clean = sanitizeSvg(text);
  if ('error' in clean) return clean;
  // Bound what <use> can produce before walking: counted in produced elements (memoized per referenced element), so
  // a big group referenced many times cannot blow up even when nothing is rasterized (D69).
  if (unsafeUseExpansion(clean.root, MAX_USE_ELEMENTS, 0)) return { error: 'SVG use expansion limit reached; import stopped.' };
  // Illustrator's artboard rects are pages, not objects as well (pagesSvg.ts).
  const svgPagesRaw = parseSvgPages(text);
  // Only the rects that became pages go (an Illustrator file, a plain frame); any other «Artboard» rect is user art.
  if (svgPagesRaw.length && !/<inkscape:page\b/i.test(text) && fromIllustrator(text)) {
    clean.root.querySelectorAll(ARTBOARD_SELECTOR).forEach((el) => { if (isArtboardRect((a) => el.getAttribute(a))) el.remove(); });
  }
  const walked = walkSvg(clean.root);
  if (walked.items.some((item) => item.kind === 'raster') && (walked.warnings.includes('use expansion limit reached; content skipped') || unsafeUseExpansion(clean.root))) {
    return { error: 'SVG use expansion limit reached; import stopped before rasterizing.' };
  }
  const report: ImportReport = { editable: 0, rasterized: 0, reasons: {}, removed: clean.stats, warnings: [...walked.warnings] };
  const doc = createDoc(name, walked.width, walked.height, null);
  const layers: Layer[] = [], places: Place[] = [], rawPlaces: Place[] = [], buffers = new Map<string, HTMLCanvasElement>(), used = new Map<string, number>();
  const sourceIdToLayerId = new Map<string, string>();
  const placeTextLayerId = new Map<Place, string>();
  let pending: ShapeItem[] = [];

  const unique = (base: string) => { const n = (used.get(base) ?? 0) + 1; used.set(base, n); return n === 1 ? base : `${base} ${n}`; };
  const sub = new Set<Layer>();
  const add = (layer: Layer, place: Place) => { layers.push(layer); places.push(top(place)); rawPlaces.push(place); if (top(place) !== place) sub.add(layer); };
  const flush = () => {
    if (!pending.length) return;
    const p = pending[0].place;
    const defaultName = p.codeSpec?.kind === 'qr' ? 'QR Code' : p.codeSpec?.kind === 'barcode' ? 'Barcode' : 'Shapes';
    const layer = vectorLayer(unique(p.name ?? defaultName), pending);
    if (p.sourceId) sourceIdToLayerId.set(p.sourceId, layer.id);
    add(layer, p);
    report.editable += pending.length;
    pending = [];
  };

  // Multi-page SVGs (Inkscape 1.2+, Illustrator artboards) place pages 2..N outside Page 1's viewBox:
  // union all page rects with walked bounds so RasterItems on secondary pages are never clipped away.
  const rasterPage = (() => {
    let minX = 0, minY = 0, maxX = walked.width, maxY = walked.height;
    for (const pg of svgPagesRaw) {
      minX = Math.min(minX, pg.x);
      minY = Math.min(minY, pg.y);
      maxX = Math.max(maxX, pg.x + pg.width);
      maxY = Math.max(maxY, pg.y + pg.height);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  })();

  const rasters = new Map<RasterItem, Awaited<ReturnType<Rasterizer>>>();
  for (const item of walked.items) if (item.kind === 'raster') rasters.set(item, await rasterizer(item, rasterPage));

  for (const item of walked.items) {
    if (item.kind === 'empty-layer') {
      flush();
      const p = item.place;
      add({ ...newVectorLayer(unique(p.name ?? 'Layer'), []), visible: !p.hidden, locked: p.locked, opacity: p.opacity, blend: p.blend }, p);
      continue;
    }
    if (item.kind === 'shape') {
      if (pending.length && pending[0].place !== item.place) flush();
      pending.push(item);
      continue;
    }
    if (item.kind === 'text') {
      flush();
      const base = item.label ?? (item.sourceId ? item.place.name : null) ?? 'Text';
      const { x, y, width, text: content, transform, ...styleFields } = item.layer;
      const baseLayer = newTextLayer(unique(base), content, { x, y, width }, styleFields);
      const blend = item.blend !== 'normal' ? item.blend : [...item.groups].reverse().find((g) => g.blend !== 'normal')?.blend ?? item.place.blend;
      const textLayer: TextLayer = {
        ...baseLayer,
        ...(transform ? { transform } : {}),
        visible: !whole(item, 'hidden'),
        locked: whole(item, 'locked'),
        opacity: item.groups.reduce((o, g) => o * g.opacity, item.place.opacity * item.opacity),
        blend,
      };
      if (item.sourceId) sourceIdToLayerId.set(item.sourceId, textLayer.id);
      if (!placeTextLayerId.has(item.place)) placeTextLayerId.set(item.place, textLayer.id);
      add(textLayer, item.place);
      report.editable++;
      continue;
    }
    flush();
    const r = rasters.get(item);
    if (!r) { report.warnings.push(`${item.reasons[0]} element could not be drawn and was skipped`); continue; }
    const base = item.label ?? (item.reasons[0] === 'text' ? 'Text' : item.reasons[0][0].toUpperCase() + item.reasons[0].slice(1));
    const layer = newRasterLayer(unique(base), { x: r.box.x, y: r.box.y, width: r.box.w, height: r.box.h }, { width: r.canvas.width, height: r.canvas.height });
    // A picture cannot sit inside an object group: it takes what the groups above it set.
    const blend = item.blend !== 'normal' ? item.blend : [...item.groups].reverse().find((g) => g.blend !== 'normal')?.blend ?? item.place.blend;
    add({ ...layer, visible: !whole(item, 'hidden'), locked: whole(item, 'locked'), opacity: item.groups.reduce((o, g) => o * g.opacity, item.place.opacity), blend }, item.place);
    buffers.set(layer.id, r.canvas);
    report.rasterized++;
    for (const k of item.reasons) report.reasons[k] = (report.reasons[k] ?? 0) + 1;
  }
  flush();
  // Remap parametric barcode textLayerId references to the newly imported TextLayer ids.
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.type !== 'vector' || !l.codeSpec) continue;
    const oldTextId = l.codeSpec.textLayerId;
    if (oldTextId) {
      const mapped = sourceIdToLayerId.get(oldTextId);
      layers[i] = {
        ...l,
        codeSpec: mapped
          ? { ...l.codeSpec, textLayerId: mapped }
          : { kind: l.codeSpec.kind, params: l.codeSpec.params },
      };
    } else if (l.codeSpec.kind === 'barcode') {
      const siblingText = placeTextLayerId.get(rawPlaces[i]);
      if (siblingText) layers[i] = { ...l, codeSpec: { ...l.codeSpec, textLayerId: siblingText } };
    }
  }
  // An SVG layer that came out as several layers (pictures between its shapes) or that holds sublayers is a folder with its name.
  const groups: LayerGroup[] = [];
  const folders = new Map<Place, string>();
  places.forEach((p, i) => {
    if (p.name === null || (places.filter((x) => x === p).length < 2 && !sub.has(layers[i]))) return;
    if (!folders.has(p)) { const g: LayerGroup = { id: uid('grp'), name: p.name }; groups.push(g); folders.set(p, g.id); }
    layers[i] = { ...layers[i], groupId: folders.get(p) };
  });
  // Pages go through the same viewBox→page matrix (and the size cap) as the layers (structure.ts walkSvg).
  const svgPages = svgPagesRaw.length ? parseSvgPages(text, walked.toPage) : svgPagesRaw;
  const built: DesignDoc = { ...pinPaintMode({ ...doc, paintMode: undefined, layers }), layers, groups, activeLayerId: layers.length ? layers[layers.length - 1].id : null };
  return { doc: svgPages.length > 0 ? withPages(built, svgPages) : built, buffers, report };
}
