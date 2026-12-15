// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { addDoc, getDoc } from '../src/engine/design/actions';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { clearCopiedStyle, copyStyle, pasteStyle } from '../src/engine/design/objectClipboard';
import { setObjectPick, useObjectSelection } from '../src/engine/design/objectSelection';
import { useStore } from '../src/store/store';
import type { VectorLayer, VectorShape } from '../src/engine/types';

/* Paste properties replaces only the look fields the source's type can have; the rest stay as the target had them. */
afterEach(() => { useObjectSelection.setState({ byDoc: {} }); clearCopiedStyle(); });
const base = { radius: 0, x: 0, y: 0, w: 50, h: 50 };
const shapes: VectorShape[] = [
  { ...base, id: 'ln', type: 'line', h: 0, fill: null, stroke: '#00f', strokeWidth: 6, dash: [4, 2] } as VectorShape,
  { ...base, id: 'r', type: 'rect', fill: '#f00', fillOpacity: 0.5, stroke: '#000', strokeWidth: 1 } as VectorShape,
  { ...base, id: 'e', type: 'ellipse', fill: '#0f0', stroke: null, strokeWidth: 0, blur: 3 } as VectorShape,
  { ...base, id: 'op', type: 'path', d: 'M0 0 L50 50', box0: { x: 0, y: 0, w: 50, h: 50 }, fill: null, stroke: '#0a0', strokeWidth: 4 } as unknown as VectorShape,
  { ...base, id: 'cp', type: 'path', d: 'M0 0 L50 0 L50 50 Z', box0: { x: 0, y: 0, w: 50, h: 50 }, fill: null, stroke: '#0a0', strokeWidth: 4 } as unknown as VectorShape,
];

function run(from: string, to: string): VectorShape {
  const sid = useStore.getState().activeSessionId, layer = { ...newVectorLayer('S'), shapes } as VectorLayer;
  const doc = { ...createDoc('t', 200, 200), layers: [layer], activeLayerId: layer.id };
  addDoc(sid, doc);
  setObjectPick(doc.id, { layerId: layer.id, ids: [from] });
  expect(copyStyle(sid, doc.id)).toBe(true);
  setObjectPick(doc.id, { layerId: layer.id, ids: [to] });
  expect(pasteStyle(sid, doc.id)).toBe(1);
  return ((getDoc(sid, doc.id)!.layers[0] as VectorLayer).shapes as VectorShape[]).find((s) => s.id === to)!;
}

describe('paste properties by source type', () => {
  it('line → rectangle: takes the stroke, keeps its own fill', () => {
    const r = run('ln', 'r');
    expect([r.stroke, r.strokeWidth, r.dash]).toEqual(['#00f', 6, [4, 2]]);
    expect([r.fill, r.fillOpacity]).toEqual(['#f00', 0.5]);
  });
  it('rectangle → line: takes the stroke, receives no fill', () => {
    const l = run('r', 'ln');
    expect([l.stroke, l.strokeWidth, l.dash]).toEqual(['#000', 1, undefined]);
    expect(l.fill).toBeNull();
    expect(l.fillOpacity).toBeUndefined();
  });
  it('rectangle → ellipse: copies everything (and clears what the source lacks)', () => {
    const e = run('r', 'e');
    expect([e.fill, e.fillOpacity, e.stroke, e.strokeWidth, e.blur]).toEqual(['#f00', 0.5, '#000', 1, undefined]);
  });
  it('open path without fill → rectangle: like a line, the rectangle keeps its fill', () => {
    const r = run('op', 'r');
    expect([r.stroke, r.strokeWidth]).toEqual(['#0a0', 4]);
    expect([r.fill, r.fillOpacity]).toEqual(['#f00', 0.5]);
  });
  it('closed path without fill → rectangle: its empty fill is copied', () => {
    expect(run('cp', 'r').fill).toBeNull();
  });
});
