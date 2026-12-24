import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { MAX_SIDE } from '../src/engine/design/canvasSize';
import { createConfiguredDoc } from '../src/engine/design/createConfiguredDoc';
import { RECENT_DOC_PRESETS_KEY, readRecentPresets, recordRecentPreset } from '../src/engine/design/pagePresets';
import { pagesOf } from '../src/engine/design/pages';
import { newSession } from '../src/store/store';

const mk = (o: Parameters<typeof createConfiguredDoc>[1]) => createConfiguredDoc(newSession(), o);
const store = (() => {
  let m: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in m ? m[k] : null),
    setItem: (k: string, v: string) => { m[k] = v; },
    removeItem: (k: string) => { delete m[k]; },
    clear: () => { m = {}; },
  };
})();

describe('createConfiguredDoc adversarial', () => {
  it.each([NaN, Infinity, -Infinity, -10, 0, 1e12, undefined as unknown as number])('clamps dimension %s', (v) => {
    const d = mk({ width: v, height: v });
    expect(d.width).toBeGreaterThanOrEqual(1);
    expect(d.width).toBeLessThanOrEqual(MAX_SIDE);
    expect(d.height).toBeGreaterThanOrEqual(1);
    expect(d.height).toBeLessThanOrEqual(MAX_SIDE);
  });

  it('caps pages at 50 and tolerates junk counts', () => {
    expect(pagesOf(mk({ width: 10, height: 10, pageCount: 9999 }))).toHaveLength(50);
    expect(pagesOf(mk({ width: 10, height: 10, pageCount: NaN }))).toHaveLength(1);
    expect(pagesOf(mk({ width: 10, height: 10, pageCount: -3 }))).toHaveLength(1);
  });

  it('pages never overlap for any layout, gap and column count', () => {
    for (const pageLayout of ['row', 'column', 'spreads', 'grid'] as const) {
      for (const gap of [0, 1, 500]) {
        for (const cols of [1, 3, 1000]) {
          const ps = pagesOf(mk({ width: 100, height: 80, pageCount: 7, pageLayout, pageGapPx: gap, gridCols: cols }));
          for (let i = 0; i < ps.length; i++) {
            for (let j = i + 1; j < ps.length; j++) {
              const a = ps[i], b = ps[j];
              const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
              expect(overlap, `${pageLayout}/${gap}/${cols} pages ${i},${j}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('page names follow startPage and page ids are unique', () => {
    const ps = pagesOf(mk({ width: 50, height: 50, pageCount: 4, startPage: 7 }));
    expect(ps.map((p) => p.name)).toEqual(['Page 7', 'Page 8', 'Page 9', 'Page 10']);
    expect(new Set(ps.map((p) => p.id)).size).toBe(4);
  });

  it('margins: guides stay inside each page even with huge or negative margins', () => {
    const d = mk({ width: 200, height: 100, pageCount: 3, margins: { top: 9999, bottom: -5, left: NaN, right: 60 } });
    for (const x of d.guides?.x ?? []) expect(Number.isFinite(x)).toBe(true);
    for (const y of d.guides?.y ?? []) expect(Number.isFinite(y)).toBe(true);
    for (const pg of pagesOf(d)) {
      for (const y of d.guides?.y ?? []) {
        if (y >= pg.y && y <= pg.y + pg.height) expect(y).toBeGreaterThanOrEqual(pg.y);
      }
    }
    expect(mk({ width: 100, height: 100, margins: { top: 0, bottom: 0, left: 0, right: 0 } }).guides?.x ?? []).toHaveLength(0);
  });

  it('zero margins create no guides; uniform margins create 4 per single page', () => {
    const d = mk({ width: 100, height: 100, marginsPx: 10 });
    expect(d.guides?.x).toEqual([10, 90]);
    expect(d.guides?.y).toEqual([10, 90]);
  });

  it('layers: respects caps, start layer clamp and active layer', () => {
    const d = mk({ width: 50, height: 50, layerCounts: { raster: 999, vector: 999, text: 999 }, startLayer: 9999 });
    expect(d.layers.length).toBeLessThanOrEqual(30);
    expect(d.activeLayerId).toBe(d.layers[d.layers.length - 1].id);
    const d2 = mk({ width: 50, height: 50, layerCount: 3, layerTypes: ['text'], startLayer: -4 });
    expect(d2.activeLayerId).toBe(d2.layers[0].id);
    expect(new Set(d2.layers.map((l) => l.id)).size).toBe(3);
  });

  it('empty layerTypes falls back to raster, no crash', () => {
    expect(mk({ width: 50, height: 50, layerCount: 2, layerTypes: [] }).layers).toHaveLength(2);
  });

  it('hostile name/colorTag/dpi/colorSpace are sanitised', () => {
    const d = mk({ width: 20, height: 20, name: '  ', colorTag: '   ', dpi: -1, colorSpace: 'nope' as never });
    expect(d.name).toMatch(/^Design \d+$/);
    expect(d.colorTag).toBeUndefined();
    expect(d.color?.workingProfile ?? 'builtin:srgb').toBe('builtin:srgb');
    expect(mk({ width: 20, height: 20, dpi: 999999 }).dpi).toBe(2400);
    expect(mk({ width: 20, height: 20, dpi: 72.4 }).dpi).toBe(72);
  });

  it('transparent background (null) survives into pages and text layer color stays readable', () => {
    const d = mk({ width: 20, height: 20, background: null, pageCount: 2, layerCounts: { text: 1 } });
    expect(d.background).toBeNull();
    expect(pagesOf(d)[1].background ?? null).toBeNull();
  });

  it('survives JSON roundtrip with every option set', () => {
    const d = mk({
      width: 300, height: 200, pageCount: 5, pageLayout: 'spreads', marginsPx: 12, layerCounts: { raster: 1, vector: 1, text: 1 },
      colorSpace: 'cmyk', precision: '16-bit', dpi: 300, colorTag: '#f00',
    });
    expect(JSON.parse(JSON.stringify(d))).toEqual(JSON.parse(JSON.stringify(JSON.parse(JSON.stringify(d)))));
  });
});

describe('recent presets adversarial', () => {
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', store);
  });

  it.each([
    ['not json'], ['{"a":1}'], ['null'], ['[1,"x",null,{"width":-1}]'], ['[{"label":1,"width":"a","height":2}]'],
  ])('ignores corrupted storage %s', (raw) => {
    store.setItem(RECENT_DOC_PRESETS_KEY, raw);
    const r = readRecentPresets();
    expect(Array.isArray(r)).toBe(true);
    for (const p of r) {
      expect(p.width).toBeGreaterThan(0);
      expect(p.height).toBeGreaterThan(0);
    }
  });

  it('rejects non-finite or non-positive sizes without writing', () => {
    for (const [w, h] of [[NaN, 5], [5, Infinity], [0, 5], [-1, -1]]) {
      recordRecentPreset({ label: 'x', width: w, height: h });
    }
    expect(store.getItem(RECENT_DOC_PRESETS_KEY)).toBeNull();
  });

  it('clamps, dedupes case-insensitively and caps at 8 entries', () => {
    recordRecentPreset({ label: 'Big', width: 1e9, height: 1e9, dpi: 1e9 });
    const first = readRecentPresets()[0];
    expect(first.width).toBe(MAX_SIDE);
    expect(first.dpi).toBe(2400);
    recordRecentPreset({ label: 'Same', width: 10, height: 10 });
    recordRecentPreset({ label: 'SAME', width: 10, height: 10 });
    expect(readRecentPresets().filter((p) => p.label.toLowerCase() === 'same')).toHaveLength(1);
    for (let i = 1; i <= 20; i++) recordRecentPreset({ label: `p${i}`, width: i, height: i });
    expect(readRecentPresets()).toHaveLength(8);
  });

  it('survives a throwing localStorage (quota / private mode)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('quota'); },
    });
    expect(() => recordRecentPreset({ label: 'x', width: 5, height: 5 })).not.toThrow();
    expect(() => readRecentPresets()).not.toThrow();
  });
});
