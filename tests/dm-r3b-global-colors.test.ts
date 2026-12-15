// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async () => undefined }));
import { PalettePanel } from '../src/components/designer/PalettePanel';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addGlobalColor, bindSelectionGlobalColor, editGlobalColor } from '../src/engine/design/globalColors';
import { canUndo } from '../src/engine/design/history';
import type { TextLayer, VectorLayer } from '../src/engine/types';
import { useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (typeof globalThis.ResizeObserver === 'undefined') (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
let root: Root; let host: HTMLDivElement; let sid: string; let id: string; let gcId: string;
const render = async () => act(async () => root.render(createElement(PalettePanel, { sessionId: sid, doc: getDoc(sid, id)!, onPick: () => {} })));
const press = async (text: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent === text || x.getAttribute('aria-label') === text);
  expect(b, text).toBeTruthy(); await act(async () => b!.click()); await render();
};

beforeEach(async () => {
  sid = useStore.getState().activeSessionId;
  const base = createDoc('g', 200, 100);
  const v = newVectorLayer('V', [{ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#ff0000', stroke: '#000000', strokeWidth: 1, radius: 0 }]);
  const t = newTextLayer('T', 'Hi', { x: 0, y: 0, width: 50 });
  const { doc, color } = addGlobalColor({ ...base, layers: [v, t], activeLayerId: t.id }, 'Brand', '#112233');
  id = doc.id; gcId = color.id; addDoc(sid, doc);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await render();
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('global colours', () => {
  it('a picker drag is one undo step however slow; two drags are two (R4 fix 5)', () => {
    expect(canUndo(id)).toBe(false);
    const drag = (from: number) => {
      window.dispatchEvent(new Event('pointerdown'));
      // No timer: a pause of any length inside the drag stays in the same step.
      for (let i = 0; i < 10; i++) editGlobalColor(sid, id, gcId, `#0000${(from + i).toString(16)}`);
      window.dispatchEvent(new Event('pointerup'));
    };
    drag(0x10);
    drag(0x30);
    expect(getDoc(sid, id)!.globalColors![0].value).toBe('#000039');
    undoDoc(sid, id);
    expect(getDoc(sid, id)!.globalColors![0].value).toBe('#000019');
    undoDoc(sid, id);
    expect(getDoc(sid, id)!.globalColors![0].value).toBe('#112233');
    expect(canUndo(id)).toBe(false);
  });

  it('Bind covers fill, stroke and text', () => {
    const d = getDoc(sid, id)!, v = d.layers[0] as VectorLayer, picks = [{ layerId: v.id, ids: [v.shapes[0].id] }];
    let next = bindSelectionGlobalColor(d, picks, gcId, 'stroke');
    expect((next.layers[0] as VectorLayer).shapes[0].stroke).toBe('#112233');
    expect((next.layers[0] as VectorLayer).shapes[0].strokeToken?.token).toBe(gcId);
    next = bindSelectionGlobalColor(next, [], gcId, 'text');
    expect((next.layers[1] as TextLayer).colorToken?.token).toBe(gcId);
    // With shapes picked, «text» never reaches the active text layer.
    expect((bindSelectionGlobalColor(d, picks, gcId, 'text').layers[1] as TextLayer).colorToken).toBeUndefined();
  });

  it('Delete asks inline and Cancel keeps the colour', async () => {
    await press('Brand options');
    await press('Delete…');
    expect(document.body.textContent).toContain('Delete global color "Brand"?');
    await press('Cancel');
    expect(getDoc(sid, id)!.globalColors).toHaveLength(1);
    await press('Delete…');
    await press('Delete');
    expect(getDoc(sid, id)!.globalColors).toBeUndefined();
  });
});
