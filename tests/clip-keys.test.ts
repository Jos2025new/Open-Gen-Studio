// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const fx = vi.hoisted(() => ({
  ui: { rulers: false }, setUi: vi.fn(), deleteLayers: vi.fn(() => 0), clip: vi.fn(() => null),
}));
vi.mock('../src/store/store', () => ({ toast: vi.fn(), saveNow: vi.fn(), setUi: fx.setUi, useStore: { getState: () => ({ ui: fx.ui }) } }));
vi.mock('../src/engine/design/multiObjectOps', () => ({ deletePicks: vi.fn(), lockedPickLayer: () => undefined, pickGroups: () => [] }));
vi.mock('../src/engine/design/objectSelection', () => ({ objectPicks: () => [], setObjectPick: vi.fn(), useShapeEdit: { getState: () => ({ byDoc: {} }) } }));
vi.mock('../src/engine/design/nudge', () => ({ nudgePicks: vi.fn() }));
vi.mock('../src/engine/design/groups', () => ({ groupLayers: vi.fn() }));
vi.mock('../src/engine/design/selection', () => ({ layerSelection: () => ['layer'] }));
vi.mock('../src/engine/design/pixelSelection', () => ({ clearSelected: vi.fn(), getSelection: () => null, invertSelection: vi.fn(), selectAll: vi.fn(), selectionToLayer: vi.fn(), setSelection: vi.fn() }));
vi.mock('../src/components/designer/PathNodes', () => ({ deletePickedNode: () => false }));
vi.mock('../src/engine/design/actions', () => ({ deleteLayers: fx.deleteLayers, mergeDown: vi.fn(), redoDoc: vi.fn(), undoDoc: vi.fn() }));
vi.mock('../src/engine/design/doc', () => ({ activeLayer: (doc: any) => doc.layers[0] }));
vi.mock('../src/engine/design/history', () => ({ record: vi.fn() }));
vi.mock('../src/engine/design/rules', () => ({ toolBlockReason: () => null }));
vi.mock('../src/engine/design/clipMask', () => ({ applyClipMask: fx.clip }));

import { designerKey } from '../src/components/designer/designerKeys';
import { boardKey } from '../src/components/designer/boardKey';

const doc = { id: 'doc', paintMode: 'design', activeLayerId: 'layer', layers: [{ id: 'layer', name: 'Layer' }] } as any;
/** A keydown whose AltGraph modifier state is `altGr` (jsdom has no keyboard layout). */
function key(code: string, init: KeyboardEventInit, altGr = false) {
  const e = new KeyboardEvent('keydown', { code, key: '7', bubbles: true, cancelable: true, ...init });
  Object.defineProperty(e, 'getModifierState', { value: (m: string) => (m === 'AltGraph' ? altGr : false) });
  return e;
}
afterEach(() => { fx.clip.mockClear(); document.body.innerHTML = ''; });

describe('clipping shortcuts', () => {
  it('Ctrl+7 clips with the top shape, Ctrl+Alt+7 releases, by the physical key', () => {
    fx.ui = { rulers: false, tool: 'move' } as any;
    designerKey(key('Digit7', { ctrlKey: true }), 'session', doc);
    expect(fx.clip).toHaveBeenLastCalledWith('session', 'doc', 'top');
    designerKey(key('Digit7', { ctrlKey: true, altKey: true }), 'session', doc);
    expect(fx.clip).toHaveBeenLastCalledWith('session', 'doc', 'release');
    designerKey(key('Numpad7', { metaKey: true }), 'session', doc);
    expect(fx.clip).toHaveBeenCalledTimes(3);
  });
  it('AltGr+7 (a "{" on a Spanish keyboard) never releases a mask', () => {
    fx.ui = { rulers: false, tool: 'move' } as any;
    designerKey(key('Digit7', { ctrlKey: true, altKey: true, key: '{' } as KeyboardEventInit, true), 'session', doc);
    expect(fx.clip).not.toHaveBeenCalled();
  });
});

describe('context menu keys', () => {
  it('a key pressed inside the canvas context menu never reaches the board', () => {
    document.body.innerHTML = '<canvas></canvas><div class="stage-ctx-menu" role="menu"><button role="menuitem" id="m">Lock</button></div>';
    let ev!: Event;
    document.addEventListener('keydown', (e) => { ev = e; }, { once: true });
    document.getElementById('m')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(boardKey(ev)).toBe(false);
  });
});
