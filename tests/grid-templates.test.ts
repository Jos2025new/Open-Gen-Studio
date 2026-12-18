import { describe, expect, it } from 'vitest';
import { applyGridSet, gridSetsOf, removeGridSet, saveGridSet } from '../src/engine/design/gridTemplates';
import { DEFAULT_LAYOUT_GRID_COLOR } from '../src/engine/design/layoutGrid';
import { createDoc } from '../src/engine/design/doc';

describe('gridTemplates', () => {
  it('filters grid templates by template === "grid" and versionId', () => {
    const lib = [
      { id: '1', name: 'Doc', kind: 'moodboard', template: true, versionId: 'v1' },
      { id: '2', name: 'Guides', kind: 'moodboard', template: 'guides', versionId: 'v2' },
      { id: '3', name: 'Grid', kind: 'moodboard', template: 'grid', versionId: 'v3' },
      { id: '4', name: 'NoVer', kind: 'moodboard', template: 'grid' },
    ] as unknown as Parameters<typeof gridSetsOf>[0];
    expect(gridSetsOf(lib).map((s) => s.id)).toEqual(['3']);
  });

  it('rejects saveGridSet when name is empty or doc has no grids', async () => {
    const doc = createDoc('Blank', 800, 600);
    expect(await saveGridSet('s1', doc, '   ')).toBe(false);
    expect(await saveGridSet('s1', doc, 'My Grid')).toBe(false);
    const withGrid = { ...doc, layoutGrids: [{ id: 'g1', kind: 'columns' as const, count: 3, gutter: 24, margin: 48, color: DEFAULT_LAYOUT_GRID_COLOR }] };
    expect(await saveGridSet('s1', withGrid, '')).toBe(false);
  });

  it('returns false when applyGridSet / no-op removeGridSet target does not exist', async () => {
    expect(await applyGridSet('s1', 'd1', 'missing')).toBe(false);
    await expect(removeGridSet('missing')).resolves.toBeUndefined();
  });
});
