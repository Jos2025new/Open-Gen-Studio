import { setUi } from '../../store/store';
import { isValidProfileId, loadProfileBytes } from '../color/profiles';
import { DEFAULT_DOC_COLOR, type ColorPrecision, type ProfileId } from '../color/types';
import type { DesignDoc, Layer } from '../types';
import { MAX_SIDE } from './canvasSize';
import * as D from './doc';
import { addDoc, getDoc, sessionDocs } from './docActions';
import { readableTextColor } from './exportContrast';
import { addPage, arrangePages } from './pageOps';
import { PAGE_1_ID, pagesOf, withPages } from './pages';
import { setBuffer } from './raster';
import { emptyBox } from './rasterSurface';

export type DocColorSpaceChoice = 'srgb' | 'display-p3' | 'cmyk';
export type StarterLayerType = 'raster' | 'vector' | 'text';
export type NewDocPageLayout = 'row' | 'column' | 'spreads' | 'grid';

export interface DocMarginsPx {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface CreateConfiguredDocOptions {
  name?: string;
  width: number;
  height: number;
  background?: string | null;
  colorTag?: string;
  dpi?: number;
  colorSpace?: DocColorSpaceChoice | ProfileId;
  precision?: ColorPrecision;
  pageCount?: number;
  startPage?: number;
  pageLayout?: NewDocPageLayout;
  /** Optional custom spacing between pages/spreads in px. */
  pageGapPx?: number;
  /** Optional custom column count for 'grid' layout. */
  gridCols?: number;
  /** Uniform margin distance in document px; > 0 creates 4 margin guides around each page. */
  marginsPx?: number;
  /** Independent Top / Bottom / Left / Right margin distances in document px (overrides marginsPx). */
  margins?: DocMarginsPx;
  layerCount?: number;
  layerTypes?: readonly StarterLayerType[];
  /** Explicit per-type layer counts (raster / vector / text). When provided, overrides layerCount/layerTypes. */
  layerCounts?: Partial<Record<StarterLayerType, number>>;
  startLayer?: number;
}

const COLOR_SPACE_TO_PROFILE: Record<DocColorSpaceChoice, ProfileId> = {
  srgb: 'builtin:srgb',
  'display-p3': 'builtin:display-p3',
  cmyk: 'builtin:cmyk-fogra39',
};

function resolveProfileId(space?: DocColorSpaceChoice | ProfileId): ProfileId {
  if (!space) return 'builtin:srgb';
  if (space in COLOR_SPACE_TO_PROFILE) return COLOR_SPACE_TO_PROFILE[space as DocColorSpaceChoice];
  return isValidProfileId(space) ? space : 'builtin:srgb';
}

function clampInt(val: number | undefined, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

function buildStarterLayer(
  type: StarterLayerType,
  index: number,
  width: number,
  height: number,
  background: string | null,
  origin: { x: number; y: number },
): Layer {
  const label = `Layer ${index + 1}`;
  if (type === 'raster') {
    const layer = D.newRasterLayer(label, { x: origin.x, y: origin.y, width, height }, { width, height });
    if (typeof document !== 'undefined') setBuffer(layer.id, emptyBox(width, height));
    return layer;
  }
  if (type === 'vector') return D.newVectorLayer(label);
  const color = readableTextColor('#111827', background);
  return D.newTextLayer(
    label,
    'Your text',
    { x: origin.x + Math.round(width * 0.1), y: origin.y + Math.round(height * 0.1), width: Math.round(width * 0.8) },
    { fontSize: Math.max(12, Math.round(width / 12)), color },
  );
}

/**
 * Creates a configured DesignDoc in the store, applying Simple and Advance dialog options:
 * name, dimensions, background, color tag, DPI, color space/precision, multi-page layout,
 * page margin guides, and starter layers with active start layer.
 */
export function createConfiguredDoc(sessionId: string, options: CreateConfiguredDocOptions): DesignDoc {
  const width = clampInt(options.width, 1080, 1, MAX_SIDE);
  const height = clampInt(options.height, 1080, 1, MAX_SIDE);
  const background = options.background !== undefined ? options.background : D.newDocBackground();
  const autoName = `Design ${sessionDocs(sessionId).length + 1}`;
  const name = options.name?.trim() || autoName;

  let doc = D.createDoc(name, width, height, background);

  const colorTag = options.colorTag?.trim();
  if (colorTag) doc = { ...doc, colorTag };

  if (typeof options.dpi === 'number' && Number.isFinite(options.dpi) && options.dpi > 0) {
    doc = { ...doc, dpi: clampInt(options.dpi, 72, 1, 2400) };
  }

  const profileId = resolveProfileId(options.colorSpace);
  const precision: ColorPrecision = options.precision ?? '8-bit';
  if (profileId !== 'builtin:srgb' || precision !== '8-bit') {
    doc = {
      ...doc,
      color: {
        ...DEFAULT_DOC_COLOR,
        workingProfile: profileId,
        precision,
      },
    };
  }

  const pageCount = clampInt(options.pageCount, 1, 1, 50);
  const startPage = clampInt(options.startPage, 1, 1, 999);
  const pageLayout: NewDocPageLayout = options.pageLayout ?? 'row';

  if (startPage !== 1) {
    const first = pagesOf(doc)[0];
    doc = withPages(doc, [{ ...first, name: `Page ${startPage}` }], PAGE_1_ID);
  }
  for (let i = 1; i < pageCount; i++) {
    doc = addPage(doc, { name: `Page ${startPage + i}`, width, height, background }).doc;
  }
  if (pageCount > 1) {
    doc = withPages(doc, pagesOf(doc), PAGE_1_ID);
    const customGap = typeof options.pageGapPx === 'number' && Number.isFinite(options.pageGapPx)
      ? Math.max(0, Math.round(options.pageGapPx))
      : undefined;
    const customCols = typeof options.gridCols === 'number' && Number.isFinite(options.gridCols) && options.gridCols >= 1
      ? Math.round(options.gridCols)
      : undefined;
    doc = arrangePages(doc, pageLayout, customGap, false, customCols);
  }

  const normMargin = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v * 10) / 10) : 0);
  const uniform = normMargin(options.marginsPx);
  const mTop = options.margins ? normMargin(options.margins.top) : uniform;
  const mBottom = options.margins ? normMargin(options.margins.bottom) : uniform;
  const mLeft = options.margins ? normMargin(options.margins.left) : uniform;
  const mRight = options.margins ? normMargin(options.margins.right) : uniform;

  if (mTop > 0 || mBottom > 0 || mLeft > 0 || mRight > 0) {
    const xs = new Set<number>();
    const ys = new Set<number>();
    const r1 = (n: number) => Math.round(n * 10) / 10;
    for (const pg of pagesOf(doc)) {
      if (mLeft > 0) xs.add(r1(pg.x + Math.min(mLeft, pg.width / 2)));
      if (mRight > 0) xs.add(r1(pg.x + pg.width - Math.min(mRight, pg.width / 2)));
      if (mTop > 0) ys.add(r1(pg.y + Math.min(mTop, pg.height / 2)));
      if (mBottom > 0) ys.add(r1(pg.y + pg.height - Math.min(mBottom, pg.height / 2)));
    }
    doc = {
      ...doc,
      guides: {
        x: [...xs].sort((a, b) => a - b),
        y: [...ys].sort((a, b) => a - b),
      },
    };
  }

  const orderedTypes: StarterLayerType[] = [];
  if (options.layerCounts) {
    const order: StarterLayerType[] = ['raster', 'vector', 'text'];
    for (const type of order) {
      const n = clampInt(options.layerCounts[type], 0, 0, 10);
      for (let i = 0; i < n && orderedTypes.length < 30; i++) orderedTypes.push(type);
    }
  } else {
    const layerCount = clampInt(options.layerCount, 0, 0, 10);
    const types: StarterLayerType[] = options.layerTypes?.length ? [...options.layerTypes] : ['raster'];
    for (let i = 0; i < layerCount; i++) orderedTypes.push(types[i % types.length]);
  }
  if (orderedTypes.length > 0) {
    const firstPg = pagesOf(doc)[0];
    const origin = { x: firstPg?.x ?? 0, y: firstPg?.y ?? 0 };
    const layers = orderedTypes.map((type, i) => buildStarterLayer(type, i, width, height, background, origin));
    const startIdx = clampInt(options.startLayer, 1, 1, layers.length) - 1;
    doc = {
      ...doc,
      layers,
      activeLayerId: layers[startIdx].id,
    };
  }

  addDoc(sessionId, doc);
  setUi({ tool: 'move' });
  if (profileId !== 'builtin:srgb') {
    void loadProfileBytes(profileId).catch(() => undefined);
  }
  return getDoc(sessionId, doc.id) ?? doc;
}
