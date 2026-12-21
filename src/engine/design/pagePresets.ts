import { MAX_SIDE } from './canvasSize';
import type { PageUnit } from './pageUnits';

/* Shared document & page preset catalog with localStorage-backed Recent history. */

export type PresetCategory = 'recent' | 'print' | 'web' | 'mobile';

export interface DocPreset {
  id: string;
  category: Exclude<PresetCategory, 'recent'>;
  label: string;
  width: number;
  height: number;
  dpi?: number;
  unit?: PageUnit;
}

export interface RecentDocPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  dpi?: number;
  unit?: PageUnit;
}

export const RECENT_DOC_PRESETS_KEY = 'ogs:recent-doc-presets';
const MAX_RECENT_PRESETS = 8;

export const PRESET_CATEGORIES: ReadonlyArray<{ id: PresetCategory; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'print', label: 'Print' },
  { id: 'web', label: 'Web' },
  { id: 'mobile', label: 'Mobile' },
];

export const PAGE_PRESETS: readonly DocPreset[] = [
  // Print
  { id: 'a4-portrait', category: 'print', label: 'A4 Portrait', width: 2480, height: 3508, dpi: 300, unit: 'mm' },
  { id: 'a4-landscape', category: 'print', label: 'A4 Landscape', width: 3508, height: 2480, dpi: 300, unit: 'mm' },
  { id: 'a5-portrait', category: 'print', label: 'A5 Portrait', width: 1748, height: 2480, dpi: 300, unit: 'mm' },
  { id: 'us-letter', category: 'print', label: 'US Letter', width: 2550, height: 3300, dpi: 300, unit: 'in' },
  { id: 'poster-2-3', category: 'print', label: 'Poster 2:3', width: 1200, height: 1800, dpi: 300, unit: 'px' },
  { id: 'business-card', category: 'print', label: 'Business Card', width: 1050, height: 600, dpi: 300, unit: 'in' },
  // Web
  { id: 'desktop-16-9', category: 'web', label: 'Desktop 16:9', width: 1920, height: 1080, dpi: 72, unit: 'px' },
  { id: 'hd-720p', category: 'web', label: 'HD 720p', width: 1280, height: 720, dpi: 72, unit: 'px' },
  { id: 'square-1-1', category: 'web', label: 'Square 1:1', width: 1080, height: 1080, dpi: 72, unit: 'px' },
  { id: 'slide-4-3', category: 'web', label: 'Slide 4:3', width: 1600, height: 1200, dpi: 72, unit: 'px' },
  { id: 'banner-3-1', category: 'web', label: 'Banner 3:1', width: 1500, height: 500, dpi: 72, unit: 'px' },
  { id: 'opengraph', category: 'web', label: 'OpenGraph', width: 1200, height: 630, dpi: 72, unit: 'px' },
  // Mobile
  { id: 'story-reel-9-16', category: 'mobile', label: 'Story / Reel 9:16', width: 1080, height: 1920, dpi: 72, unit: 'px' },
  { id: 'portrait-4-5', category: 'mobile', label: 'Portrait 4:5', width: 1080, height: 1350, dpi: 72, unit: 'px' },
  { id: 'iphone-screen', category: 'mobile', label: 'iPhone Screen', width: 1170, height: 2532, dpi: 72, unit: 'px' },
  { id: 'android-screen', category: 'mobile', label: 'Android Screen', width: 1080, height: 2400, dpi: 72, unit: 'px' },
  { id: 'tablet-3-4', category: 'mobile', label: 'Tablet 3:4', width: 1536, height: 2048, dpi: 72, unit: 'px' },
];

const DEFAULT_RECENT_IDS = [
  'square-1-1',
  'desktop-16-9',
  'story-reel-9-16',
  'portrait-4-5',
  'a4-portrait',
  'poster-2-3',
] as const;

function defaultRecentPresets(): RecentDocPreset[] {
  return DEFAULT_RECENT_IDS
    .map((id) => PAGE_PRESETS.find((p) => p.id === id))
    .filter((p): p is DocPreset => Boolean(p))
    .map(({ id, label, width, height, dpi, unit }) => ({ id, label, width, height, dpi, unit }));
}

function isValidUnit(u: unknown): u is PageUnit {
  return u === 'px' || u === 'mm' || u === 'in';
}

function normalizeRecentEntry(raw: unknown): RecentDocPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.width !== 'number' || !Number.isFinite(r.width) || r.width <= 0) return null;
  if (typeof r.height !== 'number' || !Number.isFinite(r.height) || r.height <= 0) return null;
  const width = Math.min(MAX_SIDE, Math.max(1, Math.round(r.width)));
  const height = Math.min(MAX_SIDE, Math.max(1, Math.round(r.height)));
  const label = typeof r.label === 'string' ? r.label.trim() : '';
  if (!label) return null;
  const dpi = typeof r.dpi === 'number' && Number.isFinite(r.dpi) && r.dpi > 0
    ? Math.min(2400, Math.max(1, Math.round(r.dpi)))
    : undefined;
  const unit = isValidUnit(r.unit) ? r.unit : undefined;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `${width}x${height}:${label.toLowerCase()}`;
  return { id, label, width, height, ...(dpi ? { dpi } : {}), ...(unit ? { unit } : {}) };
}

function readStoredRecent(): RecentDocPreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(RECENT_DOC_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeRecentEntry)
      .filter((x): x is RecentDocPreset => Boolean(x))
      .slice(0, MAX_RECENT_PRESETS);
  } catch {
    return [];
  }
}

/** Returns recent presets from localStorage (max 8), or curated defaults when empty. */
export function readRecentPresets(): RecentDocPreset[] {
  const stored = readStoredRecent();
  return stored.length > 0 ? stored : defaultRecentPresets();
}

/** Records a used preset or custom size at the front of the Recent list (max 8 entries). */
export function recordRecentPreset(entry: {
  label: string;
  width: number;
  height: number;
  dpi?: number;
  unit?: PageUnit;
}): RecentDocPreset[] {
  if (!Number.isFinite(entry.width) || entry.width <= 0 || !Number.isFinite(entry.height) || entry.height <= 0) {
    return readRecentPresets();
  }
  const width = Math.min(MAX_SIDE, Math.max(1, Math.round(entry.width)));
  const height = Math.min(MAX_SIDE, Math.max(1, Math.round(entry.height)));
  const label = entry.label.trim() || `${width}×${height}`;
  const dpi = entry.dpi && Number.isFinite(entry.dpi) && entry.dpi > 0
    ? Math.min(2400, Math.max(1, Math.round(entry.dpi)))
    : undefined;
  const unit = entry.unit && isValidUnit(entry.unit) ? entry.unit : undefined;
  const nextItem: RecentDocPreset = {
    id: `${width}x${height}:${label.toLowerCase()}`,
    label,
    width,
    height,
    ...(dpi ? { dpi } : {}),
    ...(unit ? { unit } : {}),
  };
  const existing = readStoredRecent();
  const deduped = existing.filter(
    (item) => !(item.width === width && item.height === height && item.label.toLowerCase() === label.toLowerCase()),
  );
  const next = [nextItem, ...deduped].slice(0, MAX_RECENT_PRESETS);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_DOC_PRESETS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota or private mode restrictions
  }
  return next;
}

/** Returns presets belonging to a category (`recent` reads localStorage with curated fallback). */
export function presetsByCategory(category: PresetCategory): RecentDocPreset[] {
  if (category === 'recent') return readRecentPresets();
  return PAGE_PRESETS
    .filter((p) => p.category === category)
    .map(({ id, label, width, height, dpi, unit }) => ({ id, label, width, height, dpi, unit }));
}
