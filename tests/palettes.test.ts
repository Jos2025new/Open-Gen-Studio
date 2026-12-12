import { beforeEach, describe, expect, it } from 'vitest';
import { resetStore } from './library-kits-final-fixtures';
import { addTextLayer, addVectorLayer, getDoc, newBlankDoc, undoDoc } from '../src/engine/design/actions';
import {
  BUILTIN_PALETTES, activePalette, applyPaletteToDocument, extractFromDocument, extractPalette, nearest, quantize, remapPixels,
  removePalette, savePalette, setActivePalette,
} from '../src/engine/design/palettes';
import type { ShapeSpec } from '../src/engine/shapeSpec';
import type { TextLayer, VectorLayer } from '../src/engine/types';

const rect = (fill: string | null, stroke: string | null): ShapeSpec => ({ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill, stroke, strokeWidth: 1, radius: 0 });

describe('palettes', () => {
  let sid: string;
  beforeEach(() => { sid = resetStore().id; });

  it('ships six built-in sets of hex colors', () => {
    expect(BUILTIN_PALETTES).toHaveLength(6);
    for (const p of BUILTIN_PALETTES) expect(p.colors.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
  });

  it('median cut finds the dominant colors of an image', () => {
    const px = new Uint8ClampedArray(4 * 100);
    for (let i = 0; i < 100; i++) px.set(i < 60 ? [250, 10, 10, 255] : i < 90 ? [10, 10, 250, 255] : [0, 0, 0, 0], i * 4);
    const out = extractPalette(px, 4);
    expect(out[0]).toBe('#fa0a0a');
    expect(out).toContain('#0a0afa');
    expect(out).toHaveLength(2);   // transparent pixels are ignored; identical colors never split
    expect(quantize([], 8)).toEqual([]);
  });

  it('nearest picks the closest color and remapPixels recolors in place keeping alpha', () => {
    expect(nearest('#fe0505', ['#000000', '#ff0000', '#0000ff'])).toBe('#ff0000');
    const d = new Uint8ClampedArray([10, 10, 240, 255, 200, 0, 0, 128, 5, 5, 5, 0]);
    expect(remapPixels(d, ['#ff0000', '#0000ff'])).toBe(2);
    expect([...d]).toEqual([0, 0, 255, 255, 255, 0, 0, 128, 5, 5, 5, 0]);
  });

  it('applies a palette to the document in one undo step and reads its colors back', () => {
    const doc = newBlankDoc(sid, { label: 'P', width: 100, height: 100 });
    addVectorLayer(sid, doc.id, [rect('#fe1010', null), rect('#1020f0', '#101010')]);
    addTextLayer(sid, doc.id, 'Hi', { x: 0, y: 0, width: 0 }, { color: '#f0f010' });
    expect(extractFromDocument(sid, doc.id, 8).length).toBeGreaterThanOrEqual(3);
    expect(applyPaletteToDocument(sid, doc.id, ['#ff0000', '#0000ff', '#000000', '#ffff00'])).toBeGreaterThan(0);
    const d = getDoc(sid, doc.id)!, v = d.layers.find((l) => l.type === 'vector') as VectorLayer;
    expect(v.shapes.map((s) => [s.fill, s.stroke])).toEqual([['#ff0000', null], ['#0000ff', '#000000']]);
    expect((d.layers.find((l) => l.type === 'text') as TextLayer).color).toBe('#ffff00');
    undoDoc(sid, doc.id);
    expect((getDoc(sid, doc.id)!.layers.find((l) => l.type === 'vector') as VectorLayer).shapes[0].fill).toBe('#fe1010');
  });

  it('saves, activates and removes a user palette', () => {
    expect(savePalette(' ', ['#ffffff'])).toBeNull();
    const p = savePalette('Mine', ['#ABCDEF', 'nope'])!;
    expect(p.colors).toEqual(['#abcdef']);
    expect(activePalette()?.id).toBe(p.id);
    setActivePalette('builtin:neon');
    expect(activePalette()?.name).toBe('Neon');
    removePalette(p.id);
    expect(useStoreSaved()).toEqual([]);
  });
});
import { useStore } from '../src/store/store';
const useStoreSaved = () => useStore.getState().ui.palettes?.saved;
