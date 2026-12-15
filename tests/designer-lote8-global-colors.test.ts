import { describe, expect, it } from 'vitest';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import {
  addGlobalColor, bindShapeGlobalColor, bindTextGlobalColor, deleteGlobalColor, globalTokenRef, updateGlobalColor,
} from '../src/engine/design/globalColors';

describe('Lote 8.1: Live Global Colors', () => {
  it('propagates live color edits to all bound shapes, text layers, and backgrounds, and unlinks safely on delete', () => {
    let doc = createDoc('Brand', 800, 600, '#ffffff');
    const v = newVectorLayer('Logo', [
      { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#000000', stroke: '#000000', strokeWidth: 2, radius: 0 },
      { type: 'rect', x: 120, y: 0, w: 100, h: 100, fill: '#999999', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    const t = newTextLayer('Title', 'OGS', { x: 20, y: 150, width: 200 }, { color: '#000000' });
    doc.layers = [v, t];

    const added = addGlobalColor(doc, 'Primary', '#2563eb');
    doc = added.doc;
    const gcId = added.color.id;

    // Bind shape 0 fill, shape 0 stroke, text color, and doc background
    doc = bindShapeGlobalColor(doc, v.id, v.shapes[0].id, 'fill', gcId);
    doc = bindShapeGlobalColor(doc, v.id, v.shapes[0].id, 'stroke', gcId);
    doc = bindTextGlobalColor(doc, t.id, gcId);
    doc = { ...doc, backgroundToken: globalTokenRef(gcId), background: '#2563eb' };

    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].fill).toBe('#2563eb');
    expect(doc.layers[1].type === 'text' && doc.layers[1].color).toBe('#2563eb');

    // Live update propagates everywhere bound; unbound shape 1 stays untouched
    doc = updateGlobalColor(doc, gcId, '#e11d48', 'Brand Red');
    expect(doc.globalColors?.[0]).toMatchObject({ name: 'Brand Red', value: '#e11d48' });
    expect(doc.background).toBe('#e11d48');
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].fill).toBe('#e11d48');
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].stroke).toBe('#e11d48');
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[1].fill).toBe('#999999');
    expect(doc.layers[1].type === 'text' && doc.layers[1].color).toBe('#e11d48');

    // Deleting the global swatch unlinks tokens without destroying current visual colors
    doc = deleteGlobalColor(doc, gcId);
    expect(doc.globalColors).toBeUndefined();
    expect(doc.backgroundToken).toBeUndefined();
    expect(doc.background).toBe('#e11d48');
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].fillToken).toBeUndefined();
    expect(doc.layers[0].type === 'vector' && doc.layers[0].shapes[0].fill).toBe('#e11d48');
  });
});
