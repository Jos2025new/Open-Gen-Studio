import { useCallback, useEffect, useState } from 'react';

export type SidebarItemId =
  | 'studio'
  | 'create'
  | 'library'
  | 'projects'
  | 'canvas'
  | 'designer'
  | 'omni'
  | 'designs'
  | 'brand-library';

export const ALL_SIDEBAR_IDS: readonly SidebarItemId[] = [
  'studio',
  'create',
  'library',
  'projects',
  'canvas',
  'designer',
  'omni',
  'designs',
  'brand-library',
] as const;

export const ESSENTIAL_SIDEBAR_IDS: readonly SidebarItemId[] = ['studio'] as const;

export const SIDEBAR_LAYOUT_KEY = 'ogs:sidebar-layout-v1';
export const SIDEBAR_LAYOUT_EVENT = 'ogs:sidebar-layout-sync';

export interface SidebarLayout {
  order: SidebarItemId[];
  hidden: SidebarItemId[];
}

export const DEFAULT_SIDEBAR_LAYOUT: SidebarLayout = {
  order: [...ALL_SIDEBAR_IDS],
  hidden: [],
};

const VALID_IDS = new Set<string>(ALL_SIDEBAR_IDS);
const ESSENTIAL_SET = new Set<string>(ESSENTIAL_SIDEBAR_IDS);

function isSidebarItemId(id: unknown): id is SidebarItemId {
  return typeof id === 'string' && VALID_IDS.has(id);
}

/** Normalizes any partial or corrupted sidebar layout payload into a valid SidebarLayout. */
export function normalizeSidebarLayout(raw: unknown): SidebarLayout {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const rawOrder = Array.isArray(obj?.order) ? obj.order : [];
  const rawHidden = Array.isArray(obj?.hidden) ? obj.hidden : [];

  const order: SidebarItemId[] = [];
  const seenOrder = new Set<SidebarItemId>();
  for (const item of rawOrder) {
    if (isSidebarItemId(item) && !seenOrder.has(item)) {
      seenOrder.add(item);
      order.push(item);
    }
  }
  for (const item of ALL_SIDEBAR_IDS) {
    if (!seenOrder.has(item)) {
      seenOrder.add(item);
      order.push(item);
    }
  }

  const hidden: SidebarItemId[] = [];
  const seenHidden = new Set<SidebarItemId>();
  for (const item of rawHidden) {
    if (isSidebarItemId(item) && !ESSENTIAL_SET.has(item) && !seenHidden.has(item)) {
      seenHidden.add(item);
      hidden.push(item);
    }
  }

  return { order, hidden };
}

/** Reads the persisted sidebar layout from localStorage, falling back to DEFAULT_SIDEBAR_LAYOUT. */
export function readSidebarLayout(): SidebarLayout {
  try {
    if (typeof localStorage === 'undefined') return resetSidebarLayout();
    const raw = localStorage.getItem(SIDEBAR_LAYOUT_KEY);
    if (!raw) return resetSidebarLayout();
    return normalizeSidebarLayout(JSON.parse(raw));
  } catch {
    return resetSidebarLayout();
  }
}

/** Persists a normalized sidebar layout to localStorage and notifies mounted listeners. */
export function writeSidebarLayout(layout: SidebarLayout): SidebarLayout {
  const next = normalizeSidebarLayout(layout);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SIDEBAR_LAYOUT_KEY, JSON.stringify(next));
    }
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SIDEBAR_LAYOUT_EVENT, { detail: next }));
    }
  } catch {
    // Ignore storage quota or SSR errors.
  }
  return next;
}

/** Pure reorder action moving `fromId` to the position of `toId`. */
export function reorderSidebarItem(
  layout: SidebarLayout,
  fromId: SidebarItemId,
  toId: SidebarItemId,
): SidebarLayout {
  const norm = normalizeSidebarLayout(layout);
  if (fromId === toId || !VALID_IDS.has(fromId) || !VALID_IDS.has(toId)) return norm;
  const order = [...norm.order];
  const fromIdx = order.indexOf(fromId);
  const toIdx = order.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return norm;
  order.splice(fromIdx, 1);
  order.splice(toIdx, 0, fromId);
  return { order, hidden: [...norm.hidden] };
}

/** Pure visibility toggle; essential items cannot be hidden. */
export function toggleSidebarItem(layout: SidebarLayout, id: SidebarItemId): SidebarLayout {
  const norm = normalizeSidebarLayout(layout);
  if (!VALID_IDS.has(id) || ESSENTIAL_SET.has(id)) return norm;
  const hiddenSet = new Set(norm.hidden);
  if (hiddenSet.has(id)) hiddenSet.delete(id);
  else hiddenSet.add(id);
  return {
    order: [...norm.order],
    hidden: ALL_SIDEBAR_IDS.filter((item) => hiddenSet.has(item)),
  };
}

/** Pure reset returning a fresh default SidebarLayout. */
export function resetSidebarLayout(): SidebarLayout {
  return {
    order: [...ALL_SIDEBAR_IDS],
    hidden: [],
  };
}

/** Subscribes a React component to the persisted sidebar layout. */
export function useSidebarLayout(): [SidebarLayout, (next: SidebarLayout) => void] {
  const [layout, setLayout] = useState<SidebarLayout>(readSidebarLayout);

  useEffect(() => {
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<SidebarLayout>).detail;
      setLayout(detail ? normalizeSidebarLayout(detail) : readSidebarLayout());
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === null || ev.key === SIDEBAR_LAYOUT_KEY) {
        setLayout(readSidebarLayout());
      }
    };
    window.addEventListener(SIDEBAR_LAYOUT_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SIDEBAR_LAYOUT_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((next: SidebarLayout) => {
    const saved = writeSidebarLayout(next);
    setLayout(saved);
  }, []);

  return [layout, update];
}
