import { useSyncExternalStore } from 'react';

export type ToolboxScale = 'sm' | 'md' | 'lg';
export type CoreSlotId = 'edit' | 'elements' | 'tools' | 'settings' | 'text';

export const DEFAULT_CORE_ORDER: readonly CoreSlotId[] = ['edit', 'elements', 'tools', 'settings', 'text'];

export interface ToolboxPrefs {
  pinned: string[];
  order: CoreSlotId[];
  scale: ToolboxScale;
  showEye: boolean;
}

const KEY = 'ogs:toolbox-prefs';
const EVENT = 'ogs:toolbox-prefs-change';

const DEFAULT_PREFS: ToolboxPrefs = {
  pinned: [],
  order: [...DEFAULT_CORE_ORDER],
  scale: 'md',
  showEye: true,
};

let cached: ToolboxPrefs | null = null;

function normalizeOrder(raw: unknown): CoreSlotId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_CORE_ORDER];
  const valid = raw.filter((id): id is CoreSlotId =>
    typeof id === 'string' && (DEFAULT_CORE_ORDER as readonly string[]).includes(id),
  );
  const seen = new Set<CoreSlotId>();
  const out: CoreSlotId[] = [];
  for (const id of valid) {
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  for (const id of DEFAULT_CORE_ORDER) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

function read(): ToolboxPrefs {
  if (cached) return cached;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) { cached = DEFAULT_PREFS; return cached; }
    const parsed = JSON.parse(raw) as Partial<ToolboxPrefs>;
    const pinned = Array.isArray(parsed.pinned)
      ? [...new Set(parsed.pinned.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(0, 12)
      : [];
    const scale: ToolboxScale = parsed.scale === 'sm' || parsed.scale === 'lg' ? parsed.scale : 'md';
    const showEye = typeof parsed.showEye === 'boolean' ? parsed.showEye : true;
    cached = { pinned, order: normalizeOrder(parsed.order), scale, showEye };
    return cached;
  } catch {
    cached = DEFAULT_PREFS;
    return cached;
  }
}

function write(next: ToolboxPrefs): void {
  cached = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

export function useToolboxPrefs(): ToolboxPrefs {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined') return () => undefined;
      window.addEventListener(EVENT, cb);
      return () => window.removeEventListener(EVENT, cb);
    },
    read,
    () => DEFAULT_PREFS,
  );
}

export function togglePinnedTool(variantId: string): void {
  const cur = read();
  const has = cur.pinned.includes(variantId);
  const pinned = has ? cur.pinned.filter((id) => id !== variantId) : [...cur.pinned, variantId].slice(0, 12);
  write({ ...cur, pinned });
}

export function moveToolboxSlot(id: CoreSlotId, dir: -1 | 1): void {
  const cur = read();
  const idx = cur.order.indexOf(id);
  const nextIdx = idx + dir;
  if (idx < 0 || nextIdx < 0 || nextIdx >= cur.order.length) return;
  reorderToolboxSlot(idx, nextIdx);
}

export function reorderToolboxSlot(fromIdx: number, toIdx: number): void {
  const cur = read();
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= cur.order.length || toIdx >= cur.order.length) return;
  const order = [...cur.order];
  const [item] = order.splice(fromIdx, 1);
  order.splice(toIdx, 0, item);
  write({ ...cur, order });
}

export function setToolboxScale(scale: ToolboxScale): void {
  const cur = read();
  if (cur.scale === scale) return;
  write({ ...cur, scale });
}

export function setToolboxShowEye(showEye: boolean): void {
  const cur = read();
  if (cur.showEye === showEye) return;
  write({ ...cur, showEye });
}

export function resetToolboxPrefs(): void {
  write({ pinned: [], order: [...DEFAULT_CORE_ORDER], scale: 'md', showEye: true });
}
