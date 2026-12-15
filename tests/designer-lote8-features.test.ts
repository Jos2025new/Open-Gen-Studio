import { describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { clearPlaceholder, fillTextPlaceholder, listPlaceholders, markPlaceholder } from '../src/engine/design/placeholders';
import { clearLayerFadeMask, FADE_MASK_PRESETS, setLayerFadeMask } from '../src/engine/design/gradientMask';
import {
  createLiveBoolean, expandLiveBoolean, releaseLiveBoolean, setLiveBooleanOp, updateLiveBooleanSource,
} from '../src/engine/design/liveBoolean';

describe('Lote 8: Template Placeholders, Gradient Fade Masks, and Live Booleans', () => {
  it('marks, lists, fills, and clears template placeholders', () => {
    let doc = createDoc('Template', 1080, 1080, '#ffffff');
    const v = newVectorLayer('Slots', [
      { type: 'rect', x: 40, y: 40, w: 400, h: 300, fill: '#e5e7eb', stroke: null, strokeWidth: 0, radius: 8 },
      { type: 'rect', x: 40, y: 380, w: 400, h: 80, fill: '#f3f4f6', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    doc.layers = [v];

    doc = markPlaceholder(doc, v.id, v.shapes[0].id, 'image', 'Hero Photo', 'cover');
    doc = markPlaceholder(doc, v.id, v.shapes[1].id, 'text', 'Headline');
    expect(listPlaceholders(doc)).toEqual([
      { layerId: v.id, shapeId: v.shapes[0].id, kind: 'image', label: 'Hero Photo' },
      { layerId: v.id, shapeId: v.shapes[1].id, kind: 'text', label: 'Headline' },
    ]);

    // Fill text placeholder -> replaces slot with a TextLayer at its bounds
    doc = fillTextPlaceholder(doc, v.id, v.shapes[1].id, 'Big Sale!');
    expect(doc.layers).toHaveLength(2);
    expect(doc.layers[1].type === 'text' && doc.layers[1].text).toBe('Big Sale!');
    expect(listPlaceholders(doc)).toHaveLength(1);

    // Clear image placeholder metadata without deleting the shape
    doc = clearPlaceholder(doc, v.id, v.shapes[0].id);
    expect(listPlaceholders(doc)).toHaveLength(0);
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes).toHaveLength(1);
  });

  it('sets and clears layer gradient fade masks', () => {
    let doc = createDoc('Poster', 800, 600, '#ffffff');
    const v = newVectorLayer('Hero', [{ type: 'rect', x: 0, y: 0, w: 400, h: 400, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 }]);
    doc.layers = [v];

    doc = setLayerFadeMask(doc, v.id, FADE_MASK_PRESETS.bottom);
    expect(doc.layers[0].fadeMask).toEqual(FADE_MASK_PRESETS.bottom);

    doc = clearLayerFadeMask(doc, v.id);
    expect(doc.layers[0].fadeMask).toBeUndefined();
  });

  it('creates, live-edits, switches op, expands, and releases non-destructive live booleans', () => {
    const v = newVectorLayer('Shapes', [
      { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#ef4444', stroke: null, strokeWidth: 0, radius: 0 },
      { type: 'rect', x: 50, y: 0, w: 100, h: 100, fill: '#3b82f6', stroke: null, strokeWidth: 0, radius: 0 },
    ]);

    const live = createLiveBoolean('union', v.shapes);
    expect(typeof live).not.toBe('string');
    if (typeof live === 'string') return;
    expect(live.liveBoolean?.op).toBe('union');
    expect(live.liveBoolean?.sources).toHaveLength(2);
    expect(live.w).toBeCloseTo(150, 0);

    // Move second source right by +30 px -> union width grows from 150 to 180!
    const moved = updateLiveBooleanSource(live, v.shapes[1].id, { x: 80 });
    expect(typeof moved).not.toBe('string');
    if (typeof moved === 'string') return;
    expect(moved.w).toBeCloseTo(180, 0);

    // Switch live op to 'subtract' -> width shrinks to 80
    const sub = setLiveBooleanOp(moved, 'subtract');
    expect(typeof sub).not.toBe('string');
    if (typeof sub === 'string') return;
    expect(sub.liveBoolean?.op).toBe('subtract');
    expect(sub.w).toBeCloseTo(80, 0);

    // Release returns the 2 editable source shapes intact (with the updated x=80)
    const released = releaseLiveBoolean(sub);
    expect(released).toHaveLength(2);
    expect(released[1].x).toBe(80);

    // Expand bakes the final path and drops liveBoolean
    const expanded = expandLiveBoolean(sub);
    expect(expanded.liveBoolean).toBeUndefined();
    expect(expanded.w).toBeCloseTo(80, 0);
  });
});
