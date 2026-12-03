// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined, delMany: async () => undefined },
  getAssetBlob: async () => undefined, putAssetBlob: async () => undefined, peekAssetUrl: () => undefined, loadAssetUrl: async () => undefined, deleteAssetBlobs: async () => undefined,
}));

import { TOOLBOX } from '../src/components/designer/toolboxModel';
import { newTextLayer } from '../src/engine/design/doc';
import { TextLayerFields } from '../src/components/designer/TokenFields';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Designer controls', () => {
  it('keeps only available Layout variants', () => {
    const layout = TOOLBOX.find((family) => family.id === 'layout')!;
    expect(layout.variants.map((variant) => variant.id)).toEqual(['sizes', 'guides']);
    expect(layout.variants.every((variant) => !variant.soon)).toBe(true);
  });

  it('offers text formatting for an existing text layer', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(TextLayerFields, { layer: newTextLayer('Text', 'Hello', { x: 0, y: 0, width: 100 }), onChange: vi.fn() })));
      for (const label of ['Line height', 'Spacing', 'Case', 'Underline', 'Strikethrough']) expect(host.textContent).toContain(label);
    } finally { act(() => root.unmount()); host.remove(); }
  });
});
