// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
vi.mock('../src/lib/idb', () => ({ stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined }, cacheDb: { get: async () => undefined, set: async () => undefined }, blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined, delMany: async () => undefined }, getAssetBlob: async () => undefined, putAssetBlob: async () => undefined, peekAssetUrl: () => undefined, loadAssetUrl: async () => undefined, deleteAssetBlobs: async () => undefined }));
vi.mock('../src/components/designer/ColorPlane', () => ({ ColorPlane: () => null }));
vi.mock('../src/components/designer/ColorPair', () => ({ ColorPair: () => null }));
vi.mock('../src/components/designer/ColorChannels', () => ({ ColorChannels: ({ onColorValueChange }: { onColorValueChange: (value: object, hex: string) => void }) => createElement('button', { onClick: () => onColorValueChange({ model: 'lab', channels: [50, 0, 0], hex: '#777777' }, '#777777') }, 'Apply Lab') }));
import { ColorModule } from '../src/components/designer/ColorModule';
import { addVectorLayer, getDoc, newBlankDoc } from '../src/engine/design/actions';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { newSession } from '../src/store/store';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('applies managed Lab color to the selected fill without changing stroke', () => {
  const sid = newSession();
  const doc = newBlankDoc(sid, { label: 'Color', width: 100, height: 100 });
  const layerId = addVectorLayer(sid, doc.id, [{ type: 'rect', radius: 0, x: 0, y: 0, w: 40, h: 40, fill: '#ffffff', stroke: '#000000', strokeWidth: 1 }])!;
  const current = getDoc(sid, doc.id)!;
  const layer = current.layers.find((l) => l.id === layerId)!;
  if (layer.type !== 'vector') throw new Error('expected vector');
  setObjectPick(doc.id, { layerId, ids: [layer.shapes[0].id] });
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    act(() => root.render(createElement(ColorModule, { doc: current })));
    const select = host.querySelector('select')!;
    act(() => { select.value = 'fill'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    act(() => host.querySelector('button')!.click());
    const updated = getDoc(sid, doc.id)!.layers.find((l) => l.id === layerId)!;
    if (updated.type !== 'vector') throw new Error('expected vector');
    expect(updated.shapes[0].fill).toBe('#777777');
    expect(updated.shapes[0].fillColor?.model).toBe('lab');
    expect(updated.shapes[0].stroke).toBe('#000000');
  } finally { act(() => root.unmount()); host.remove(); }
});
