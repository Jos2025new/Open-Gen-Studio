import type { DesignDoc, Layer, Page } from '../types';
import { translateLayer, unionBox, type Box } from './doc';
import { fxTarget } from '../fx/plan';
import type { ObjectPick } from './objectSelection';
import { layerObjects } from './objectOps';
import { shownLayer } from './objectGroupTree';
import { blurRegion } from './shapeLook';
import { findPage, pageBox, pagesOf } from './pages';
import { exportDoc, type RasterMime } from './exportRaster';
import { ExportError } from './exportErrors';
import { MAX_EXPORT_SIDE } from './exportLimits';
import { exportExtension, isHighPrecisionRasterFormat, type ExportFormat, type TiffCompression } from './exportSettings';
import { docToSvg, type SvgDeps } from './export';
import { getBuffer } from './raster';
import { layerBox, layoutText, textAscent } from './render';

const DEFAULT_SVG_DEPS: SvgDeps = {
  rasterHref: async (layer) => {
    const buf = getBuffer(layer.id);
    if (!buf) return null;
    try { return buf.toDataURL('image/png'); } catch { return null; }
  },
  layout: layoutText,
  ascent: textAscent,
};

export interface PageExportOptions {
  withBackground?: boolean;
  scale?: number;
  format?: Exclude<ExportFormat, 'pdf' | 'pdfx4'>;
  fileName?: string;
  dpi?: number;
  renderMode?: 'master' | 'rendered';
  tiffCompression?: TiffCompression;
  tiffQuality?: number;
  signal?: AbortSignal;
  onNotice?: (msg: string) => void;
}

export interface PageExportFile {
  name: string;
  mime: string;
  bytes: Blob;
  pageId?: string;
}

const MIME_BY_FORMAT: Record<'png' | 'jpg' | 'webp', RasterMime> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

function sanitizeFilePart(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
}

/** Visual extent of a layer including stroke width and blur margin. */
function layerVisualExtent(layer: Layer): Box | null {
  const geometry = layerBox(layer);
  const paintExtents = layer.type === 'vector' && !layer.pixelMask
    ? shownLayer(layer).shapes
        .filter((s) => s.blur || (s.strokeWidth > 0 && (s.stroke || s.strokeGradient)))
        .map(blurRegion)
    : [];
  return unionBox(geometry ? [geometry, ...paintExtents] : paintExtents);
}

/**
 * One export path (Vectorcraft pattern): build a temporary single-page doc shifted so `box` lies at (0,0),
 * with optional background applied only to the temporary copy. Never mutates the source document.
 */
export function syntheticExportDoc(
  doc: DesignDoc,
  box: Box,
  background: string | null,
  onlyLayers?: Layer[],
): DesignDoc {
  const dx = -box.x;
  const dy = -box.y;
  const srcLayers = onlyLayers ?? doc.layers;
  const layers = srcLayers.map((l) => (l.type === 'fx' ? l : translateLayer(l, dx, dy)));
  return {
    ...doc,
    width: Math.max(1, Math.ceil(box.w)),
    height: Math.max(1, Math.ceil(box.h)),
    background,
    page1: undefined,
    pages: undefined,
    activePageId: undefined,
    layers,
  };
}

/** Export a single page (clipped to that page's rectangle), with or without its background. */
export async function exportSinglePage(
  doc: DesignDoc,
  pageId: string | null | undefined,
  opts: PageExportOptions = {},
  svgDeps: SvgDeps = DEFAULT_SVG_DEPS,
): Promise<PageExportFile> {
  opts.signal?.throwIfAborted();
  const pg: Page = findPage(doc, pageId);
  const box = pageBox(pg);
  const bg = opts.withBackground !== false ? pg.background : null;
  const temp = syntheticExportDoc(doc, box, bg);
  const format = opts.format ?? 'png';
  const ext = exportExtension(format);
  const fileName = opts.fileName ?? `${sanitizeFilePart(doc.name)}-${sanitizeFilePart(pg.name)}.${ext}`;
  if (format === 'svg') {
    const svg = await docToSvg(temp, svgDeps);
    return { name: fileName, mime: 'image/svg+xml', bytes: new Blob([svg], { type: 'image/svg+xml' }), pageId: pg.id };
  }
  const rawScale = opts.scale ?? 1;
  if (!Number.isFinite(rawScale) || rawScale <= 0) {
    throw new ExportError('The export scale is invalid.');
  }
  const scale = rawScale;
  const width = Math.max(1, Math.round(temp.width * scale));
  const height = Math.max(1, Math.round(temp.height * scale));
  if (isHighPrecisionRasterFormat(format)) {
    const maxBytes = 512 * 1024 * 1024;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width > MAX_EXPORT_SIDE || height > MAX_EXPORT_SIDE || width * height * 8 > maxBytes) {
      const mib = Math.ceil((width * height * 8) / (1024 * 1024));
      throw new ExportError(`No file was created at ${width} × ${height}: high-precision export supports up to ${MAX_EXPORT_SIDE} px per side and 512 MiB RGBA16 (${mib} MiB requested).`);
    }
    if (format === 'tiff16' && opts.tiffCompression === 'jpeg') {
      throw new ExportError('JPEG compression is only supported for 8-bit CMYK TIFF, not 16-bit RGB TIFF.');
    }
    const { exportDocHighPrecision } = await import('./highPrecisionExport');
    const result = await exportDocHighPrecision(temp, {
      format,
      renderMode: opts.renderMode,
      dpi: opts.dpi ?? doc.dpi,
      tiffCompression: opts.tiffCompression,
      tiffQuality: opts.tiffQuality,
      background: bg,
      signal: opts.signal,
      onNotice: opts.onNotice,
      region: {
        box: { x: 0, y: 0, w: temp.width, h: temp.height },
        width,
        height,
        scale,
        background: bg,
        signal: opts.signal,
        onNotice: opts.onNotice,
      },
    });
    opts.signal?.throwIfAborted();
    const copy = new Uint8Array(result.bytes);
    return { name: fileName, mime: result.mime, bytes: new Blob([copy], { type: result.mime }), pageId: pg.id };
  }
  const mime = MIME_BY_FORMAT[format as 'png' | 'jpg' | 'webp'];
  const bytes = await exportDoc(temp, mime, {
    width,
    height,
    box: { x: 0, y: 0, w: temp.width, h: temp.height },
    scale,
    dpi: opts.dpi ?? doc.dpi,
    signal: opts.signal,
  });
  return { name: fileName, mime, bytes, pageId: pg.id };
}

/** Export every page in the document as one file per page. */
export async function exportAllPages(
  doc: DesignDoc,
  opts: PageExportOptions = {},
  svgDeps: SvgDeps = DEFAULT_SVG_DEPS,
): Promise<PageExportFile[]> {
  const out: PageExportFile[] = [];
  for (const pg of pagesOf(doc)) {
    opts.signal?.throwIfAborted();
    out.push(await exportSinglePage(doc, pg.id, opts, svgDeps));
  }
  return out;
}

/** Export picked objects/layers ignoring page boundaries entirely (bounds include stroke & blur). */
export function buildObjectsExportDoc(
  doc: DesignDoc,
  picks: ObjectPick[],
  background: string | null = null,
): { doc: DesignDoc; box: Box } | null {
  const idsByLayer = new Map<string, Set<string>>();
  for (const pick of picks) {
    let set = idsByLayer.get(pick.layerId);
    if (!set) { set = new Set(); idsByLayer.set(pick.layerId, set); }
    for (const id of pick.ids) set.add(id);
  }
  const keep = new Map<string, Layer>();
  for (const [layerId, ids] of idsByLayer) {
    const layer = doc.layers.find((l) => l.id === layerId && l.visible && l.type !== 'fx');
    if (!layer) continue;
    if (!layerObjects(layer).some((o) => ids.has(o.id))) continue;
    if (layer.type === 'vector') {
      const byId = new Map(layer.shapes.map((s) => [s.id, s]));
      const keepIds = new Set(ids);
      for (const id of ids) {
        const maskId = byId.get(id)?.clipBy;
        const mask = maskId ? byId.get(maskId) : undefined;
        if (mask?.isClip) keepIds.add(mask.id);
      }
      keep.set(layer.id, { ...layer, shapes: layer.shapes.filter((s) => keepIds.has(s.id)), strokes: layer.strokes?.filter((s) => ids.has(s.id)) });
    } else {
      keep.set(layer.id, layer);
    }
  }
  if (!keep.size) return null;
  const layers = doc.layers.flatMap((l) => {
    if (keep.has(l.id)) return [keep.get(l.id)!];
    const target = l.type === 'fx' ? fxTarget(doc.layers, l.id) : undefined;
    return target && keep.has(target.id) ? [l] : [];
  });
  const box = unionBox(
    [...keep.values()]
      .map((l) => layerVisualExtent(l.type === 'vector' ? { ...l, shapes: l.shapes.filter((s) => !s.isClip) } : l))
      .filter((b): b is Box => b != null),
  );
  if (!box || box.w <= 0 || box.h <= 0) return null;
  return { doc: syntheticExportDoc(doc, box, background, layers), box };
}
