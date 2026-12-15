import type { UiState } from './store';
import { PAGE_UNITS, type PageUnit } from '../engine/storeBindings';
import { DEFAULT_GRID } from '../engine/storeBindings';
import type { SnapGridByMode } from '../engine/design/snap';

/** Canvas size card: the unit the page is shown in and the DPI used for mm/in. */
export interface PageUiPrefs { /** Color popover sections left open (palette ids, 'document', 'brand'). */ colorSections?: unknown; pageUnit?: PageUnit; pageDpi?: number; showGuides?: boolean; lockGuides?: boolean; /** The Snap to grid switch (the Guides & rulers card). */ snapGrid?: SnapGridByMode | boolean; gridSize?: number; snapByMode?: UiState['snapByMode']; /** Generations panel: the smallest a tile may be, in px (the tiles then grow to fill the row). */ tileSize?: number; clipViewToPages?: unknown; hidePages?: unknown; stageBg?: unknown; textColorCustom?: unknown }

/** Generations tiles: the slider's range and default (two columns in a typical panel). */
export const TILE_MIN = 110;
export const TILE_MAX = 800;
export const TILE_DEFAULT = 280;

/** A saved tile size: a number is clamped to the range; the old 'small'/'large' choice becomes the minimum / the default; anything else is dropped. */
export function sanitizeTileSize(v: unknown): number | undefined {
  if (v === 'small') return TILE_MIN;
  if (v === 'large') return TILE_DEFAULT;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(TILE_MAX, Math.max(TILE_MIN, Math.round(v))) : undefined;
}

/** A loaded value that is not a known unit / a DPI in 1..1200 is dropped (the card then uses px / 96). */
export function sanitizeUi<T extends PageUiPrefs>(ui: T): T {
  const unit = PAGE_UNITS.includes(ui.pageUnit as PageUnit) ? ui.pageUnit : undefined;
  const dpi = typeof ui.pageDpi === 'number' && Number.isFinite(ui.pageDpi) && ui.pageDpi >= 1 && ui.pageDpi <= 1200 ? ui.pageDpi : undefined;
  // Guide flags are booleans only; anything else falls back to the defaults (shown, unlocked).
  const showGuides = typeof ui.showGuides === 'boolean' ? ui.showGuides : true;
  const lockGuides = typeof ui.lockGuides === 'boolean' ? ui.lockGuides : false;
  // The grid snap switch is a boolean or absent; a spacing outside 1..2000 is dropped (the card then uses the default).
  const snapGrid = sanitizeSnapGrid(ui.snapGrid);
  const gridSize = typeof ui.gridSize === 'number' && Number.isFinite(ui.gridSize) ? Math.min(2000, Math.max(1, Math.round(ui.gridSize))) : undefined;
  // The old «active palette» (ui.palettes) is gone: dropped if a saved copy still carries it.
  const { palettes: _gone, ...rest } = ui as T & { palettes?: unknown };
  void _gone;
  const colorSections = Array.isArray(ui.colorSections) ? ui.colorSections.filter((x): x is string => typeof x === 'string') : undefined;
  // Page view flags: booleans only (anything else is off); stageBg accepts #RGB/#RRGGBB hex only.
  const clipViewToPages = ui.clipViewToPages === true ? true : undefined, hidePages = ui.hidePages === true ? true : undefined;
  const stageBg = typeof ui.stageBg === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(ui.stageBg.trim()) ? ui.stageBg.trim() : undefined;
  const textColorCustom = ui.textColorCustom === true ? true : undefined;
  return { ...rest, colorSections, pageUnit: unit, pageDpi: dpi, showGuides, lockGuides, snapGrid, gridSize, tileSize: sanitizeTileSize(ui.tileSize), clipViewToPages, hidePages, stageBg, textColorCustom } as T;
}

/** A saved switch per mode: a record of booleans (anything else in it is dropped); the old single boolean means Design only. */
export function sanitizeSnapGrid(v: unknown): SnapGridByMode | undefined {
  if (typeof v === 'boolean') return { design: v };
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>, out: SnapGridByMode = {};
  if (typeof r.drawing === 'boolean') out.drawing = r.drawing;
  if (typeof r.design === 'boolean') out.design = r.design;
  return Object.keys(out).length ? out : undefined;
}

/** After a load: each mode whose Snap to grid was saved on gets the grid back, with the saved spacing (the per-mode switches themselves are not saved). */
export function restoreSnapGrid<T extends PageUiPrefs>(ui: T): T {
  const saved = sanitizeSnapGrid(ui.snapGrid);
  if (!saved) return ui;
  const byMode = { ...ui.snapByMode };
  for (const mode of ['drawing', 'design'] as const) {
    if (saved[mode] !== true || byMode[mode]?.grid) continue;
    byMode[mode] = { ...byMode[mode], grid: ui.gridSize ?? DEFAULT_GRID, on: true };
  }
  return { ...ui, snapByMode: byMode };
}

/**
 * The `ui` slice that survives a reload: workspace, tools and the open Space. Listing it here (and not inside
 * store.ts) keeps the projection out of the 30 KB limit of that file.
 */
export type PersistedUi = Pick<
  UiState,
  | 'workspace'
  | 'brush'
  | 'brushPresets'
  | 'lineart'
  | 'shape'
  | 'text'
  | 'textColorCustom'
  | 'tool'
  | 'swatches'
  | 'colorSections'
  | 'gradient'
  | 'rulers'
  | 'showGuides'
  | 'lockGuides'
  | 'showGrid'
  | 'gridSize'
  | 'snapGrid'
  | 'pageUnit'
  | 'pageDpi'
  | 'tileSize'
  | 'selectShape'
  | 'lastVariant'
  | 'cutGap'
  | 'fixMode'
  | 'wand'
  | 'strokeRuler'
  | 'strokeRulerKind'
  | 'toolHelp'
  | 'promptHidden'
  | 'drawingChoice'
  | 'autoSelect'
  | 'homeDrafts'
  | 'home'
  | 'homeTab'
  | 'space'
  | 'toolOp'
  | 'toolAsset'
  | 'clipViewToPages'
  | 'hidePages'
  | 'stageBg'
>;

export function pickUi(ui: UiState): PersistedUi {
  return {
    workspace: ui.workspace,
    brush: ui.brush,
    brushPresets: ui.brushPresets,
    lineart: ui.lineart,
    shape: ui.shape,
    text: ui.text,
    textColorCustom: ui.textColorCustom,
    tool: ui.tool,
    swatches: ui.swatches,
    colorSections: ui.colorSections,
    gradient: ui.gradient,
    rulers: ui.rulers,
    showGuides: ui.showGuides,
    lockGuides: ui.lockGuides,
    showGrid: ui.showGrid,
    gridSize: ui.gridSize,
    snapGrid: ui.snapGrid,
    pageUnit: ui.pageUnit,
    pageDpi: ui.pageDpi,
    tileSize: ui.tileSize,
    selectShape: ui.selectShape,
    lastVariant: ui.lastVariant,
    cutGap: ui.cutGap,
    fixMode: ui.fixMode,
    wand: ui.wand,
    strokeRuler: ui.strokeRuler,
    strokeRulerKind: ui.strokeRulerKind,
    toolHelp: ui.toolHelp,
    promptHidden: ui.promptHidden,
    drawingChoice: ui.drawingChoice,
    autoSelect: ui.autoSelect,
    homeDrafts: ui.homeDrafts,
    home: ui.home,
    homeTab: ui.homeTab,
    space: ui.space,
    toolOp: ui.toolOp,
    toolAsset: ui.toolAsset,
    clipViewToPages: ui.clipViewToPages,
    hidePages: ui.hidePages,
    stageBg: ui.stageBg,
  };
}
