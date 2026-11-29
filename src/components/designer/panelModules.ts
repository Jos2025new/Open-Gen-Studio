export type PanelModuleId =
  | 'navigator'
  | 'layers'
  | 'tool'
  | 'color'
  | 'transform'
  | 'ai'
  | 'fx'
  | 'props';

export type RailSide = 'inner' | 'outer';

export interface FloatingRect {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export interface PanelLayout {
  railSide: RailSide;
  dockedOrder: PanelModuleId[];
  openModules: PanelModuleId[];
  collapsedModules: PanelModuleId[];
  floating: Partial<Record<PanelModuleId, FloatingRect>>;
  heights: Partial<Record<PanelModuleId, number>>;
}

export interface PanelModuleMeta {
  id: PanelModuleId;
  label: string;
  shortLabel: string;
  tip: string;
  group: 1 | 2 | 3;
  defaultHeight: number;
  defaultFloating: { w: number; h: number };
}

export const PANEL_MODULES: readonly PanelModuleMeta[] = [
  { id: 'navigator', label: 'Navigator', shortLabel: 'Nav', tip: 'Navigator · preview, zoom, flip & rotate view', group: 1, defaultHeight: 200, defaultFloating: { w: 260, h: 250 } },
  { id: 'layers', label: 'Layers', shortLabel: 'Layers', tip: 'Layers · stack, blend, opacity & groups', group: 1, defaultHeight: 240, defaultFloating: { w: 280, h: 340 } },
  { id: 'tool', label: 'Tool', shortLabel: 'Tool', tip: 'Tool settings · active tool options & align', group: 1, defaultHeight: 220, defaultFloating: { w: 280, h: 320 } },
  { id: 'color', label: 'Color', shortLabel: 'Color', tip: 'Color · wheel, channels, Lab & CMYK', group: 2, defaultHeight: 280, defaultFloating: { w: 280, h: 340 } },
  { id: 'transform', label: 'Transform & Page', shortLabel: 'Crop', tip: 'Transform & Page · layer geometry, page size & trim', group: 2, defaultHeight: 260, defaultFloating: { w: 290, h: 360 } },
  { id: 'ai', label: 'AI Operations', shortLabel: 'AI', tip: 'AI Operations · relight, upscale, remove background…', group: 3, defaultHeight: 260, defaultFloating: { w: 300, h: 360 } },
  { id: 'fx', label: 'Effects (FX)', shortLabel: 'FX', tip: 'Effects & filters · non-destructive FX layers', group: 3, defaultHeight: 260, defaultFloating: { w: 290, h: 340 } },
  { id: 'props', label: 'Properties', shortLabel: 'Props', tip: 'Layer properties · adjustments, RAW/EXR, text & vector', group: 3, defaultHeight: 240, defaultFloating: { w: 290, h: 360 } },
] as const;

export const MODULE_BY_ID: Record<PanelModuleId, PanelModuleMeta> = Object.fromEntries(
  PANEL_MODULES.map((m) => [m.id, m]),
) as Record<PanelModuleId, PanelModuleMeta>;

export const ALL_MODULE_IDS: PanelModuleId[] = PANEL_MODULES.map((m) => m.id);

export const DEFAULT_PANEL_LAYOUT: PanelLayout = {
  railSide: 'outer',
  dockedOrder: ['navigator', 'layers', 'props', 'tool', 'color', 'transform', 'ai', 'fx'],
  openModules: ['navigator', 'layers', 'props'],
  collapsedModules: [],
  floating: {},
  heights: {},
};

export function isPanelModuleId(value: string): value is PanelModuleId {
  return ALL_MODULE_IDS.includes(value as PanelModuleId);
}

/** Normalize persisted layout so newly added modules or corrupt storage never break the panel. */
export function normalizePanelLayout(raw: Partial<PanelLayout> | null | undefined): PanelLayout {
  if (!raw || typeof raw !== 'object') return DEFAULT_PANEL_LAYOUT;
  const railSide: RailSide = raw.railSide === 'inner' ? 'inner' : 'outer';
  const rawOrder = Array.isArray(raw.dockedOrder) ? raw.dockedOrder.filter(isPanelModuleId) : [];
  const dockedOrder = [...new Set([...rawOrder, ...ALL_MODULE_IDS])];
  const openModules = Array.isArray(raw.openModules)
    ? [...new Set(raw.openModules.filter(isPanelModuleId))]
    : DEFAULT_PANEL_LAYOUT.openModules;
  const collapsedModules = Array.isArray(raw.collapsedModules)
    ? [...new Set(raw.collapsedModules.filter(isPanelModuleId))]
    : [];
  const floating: Partial<Record<PanelModuleId, FloatingRect>> = {};
  if (raw.floating && typeof raw.floating === 'object') {
    for (const id of ALL_MODULE_IDS) {
      const rect = raw.floating[id];
      if (rect && typeof rect.x === 'number' && typeof rect.y === 'number' && typeof rect.w === 'number' && typeof rect.h === 'number') {
        floating[id] = { x: rect.x, y: rect.y, w: rect.w, h: rect.h, z: typeof rect.z === 'number' ? rect.z : 1 };
      }
    }
  }
  const heights: Partial<Record<PanelModuleId, number>> = {};
  if (raw.heights && typeof raw.heights === 'object') {
    for (const id of ALL_MODULE_IDS) {
      const h = raw.heights[id];
      if (typeof h === 'number' && Number.isFinite(h) && h >= 96 && h <= 800) heights[id] = Math.round(h);
    }
  }
  return { railSide, dockedOrder, openModules, collapsedModules, floating, heights };
}

function nextZ(floating: Partial<Record<PanelModuleId, FloatingRect>>): number {
  let max = 10;
  for (const r of Object.values(floating)) if (r && r.z > max) max = r.z;
  return max + 1;
}

export function dockedOpenModules(layout: PanelLayout): PanelModuleId[] {
  const open = new Set(layout.openModules);
  return layout.dockedOrder.filter((id) => open.has(id) && !layout.floating[id]);
}

export function floatingOpenModules(layout: PanelLayout): PanelModuleId[] {
  const open = new Set(layout.openModules);
  return ALL_MODULE_IDS.filter((id) => open.has(id) && Boolean(layout.floating[id]));
}

export function toggleModule(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const isOpen = layout.openModules.includes(id);
  if (isOpen) {
    const floating = { ...layout.floating };
    delete floating[id];
    return {
      ...layout,
      openModules: layout.openModules.filter((m) => m !== id),
      floating,
    };
  }
  return {
    ...layout,
    openModules: [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
  };
}

export function ensureModuleOpen(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const openModules = layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id];
  const collapsedModules = layout.collapsedModules.filter((m) => m !== id);
  if (layout.floating[id]) {
    return {
      ...layout,
      openModules,
      collapsedModules,
      floating: { ...layout.floating, [id]: { ...layout.floating[id]!, z: nextZ(layout.floating) } },
    };
  }
  return { ...layout, openModules, collapsedModules };
}

export function toggleModuleCollapse(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const collapsed = layout.collapsedModules.includes(id);
  return {
    ...layout,
    collapsedModules: collapsed
      ? layout.collapsedModules.filter((m) => m !== id)
      : [...layout.collapsedModules, id],
  };
}

export function reorderDockedModule(layout: PanelLayout, id: PanelModuleId, targetId: PanelModuleId, position: 'before' | 'after'): PanelLayout {
  if (id === targetId) return layout;
  const order = layout.dockedOrder.filter((m) => m !== id);
  const idx = order.indexOf(targetId);
  if (idx < 0) return layout;
  order.splice(position === 'after' ? idx + 1 : idx, 0, id);
  return { ...layout, dockedOrder: order };
}

export function clampFloatingRect(rect: FloatingRect, vw: number, vh: number): FloatingRect {
  const w = Math.min(Math.max(220, Math.round(rect.w)), Math.max(220, vw - 16));
  const h = Math.min(Math.max(160, Math.round(rect.h)), Math.max(160, vh - 56));
  const x = Math.min(Math.max(8, Math.round(rect.x)), Math.max(8, vw - w - 8));
  const y = Math.min(Math.max(48, Math.round(rect.y)), Math.max(48, vh - 44));
  return { ...rect, x, y, w, h };
}

export function floatModule(
  layout: PanelLayout,
  id: PanelModuleId,
  at?: { x: number; y: number },
  viewport = { w: 1280, h: 800 },
): PanelLayout {
  const meta = MODULE_BY_ID[id];
  const count = Object.keys(layout.floating).length;
  const raw: FloatingRect = {
    x: at ? at.x : Math.max(24, viewport.w - 340 - meta.defaultFloating.w - count * 22),
    y: at ? at.y : 72 + count * 28,
    w: meta.defaultFloating.w,
    h: meta.defaultFloating.h,
    z: nextZ(layout.floating),
  };
  return {
    ...layout,
    openModules: layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
    floating: { ...layout.floating, [id]: clampFloatingRect(raw, viewport.w, viewport.h) },
  };
}

export function dockModule(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const floating = { ...layout.floating };
  delete floating[id];
  return {
    ...layout,
    openModules: layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
    floating,
  };
}

export function dockAllModules(layout: PanelLayout): PanelLayout {
  return { ...layout, floating: {} };
}

export function updateFloatingRect(
  layout: PanelLayout,
  id: PanelModuleId,
  patch: Partial<FloatingRect>,
  viewport = { w: 1280, h: 800 },
): PanelLayout {
  const cur = layout.floating[id];
  if (!cur) return layout;
  return {
    ...layout,
    floating: { ...layout.floating, [id]: clampFloatingRect({ ...cur, ...patch }, viewport.w, viewport.h) },
  };
}

export function bringFloatingToFront(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const cur = layout.floating[id];
  if (!cur) return layout;
  return {
    ...layout,
    floating: { ...layout.floating, [id]: { ...cur, z: nextZ(layout.floating) } },
  };
}

export function setModuleHeight(layout: PanelLayout, id: PanelModuleId, height: number | null): PanelLayout {
  const heights = { ...layout.heights };
  if (height == null) delete heights[id];
  else heights[id] = Math.round(Math.min(640, Math.max(100, height)));
  return { ...layout, heights };
}

export function toggleRailSide(layout: PanelLayout): PanelLayout {
  return { ...layout, railSide: layout.railSide === 'inner' ? 'outer' : 'inner' };
}
