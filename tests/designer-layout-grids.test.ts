import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/engine/design/doc';
import {
  addLayoutGrid, guidesFromBox, layoutGridBands, removeLayoutGrid, setDocGrid, setGuideColor,
} from '../src/engine/design/layoutGrid';

describe('Lote 7: Layout grids (columns/rows), per-doc grid, guide color, and guides from object', () => {
  it('computes column and row bands accurately with margin and gutter', () => {
    const page = { x: 100, y: 50, width: 1000, height: 600 };
    // 4 columns, margin 40, gutter 20 -> avail = 1000 - 80 - 60 = 860 -> colW = 215
    const cols = layoutGridBands({ id: 'c1', kind: 'columns', count: 4, margin: 40, gutter: 20 }, page);
    expect(cols).toHaveLength(4);
    expect(cols[0]).toEqual({ x: 140, y: 50, w: 215, h: 600 });
    expect(cols[3].x + cols[3].w).toBeCloseTo(1060, 5);

    // 3 rows, margin 30, gutter 15 -> avail = 600 - 60 - 30 = 510 -> rowH = 170
    const rows = layoutGridBands({ id: 'r1', kind: 'rows', count: 3, margin: 30, gutter: 15 }, page);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({ x: 100, y: 80, w: 1000, h: 170 });
    expect(rows[2].y + rows[2].h).toBeCloseTo(620, 5);
  });

  it('adds/removes layout grids, sets per-doc grid, guide color, and guides from object box', () => {
    let doc = createDoc('GridDoc', 1200, 800, '#ffffff');
    const added = addLayoutGrid(doc, { kind: 'columns', count: 12, gutter: 16, margin: 32 });
    doc = added.doc;
    expect(doc.layoutGrids).toHaveLength(1);

    doc = setDocGrid(doc, { visible: true, size: 24 });
    expect(doc.grid).toEqual({ visible: true, size: 24 });

    doc = setGuideColor(doc, '#ff00aa');
    expect(doc.guides?.color).toBe('#ff00aa');

    doc = guidesFromBox(doc, { x: 100, y: 200, w: 300, h: 150 }, { left: true, right: true, top: true, bottom: true, centerX: true });
    expect(doc.guides?.x).toEqual([100, 250, 400]);
    expect(doc.guides?.y).toEqual([200, 350]);
    expect(doc.guides?.color).toBe('#ff00aa');

    doc = removeLayoutGrid(doc, added.grid.id);
    expect(doc.layoutGrids).toBeUndefined();
  });
});
