export type PanelModuleId =
  | 'navigator'
  | 'pages'
  | 'layers'
  | 'frames'
  | 'adjust'
  | 'fx'
  | 'ai'
  | 'uploads'
  | 'props'
  | 'tool'
  | 'color'
  | 'transform'
  | 'guides'
  | 'type';

export type RailSide = 'inner' | 'outer';
export type PanelSide = 'right' | 'left';

export interface FloatingRect {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  pinned?: boolean;
}

export interface PanelLayout {
  panelSide: PanelSide;
  railSide: RailSide;
  hoverPeek: boolean;
  flushDock?: boolean;
  enabledModules: PanelModuleId[];
  railOrder: PanelModuleId[];
  dockedOrder: PanelModuleId[];
  openModules: PanelModuleId[];
  collapsedModules: PanelModuleId[];
  floating: Partial<Record<PanelModuleId, FloatingRect>>;
  lastFloating?: Partial<Record<PanelModuleId, FloatingRect>>;
  heights: Partial<Record<PanelModuleId, number>>;
}

export interface PanelModuleMeta {
  id: PanelModuleId;
  label: string;
  shortLabel: string;
  tip: string;
  group: 1 | 2 | 3;
  essential: boolean;
  defaultHeight: number;
  defaultFloating: { w: number; h: number };
}

export const PANEL_MODULES: readonly PanelModuleMeta[] = [
  { id: 'navigator', label: 'Navigator', shortLabel: 'Nav', tip: 'Navigator · preview, zoom, flip & rotate view', group: 1, essential: true, defaultHeight: 228, defaultFloating: { w: 260, h: 276 } },
  { id: 'pages', label: 'Pages', shortLabel: 'Pages', tip: 'Pages · thumbnails, reorder, duplicate & layout', group: 1, essential: true, defaultHeight: 240, defaultFloating: { w: 260, h: 340 } },
  { id: 'layers', label: 'Layers', shortLabel: 'Layers', tip: 'Layers · stack, blend, opacity & groups', group: 1, essential: true, defaultHeight: 240, defaultFloating: { w: 280, h: 340 } },
  { id: 'frames', label: 'Frames', shortLabel: 'Frames', tip: 'Frames · sizes, grids, guides & templates', group: 2, essential: true, defaultHeight: 340, defaultFloating: { w: 300, h: 420 } },
  { id: 'adjust', label: 'Adjust', shortLabel: 'Adjust', tip: 'Adjust · exposure, white balance, tone & view transform', group: 2, essential: true, defaultHeight: 280, defaultFloating: { w: 296, h: 380 } },
  { id: 'fx', label: 'Fx', shortLabel: 'Fx', tip: 'Effects & filters · non-destructive FX layers', group: 2, essential: true, defaultHeight: 260, defaultFloating: { w: 290, h: 340 } },
  { id: 'ai', label: 'AI Tools', shortLabel: 'AI', tip: 'AI Tools · relight, upscale, remove background…', group: 2, essential: true, defaultHeight: 260, defaultFloating: { w: 300, h: 360 } },
  { id: 'uploads', label: 'Uploads', shortLabel: 'Uploads', tip: 'Uploads · add files and insert images onto the canvas', group: 2, essential: true, defaultHeight: 260, defaultFloating: { w: 290, h: 360 } },
  { id: 'type', label: 'Type & Fonts', shortLabel: 'Type', tip: 'Type & Fonts · parametric font axes, specimen, glyph studio & installed fonts', group: 2, essential: true, defaultHeight: 340, defaultFloating: { w: 300, h: 460 } },
  { id: 'props', label: 'Properties', shortLabel: 'Props', tip: 'Layer properties · geometry, text, vector & tokens', group: 3, essential: false, defaultHeight: 240, defaultFloating: { w: 290, h: 360 } },
  { id: 'tool', label: 'Tool', shortLabel: 'Tool', tip: 'Tool settings · active tool options', group: 3, essential: false, defaultHeight: 220, defaultFloating: { w: 280, h: 320 } },
  { id: 'color', label: 'Color', shortLabel: 'Color', tip: 'Color · wheel, channels, Lab & CMYK', group: 3, essential: false, defaultHeight: 280, defaultFloating: { w: 280, h: 340 } },
  { id: 'transform', label: 'Page & crop', shortLabel: 'Page', tip: 'Page & crop · page size, trim & live crop', group: 3, essential: false, defaultHeight: 260, defaultFloating: { w: 290, h: 360 } },
  { id: 'guides', label: 'Guides & rulers', shortLabel: 'Guides', tip: 'Guides & rulers · guides, snapping & templates', group: 3, essential: false, defaultHeight: 260, defaultFloating: { w: 290, h: 340 } },
] as const;

export const MODULE_BY_ID: Record<PanelModuleId, PanelModuleMeta> = Object.fromEntries(
  PANEL_MODULES.map((m) => [m.id, m]),
) as Record<PanelModuleId, PanelModuleMeta>;

export const ALL_MODULE_IDS: PanelModuleId[] = PANEL_MODULES.map((m) => m.id);
export const ESSENTIAL_MODULE_IDS: PanelModuleId[] = PANEL_MODULES.filter((m) => m.essential).map((m) => m.id);
export const OPTIONAL_MODULE_IDS: PanelModuleId[] = PANEL_MODULES.filter((m) => !m.essential).map((m) => m.id);

export const DEFAULT_PANEL_LAYOUT: PanelLayout = {
  panelSide: 'right',
  railSide: 'outer',
  hoverPeek: true,
  flushDock: false,
  enabledModules: [...ESSENTIAL_MODULE_IDS],
  railOrder: [...ALL_MODULE_IDS],
  dockedOrder: [...ALL_MODULE_IDS],
  openModules: ['navigator', 'layers', 'adjust'],
  collapsedModules: [],
  floating: {},
  lastFloating: {},
  heights: {},
};

export function isPanelModuleId(value: string): value is PanelModuleId {
  return ALL_MODULE_IDS.includes(value as PanelModuleId);
}

export const PANEL_LAYOUT_KEY = 'ogs:panel-layout-v2';
export const PANEL_LAYOUT_SYNC_EVENT = 'ogs:panel-layout-sync';

export function readStoredPanelLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY);
    return raw ? normalizePanelLayout(JSON.parse(raw) as Partial<PanelLayout>) : DEFAULT_PANEL_LAYOUT;
  } catch {
    return DEFAULT_PANEL_LAYOUT;
  }
}

export function writeStoredPanelLayout(next: PanelLayout): void {
  try {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new CustomEvent<PanelLayout>(PANEL_LAYOUT_SYNC_EVENT, { detail: next }));
}

/** Renormalize floating z-order into compact 1..n range so dialogs stay strictly below popovers (100) and tooltips (200). */
function normalizeFloatingZ(
  floating: Partial<Record<PanelModuleId, FloatingRect>>,
  topId?: PanelModuleId,
): Partial<Record<PanelModuleId, FloatingRect>> {
  const entries = (Object.entries(floating) as Array<[PanelModuleId, FloatingRect | undefined]>)
    .filter((e): e is [PanelModuleId, FloatingRect] => Boolean(e[1]));
  entries.sort((a, b) => {
    if (topId && a[0] === topId) return 1;
    if (topId && b[0] === topId) return -1;
    return a[1].z - b[1].z;
  });
  const out: Partial<Record<PanelModuleId, FloatingRect>> = {};
  entries.forEach(([id, rect], idx) => {
    out[id] = { ...rect, z: idx + 1 };
  });
  return out;
}

/** Normalize persisted layout so newly added modules or corrupt storage never break the panel. */
export function normalizePanelLayout(raw: Partial<PanelLayout> | null | undefined): PanelLayout {
  if (!raw || typeof raw !== 'object') return DEFAULT_PANEL_LAYOUT;
  const panelSide: PanelSide = raw.panelSide === 'left' ? 'left' : 'right';
  const railSide: RailSide = raw.railSide === 'inner' ? 'inner' : 'outer';
  const hoverPeek = typeof raw.hoverPeek === 'boolean' ? raw.hoverPeek : true;
  const flushDock = typeof raw.flushDock === 'boolean' ? raw.flushDock : false;
  const rawRailOrder = Array.isArray(raw.railOrder) ? raw.railOrder.filter(isPanelModuleId) : [];
  const railOrder = [...new Set([...rawRailOrder, ...ALL_MODULE_IDS])];
  const rawOrder = Array.isArray(raw.dockedOrder) ? raw.dockedOrder.filter(isPanelModuleId) : [];
  const dockedOrder = [...new Set([...rawOrder, ...ALL_MODULE_IDS])];
  const openModules = Array.isArray(raw.openModules)
    ? [...new Set(raw.openModules.filter(isPanelModuleId))]
    : DEFAULT_PANEL_LAYOUT.openModules;
  const collapsedModules = Array.isArray(raw.collapsedModules)
    ? [...new Set(raw.collapsedModules.filter(isPanelModuleId))]
    : [];
  const parseRects = (src: Partial<Record<PanelModuleId, FloatingRect>> | undefined) => {
    const out: Partial<Record<PanelModuleId, FloatingRect>> = {};
    if (src && typeof src === 'object') {
      for (const id of ALL_MODULE_IDS) {
        const rect = src[id];
        if (
          rect
          && typeof rect.x === 'number' && Number.isFinite(rect.x)
          && typeof rect.y === 'number' && Number.isFinite(rect.y)
          && typeof rect.w === 'number' && Number.isFinite(rect.w)
          && typeof rect.h === 'number' && Number.isFinite(rect.h)
        ) {
          out[id] = {
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
            z: typeof rect.z === 'number' && Number.isFinite(rect.z) ? rect.z : 1,
            ...(rect.pinned ? { pinned: true } : {}),
          };
        }
      }
    }
    return out;
  };
  const floating = normalizeFloatingZ(parseRects(raw.floating));
  const lastFloating = parseRects(raw.lastFloating);
  const rawEnabled = Array.isArray(raw.enabledModules) ? raw.enabledModules.filter(isPanelModuleId) : [];
  const enabledModules = rawEnabled.length
    ? [...new Set([...ESSENTIAL_MODULE_IDS, ...rawEnabled])]
    : [...new Set([...ESSENTIAL_MODULE_IDS, ...openModules, ...(Object.keys(floating) as PanelModuleId[])])];
  const heights: Partial<Record<PanelModuleId, number>> = {};
  if (raw.heights && typeof raw.heights === 'object') {
    for (const id of ALL_MODULE_IDS) {
      const h = raw.heights[id];
      if (typeof h === 'number' && Number.isFinite(h) && h >= 100 && h <= 640) heights[id] = Math.round(h);
    }
  }
  return { panelSide, railSide, hoverPeek, flushDock, enabledModules, railOrder, dockedOrder, openModules, collapsedModules, floating, lastFloating, heights };
}

export function dockedOpenModules(layout: PanelLayout): PanelModuleId[] {
  const open = new Set(layout.openModules);
  return layout.dockedOrder.filter((id) => open.has(id) && !layout.floating[id]);
}

export function floatingOpenModules(layout: PanelLayout): PanelModuleId[] {
  const open = new Set(layout.openModules);
  return ALL_MODULE_IDS.filter((id) => open.has(id) && Boolean(layout.floating[id]));
}

export function toggleModule(layout: PanelLayout, id: PanelModuleId, viewport?: { w: number; h: number }): PanelLayout {
  const isOpen = layout.openModules.includes(id);
  if (isOpen) {
    // If open & docked & folded, unfold it instead of hiding it.
    if (!layout.floating[id] && layout.collapsedModules.includes(id)) {
      return {
        ...layout,
        collapsedModules: layout.collapsedModules.filter((m) => m !== id),
      };
    }
    const floating = { ...layout.floating };
    const lastFloating = { ...(layout.lastFloating ?? {}) };
    if (floating[id]) {
      lastFloating[id] = floating[id]!;
      delete floating[id];
    }
    return {
      ...layout,
      openModules: layout.openModules.filter((m) => m !== id),
      floating: normalizeFloatingZ(floating),
      lastFloating,
    };
  }
  // Reopening a module that was previously floating restores its floating dialog.
  const prevFloat = layout.lastFloating?.[id];
  if (prevFloat) {
    const rect = viewport ? clampFloatingRect(prevFloat, viewport.w, viewport.h) : prevFloat;
    return {
      ...layout,
      openModules: [...layout.openModules, id],
      collapsedModules: layout.collapsedModules.filter((m) => m !== id),
      floating: normalizeFloatingZ({ ...layout.floating, [id]: rect }, id),
    };
  }
  return {
    ...layout,
    openModules: [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
  };
}

export function ensureModuleOpen(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const enabledModules = layout.enabledModules.includes(id) ? layout.enabledModules : [...layout.enabledModules, id];
  const openModules = layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id];
  const collapsedModules = layout.collapsedModules.filter((m) => m !== id);
  if (layout.floating[id]) {
    return bringFloatingToFront({ ...layout, enabledModules, openModules, collapsedModules }, id);
  }
  const lastFloating = layout.lastFloating?.[id] ? { ...layout.lastFloating } : layout.lastFloating;
  if (lastFloating && lastFloating[id]) delete lastFloating[id];
  return { ...layout, enabledModules, openModules, collapsedModules, lastFloating };
}

export function toggleEnabledModule(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  if (MODULE_BY_ID[id].essential) return ensureModuleOpen(layout, id);
  const isEnabled = layout.enabledModules.includes(id);
  if (isEnabled) {
    const floating = { ...layout.floating };
    delete floating[id];
    return {
      ...layout,
      enabledModules: layout.enabledModules.filter((m) => m !== id),
      openModules: layout.openModules.filter((m) => m !== id),
      collapsedModules: layout.collapsedModules.filter((m) => m !== id),
      floating: normalizeFloatingZ(floating),
    };
  }
  return ensureModuleOpen({ ...layout, enabledModules: [...layout.enabledModules, id] }, id);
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

export function reorderRailModule(layout: PanelLayout, id: PanelModuleId, targetId: PanelModuleId, position: 'before' | 'after'): PanelLayout {
  if (id === targetId) return layout;
  const railOrder = layout.railOrder.filter((m) => m !== id);
  const idx = railOrder.indexOf(targetId);
  if (idx < 0) return layout;
  railOrder.splice(position === 'after' ? idx + 1 : idx, 0, id);
  // Sync ALL docked collapsible panels to match the rail order exactly.
  return { ...layout, railOrder, dockedOrder: [...railOrder] };
}

export function reorderDockedModule(layout: PanelLayout, id: PanelModuleId, targetId: PanelModuleId, position: 'before' | 'after'): PanelLayout {
  if (id === targetId) return layout;
  const order = layout.dockedOrder.filter((m) => m !== id);
  const idx = order.indexOf(targetId);
  if (idx < 0) return layout;
  order.splice(position === 'after' ? idx + 1 : idx, 0, id);
  return { ...layout, dockedOrder: order };
}

export function clampFloatingRect(rect: FloatingRect, vw: number, vh: number, preserveOrigin = false): FloatingRect {
  const minW = Math.min(220, Math.max(160, vw - 16));
  const minH = Math.min(160, Math.max(120, vh - 56));
  const maxX = Math.max(8, vw - minW - 8);
  const maxY = Math.max(48, vh - minH - 8);
  if (preserveOrigin) {
    const x = Math.min(Math.max(8, Math.round(rect.x)), maxX);
    const y = Math.min(Math.max(48, Math.round(rect.y)), maxY);
    const w = Math.min(Math.max(minW, Math.round(rect.w)), Math.max(minW, vw - x - 8));
    const h = Math.min(Math.max(minH, Math.round(rect.h)), Math.max(minH, vh - y - 8));
    return { ...rect, x, y, w, h };
  }
  const w = Math.min(Math.max(minW, Math.round(rect.w)), Math.max(minW, vw - 16));
  const h = Math.min(Math.max(minH, Math.round(rect.h)), Math.max(minH, vh - 56));
  const x = Math.min(Math.max(8, Math.round(rect.x)), Math.max(8, vw - w - 8));
  const y = Math.min(Math.max(48, Math.round(rect.y)), Math.max(48, vh - h - 8));
  return { ...rect, x, y, w, h };
}

export function clampAllFloating(layout: PanelLayout, vw: number, vh: number): PanelLayout {
  const keys = Object.keys(layout.floating) as PanelModuleId[];
  if (!keys.length) return layout;
  let changed = false;
  const floating: Partial<Record<PanelModuleId, FloatingRect>> = { ...layout.floating };
  for (const id of keys) {
    const cur = floating[id];
    if (!cur) continue;
    const next = clampFloatingRect(cur, vw, vh);
    if (next.x !== cur.x || next.y !== cur.y || next.w !== cur.w || next.h !== cur.h) {
      floating[id] = next;
      changed = true;
    }
  }
  return changed ? { ...layout, floating } : layout;
}

export function floatModule(
  layout: PanelLayout,
  id: PanelModuleId,
  at?: { x: number; y: number },
  viewport = { w: 1280, h: 800 },
): PanelLayout {
  const meta = MODULE_BY_ID[id];
  const prev = layout.lastFloating?.[id];
  const count = Object.keys(layout.floating).length;
  const raw: FloatingRect = {
    x: at ? at.x : prev ? prev.x : Math.max(24, viewport.w - 360 - meta.defaultFloating.w - count * 22),
    y: at ? at.y : prev ? prev.y : 72 + count * 28,
    w: prev ? prev.w : meta.defaultFloating.w,
    h: prev ? prev.h : meta.defaultFloating.h,
    z: 99,
  };
  const clamped = clampFloatingRect(raw, viewport.w, viewport.h);
  return {
    ...layout,
    openModules: layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
    floating: normalizeFloatingZ({ ...layout.floating, [id]: clamped }, id),
    lastFloating: { ...(layout.lastFloating ?? {}), [id]: clamped },
  };
}

/** Blender-style N-panel toggle: floats/closes the Transform module in the top-right corner of the stage without mutating the doc. */
export function toggleFloatingTransform(
  layout: PanelLayout,
  viewport = { w: 1280, h: 800 },
  rightInset = 300,
): PanelLayout {
  if (layout.floating.transform) {
    return toggleModule(layout, 'transform', viewport);
  }
  const meta = MODULE_BY_ID.transform;
  const inset = layout.panelSide === 'left' ? 0 : rightInset;
  const x = Math.max(24, viewport.w - inset - meta.defaultFloating.w - 16);
  const y = 56;
  const next = floatModule(layout, 'transform', { x, y }, viewport);
  return {
    ...next,
    enabledModules: next.enabledModules.includes('transform') ? next.enabledModules : [...next.enabledModules, 'transform'],
  };
}

export function dockModule(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const floating = { ...layout.floating };
  delete floating[id];
  const lastFloating = { ...(layout.lastFloating ?? {}) };
  delete lastFloating[id];
  return {
    ...layout,
    openModules: layout.openModules.includes(id) ? layout.openModules : [...layout.openModules, id],
    collapsedModules: layout.collapsedModules.filter((m) => m !== id),
    floating: normalizeFloatingZ(floating),
    lastFloating,
  };
}

export function dockAllModules(layout: PanelLayout): PanelLayout {
  return { ...layout, floating: {}, lastFloating: {} };
}

export function updateFloatingRect(
  layout: PanelLayout,
  id: PanelModuleId,
  patch: Partial<FloatingRect>,
  viewport = { w: 1280, h: 800 },
): PanelLayout {
  const cur = layout.floating[id];
  if (!cur) return layout;
  const isResize = (patch.w !== undefined || patch.h !== undefined) && patch.x === undefined && patch.y === undefined;
  const clamped = clampFloatingRect({ ...cur, ...patch }, viewport.w, viewport.h, isResize);
  return {
    ...layout,
    floating: { ...layout.floating, [id]: clamped },
    lastFloating: { ...(layout.lastFloating ?? {}), [id]: clamped },
  };
}

export function bringFloatingToFront(layout: PanelLayout, id: PanelModuleId): PanelLayout {
  const cur = layout.floating[id];
  if (!cur) return layout;
  const entries = (Object.entries(layout.floating) as Array<[PanelModuleId, FloatingRect | undefined]>)
    .filter((e): e is [PanelModuleId, FloatingRect] => Boolean(e[1]));
  const maxZ = entries.reduce((m, [, r]) => Math.max(m, r.z), 0);
  if (cur.z === maxZ && entries.filter(([, r]) => r.z === maxZ).length === 1 && maxZ <= entries.length) {
    return layout;
  }
  return {
    ...layout,
    floating: normalizeFloatingZ(layout.floating, id),
  };
}

export function setModuleHeight(layout: PanelLayout, id: PanelModuleId, height: number | null): PanelLayout {
  const heights = { ...layout.heights };
  if (height == null) delete heights[id];
  else heights[id] = Math.round(Math.min(640, Math.max(100, height)));
  return { ...layout, heights };
}

export function togglePanelSide(layout: PanelLayout): PanelLayout {
  return { ...layout, panelSide: layout.panelSide === 'right' ? 'left' : 'right' };
}

export function toggleRailSide(layout: PanelLayout): PanelLayout {
  return { ...layout, railSide: layout.railSide === 'inner' ? 'outer' : 'inner' };
}

export function toggleHoverPeek(layout: PanelLayout): PanelLayout {
  return { ...layout, hoverPeek: !layout.hoverPeek };
}

export function toggleFlushDock(layout: PanelLayout): PanelLayout {
  return { ...layout, flushDock: !layout.flushDock };
}

/**
 * Shared floating z-order across inspector floating modules and Designer's floating Conversation dialog.
 * Stays strictly in 41..52 so popovers (100), lightbox (60), external-cli (55), and tooltips (200) always stay above.
 */
const floatingOrder: string[] = [];
const floatingOrderListeners = new Set<() => void>();

export function bringFloatingSurface(id: string) {
  const idx = floatingOrder.indexOf(id);
  if (idx === floatingOrder.length - 1 && idx >= 0) return;
  if (idx >= 0) floatingOrder.splice(idx, 1);
  floatingOrder.push(id);
  floatingOrderListeners.forEach((fn) => fn());
}

export function subscribeFloatingOrder(cb: () => void) {
  floatingOrderListeners.add(cb);
  return () => { floatingOrderListeners.delete(cb); };
}

export function floatingSurfaceZ(id: string, fallback = 1): number {
  const idx = floatingOrder.indexOf(id);
  return 41 + (idx >= 0 ? Math.min(idx, 11) : Math.min(Math.max(0, fallback - 1), 11));
}
