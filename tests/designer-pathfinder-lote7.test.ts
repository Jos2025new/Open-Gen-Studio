import { describe, expect, it } from 'vitest';
import { newVectorLayer } from '../src/engine/design/doc';
import { booleanShapes, divideObjectsBelow } from '../src/engine/design/shapeBoolean';
import { clipPathOf, clipShapes, invertClips, releaseClips } from '../src/engine/design/clipGeometry';

function makeOverlappingLayer() {
  return newVectorLayer('Shapes', [
    { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#ef4444', stroke: null, strokeWidth: 0, radius: 0 },
    { type: 'rect', x: 50, y: 0, w: 100, h: 100, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 },
  ]);
}

describe('Lote 7: Pathfinder extra ops, divideObjectsBelow, and inverseMask', () => {
  it('supports trim, minusBack, crop, and outline', () => {
    const layer = makeOverlappingLayer();

    const trimmed = booleanShapes('trim', layer.shapes);
    expect(typeof trimmed).not.toBe('string');
    if (typeof trimmed !== 'string') {
      expect(trimmed.shapes).toHaveLength(2);
      expect(trimmed.shapes[0].fill).toBe('#ef4444');
      expect(trimmed.shapes[1].fill).toBe('#3b82f6');
      expect(trimmed.shapes[0].w).toBeCloseTo(50, 0);
    }

    const minusBack = booleanShapes('minusBack', layer.shapes);
    expect(typeof minusBack).not.toBe('string');
    if (typeof minusBack !== 'string') {
      expect(minusBack.shapes).toHaveLength(1);
      expect(minusBack.shapes[0].fill).toBe('#3b82f6');
      expect(minusBack.shapes[0].x).toBeCloseTo(100, 0);
      expect(minusBack.shapes[0].w).toBeCloseTo(50, 0);
    }

    const cropped = booleanShapes('crop', layer.shapes);
    expect(typeof cropped).not.toBe('string');
    if (typeof cropped !== 'string') {
      expect(cropped.shapes).toHaveLength(1);
      expect(cropped.shapes[0].fill).toBe('#ef4444');
      expect(cropped.shapes[0].x).toBeCloseTo(50, 0);
      expect(cropped.shapes[0].w).toBeCloseTo(50, 0);
    }

    const outlined = booleanShapes('outline', layer.shapes);
    expect(typeof outlined).not.toBe('string');
    if (typeof outlined !== 'string') {
      expect(outlined.shapes.length).toBeGreaterThanOrEqual(2);
      for (const s of outlined.shapes) {
        expect(s.fill).toBeNull();
        expect(s.stroke).toBeTruthy();
        expect(s.strokeWidth).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('supports divideObjectsBelow (cuts all overlapping shapes underneath and removes cutter)', () => {
    const layer = newVectorLayer('Below', [
      { type: 'rect', x: 0, y: 0, w: 200, h: 100, fill: '#22c55e', stroke: null, strokeWidth: 0, radius: 0 },
      { type: 'rect', x: 50, y: 20, w: 60, h: 60, fill: '#f59e0b', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    const res = divideObjectsBelow(layer.shapes, layer.shapes[1].id);
    expect(typeof res).not.toBe('string');
    if (typeof res !== 'string') {
      // Original bottom shape split into outside + inside pieces; cutter removed
      expect(res.shapes).toHaveLength(2);
      expect(res.createdIds).toHaveLength(2);
      expect(res.shapes.every((s) => s.fill === '#22c55e')).toBe(true);
    }
  });

  it('supports inverse clipping masks (even-odd outer frame + clip outline) and clean release', () => {
    const layer = makeOverlappingLayer();
    const clipped = clipShapes(layer, layer.shapes.map((s) => s.id), 'top');
    expect(typeof clipped).not.toBe('string');
    if (typeof clipped === 'string') return;
    const clippedLayer = { ...layer, shapes: clipped.shapes };

    const inv = invertClips(clippedLayer, clipped.picked);
    expect(typeof inv).not.toBe('string');
    if (typeof inv === 'string') return;
    const clipShape = inv.shapes.find((s) => s.isClip)!;
    expect(clipShape.clipInverted).toBe(true);

    const path = clipPathOf(clipShape);
    expect(path.rule).toBe('evenodd');
    expect(path.d).toContain('M-100000 -100000H100000V100000H-100000Z');

    // Release clears clipInverted as well
    const rel = releaseClips({ ...clippedLayer, shapes: inv.shapes }, [clipShape.id]);
    expect(typeof rel).not.toBe('string');
    if (typeof rel !== 'string') {
      expect(rel.shapes.every((s) => !s.isClip && !s.clipInverted)).toBe(true);
    }
  });
});
