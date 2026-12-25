// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
  peekAssetUrl: () => undefined,
  loadAssetUrl: async () => undefined,
}));

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EmbeddedDesignerBar } from '../src/components/studio/EmbeddedDesignerBar';
import { addEmptyLayer, newBlankDoc, redoDoc, undoDoc } from '../src/engine/design/actions';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { newStroke } from '../src/engine/design/strokes';
import { eraseVectorAreas, eraseVectorStep } from '../src/engine/design/vectorBoardErase';
import { clickPick } from '../src/engine/design/objectGroupTree';
import { topObjectLayer } from '../src/components/designer/stageObjMove';
import type { VectorShape } from '../src/engine/types';
import { setDoc, setUi, useStore } from '../src/store/store';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
let sid: string;
const doc = () => {
  const session = useStore.getState().sessions[sid];
  return session.docs.find((d) => d.id === session.activeDocId)!;
};
const shapes = () => {
  const layer = doc().layers.find((l) => l.type === 'vector');
  return layer?.type === 'vector' ? layer.shapes : [];
};
const shape = (id: string, stroke: string | null, strokeWidth: number): VectorShape => ({
  id, type: 'rect', x: 0, y: 0, w: 20, h: 20, fill: '#ffffff', stroke, strokeWidth, radius: 0,
});
const setInput = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const setHex = (value: string) => {
  const input = document.querySelector<HTMLInputElement>('.popover input[aria-label="Hex"]');
  expect(input).not.toBeNull();
  setInput(input!, value);
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  sid = useStore.getState().activeSessionId;
  useStore.setState((s) => ({ sessions: { ...s.sessions, [sid]: { ...s.sessions[sid], docs: [], activeDocId: null } } }));
  newBlankDoc(sid, { label: 'Adversarial', width: 100, height: 100 });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderBar() {
  function LiveBar() {
    const live = useStore((s) => {
      const session = s.sessions[sid];
      return session.docs.find((d) => d.id === session.activeDocId)!;
    });
    return createElement(EmbeddedDesignerBar, { sessionId: sid, doc: live });
  }
  setUi({ tool: 'move' });
  act(() => root.render(createElement(LiveBar)));
}

describe('embedded Designer heterogeneous selections', () => {
  it.each(['painted', 'empty'] as const)('stroke color preserves existing widths and enables empty strokes: %s first', (first) => {
    const painted = shape('painted', '#ff0000', 9);
    const empty = shape('empty', null, 0);
    const lid = addEmptyLayer(sid, doc().id, 'vector')!;
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => l.id === lid && l.type === 'vector'
        ? { ...l, shapes: first === 'painted' ? [painted, empty] : [empty, painted] }
        : l),
    }));
    setObjectPicks(doc().id, [{ layerId: lid, ids: ['painted', 'empty'] }]);
    renderBar();

    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Stroke"]')!.click());
    const color = document.querySelector<HTMLButtonElement>('.popover button[aria-label^="Stroke color · "]');
    expect(color).not.toBeNull();
    act(() => color!.click());
    setHex('#00ff00');

    const byId = new Map(shapes().map((s) => [s.id, s]));
    expect(byId.get('painted')).toMatchObject({ stroke: '#00ff00', strokeWidth: 9 });
    expect(byId.get('empty')).toMatchObject({ stroke: '#00ff00', strokeWidth: 2 });
    act(() => undoDoc(sid, doc().id));
    const restored = new Map(shapes().map((s) => [s.id, s]));
    expect(restored.get('painted')).toMatchObject({ stroke: '#ff0000', strokeWidth: 9 });
    expect(restored.get('empty')).toMatchObject({ stroke: null, strokeWidth: 0 });
  });

  it('one cross-layer Lineart color edit is one Undo/Redo step', () => {
    const first = addEmptyLayer(sid, doc().id, 'vector')!;
    const second = addEmptyLayer(sid, doc().id, 'vector')!;
    const a = { ...newStroke([[0, 0, 0.5], [10, 10, 0.5]], useStore.getState().ui.lineart, false), id: 'stroke-a', color: '#111111' };
    const b = { ...newStroke([[20, 20, 0.5], [30, 30, 0.5]], useStore.getState().ui.lineart, false), id: 'stroke-b', color: '#222222' };
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => l.id === first && l.type === 'vector' ? { ...l, strokes: [a] }
        : l.id === second && l.type === 'vector' ? { ...l, strokes: [b] } : l),
    }));
    setObjectPicks(doc().id, [{ layerId: first, ids: [a.id] }, { layerId: second, ids: [b.id] }]);
    renderBar();

    act(() => host.querySelector<HTMLButtonElement>('button[aria-label^="Color · "]')!.click());
    setHex('#00ff00');
    const colors = () => doc().layers.flatMap((l) => l.type === 'vector' ? (l.strokes ?? []).map((s) => s.color) : []);
    expect(colors()).toEqual(['#00ff00', '#00ff00']);
    act(() => undoDoc(sid, doc().id));
    expect(colors()).toEqual(['#111111', '#222222']);
    act(() => redoDoc(sid, doc().id));
    expect(colors()).toEqual(['#00ff00', '#00ff00']);
  });

  it('whiteboard vector eraser rubs out Lineart strokes and filled shapes in one Undo step and skips locked layers', () => {
    const unlocked = addEmptyLayer(sid, doc().id, 'vector')!;
    const locked = addEmptyLayer(sid, doc().id, 'vector')!;
    const stroke = { ...newStroke([[0, 50, 0.5], [100, 50, 0.5]], useStore.getState().ui.lineart, false), id: 'st-1' };
    const rect: VectorShape = { ...shape('rect-1', null, 0), type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#3366ff' };
    const lockedStroke = { ...newStroke([[0, 50, 0.5], [100, 50, 0.5]], useStore.getState().ui.lineart, false), id: 'st-locked' };
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => l.id === unlocked && l.type === 'vector'
        ? { ...l, strokes: [stroke], shapes: [rect] }
        : l.id === locked && l.type === 'vector'
          ? { ...l, locked: true, strokes: [lockedStroke] }
          : l),
    }));

    const gesture = { recorded: false };
    const touchedStroke = eraseVectorStep(sid, doc().id, { x: 40, y: 50 }, { x: 60, y: 50 }, 12, gesture);
    const touchedArea = eraseVectorAreas(sid, doc().id, [[40, 50], [60, 50]], 12, gesture);
    expect(touchedStroke).toBe(true);
    expect(touchedArea).toBe(true);
    expect(gesture.recorded).toBe(true);

    const uLayer = () => doc().layers.find((l) => l.id === unlocked && l.type === 'vector') as Extract<typeof doc extends () => infer D ? D extends { layers: (infer L)[] } ? L : never : never, { type: 'vector' }>;
    const lLayer = () => doc().layers.find((l) => l.id === locked && l.type === 'vector') as Extract<typeof doc extends () => infer D ? D extends { layers: (infer L)[] } ? L : never : never, { type: 'vector' }>;
    expect(uLayer().strokes!.length).toBeGreaterThanOrEqual(2);
    expect(uLayer().shapes[0].type).toBe('path');
    expect(lLayer().strokes).toHaveLength(1);
    expect(lLayer().strokes![0].id).toBe('st-locked');

    act(() => undoDoc(sid, doc().id));
    expect(uLayer().strokes).toHaveLength(1);
    expect(uLayer().shapes[0].type).toBe('rect');
  });

  it('whiteboard vector eraser skips hidden/locked filled shapes and shapes inside hidden/locked object groups', () => {
    const lid = addEmptyLayer(sid, doc().id, 'vector')!;
    const visibleRect: VectorShape = { ...shape('vis-rect', null, 0), type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#3366ff' };
    const hiddenRect: VectorShape = { ...shape('hid-rect', null, 0), type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#ff0000', hidden: true };
    const lockedRect: VectorShape = { ...shape('lck-rect', null, 0), type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#00ff00', locked: true };
    const groupedRect: VectorShape = { ...shape('grp-rect', null, 0), type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#ffff00', groupId: 'g-locked' };
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => l.id === lid && l.type === 'vector'
        ? { ...l, objectGroups: [{ id: 'g-locked', name: 'Locked group', locked: true }], shapes: [visibleRect, hiddenRect, lockedRect, groupedRect] }
        : l),
    }));

    const gesture = { recorded: false };
    eraseVectorStep(sid, doc().id, { x: 40, y: 50 }, { x: 60, y: 50 }, 12, gesture);
    eraseVectorAreas(sid, doc().id, [[40, 50], [60, 50]], 12, gesture);

    const layer = doc().layers.find((l) => l.id === lid && l.type === 'vector');
    expect(layer?.type).toBe('vector');
    if (layer?.type === 'vector') {
      const byId = new Map(layer.shapes.map((s) => [s.id, s]));
      expect(byId.get('vis-rect')?.type).toBe('path');
      expect(byId.get('hid-rect')?.type).toBe('rect');
      expect(byId.get('lck-rect')?.type).toBe('rect');
      expect(byId.get('grp-rect')?.type).toBe('rect');
    }
  });

  it('clickPick selects Lineart strokes on single click and topObjectLayer skips locked layers above', () => {
    const below = addEmptyLayer(sid, doc().id, 'vector')!;
    const above = addEmptyLayer(sid, doc().id, 'vector')!;
    const st = { ...newStroke([[10, 50, 0.5], [90, 50, 0.5]], useStore.getState().ui.lineart, false), id: 'st-click' };
    const cover: VectorShape = { ...shape('cover-1', null, 0), type: 'rect', x: 0, y: 0, w: 120, h: 120, fill: '#3366ff' };
    setDoc(sid, doc().id, (d) => ({
      ...d,
      layers: d.layers.map((l) => l.id === below && l.type === 'vector'
        ? { ...l, strokes: [st] }
        : l.id === above && l.type === 'vector'
          ? { ...l, locked: true, shapes: [cover] }
          : l),
    }));

    const belowLayer = doc().layers.find((l) => l.id === below && l.type === 'vector');
    expect(belowLayer?.type).toBe('vector');
    if (belowLayer?.type === 'vector') {
      expect(clickPick(belowLayer, 'st-click')).toEqual(['st-click']);
    }
    expect(topObjectLayer(doc(), 50, 50)?.id).toBe(below);
  });
});
