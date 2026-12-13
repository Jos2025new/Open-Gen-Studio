// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/engine/design/textLayout', async (orig) => ({
  ...(await orig<typeof import('../src/engine/design/textLayout')>()),
  layoutText: () => ({ lines: [{ text: 'A', width: 10 }], width: 10, lineHeightPx: 16 }),
}));
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { setObjectPicks } from '../src/engine/design/objectSelection';
import { copyStyle, pasteStyle, clearCopiedStyle } from '../src/engine/design/objectClipboard';
import type { TextLayer } from '../src/engine/types';
import { useStore } from '../src/store/store';

const sid = 'sess-r3b-paste';
function seed() {
  useStore.setState({
    activeSessionId: sid, ui: { ...useStore.getState().ui, toasts: [] },
    sessions: { [sid]: { id: sid, title: 'T', titleLocked: false, createdAt: 1, updatedAt: 1, pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {} } as never },
  } as never);
  const doc = createDoc('D', 800, 600, '#fff');
  const src = newTextLayer('Src', 'A', { x: 0, y: 0, width: 100 }, { fontSize: 72 });
  const other = newTextLayer('Other', 'B', { x: 0, y: 100, width: 100 }, { fontSize: 12 });
  const v = newVectorLayer('V', [{ type: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 }]);
  doc.layers = [src, other, v];
  doc.activeLayerId = src.id;
  addDoc(sid, doc);
  setObjectPicks(doc.id, []);
  expect(copyStyle(sid, doc.id)).toBe(true);
  return { doc, src, other, v };
}
const size = (docId: string, id: string) => (getDoc(sid, docId)!.layers.find((l) => l.id === id) as TextLayer).fontSize;

describe('paste properties: text style targets', () => {
  beforeEach(() => clearCopiedStyle());

  it('«Text» never lands on the active text layer while shapes are picked', () => {
    const { doc, other, v } = seed();
    useStore.setState({ sessions: { ...useStore.getState().sessions, [sid]: { ...useStore.getState().sessions[sid], docs: [{ ...getDoc(sid, doc.id)!, activeLayerId: other.id }] } } });
    setObjectPicks(doc.id, [{ layerId: v.id, ids: [v.shapes[0].id] }]);
    expect(pasteStyle(sid, doc.id, 'text')).toBe(0);
    expect(size(doc.id, other.id)).toBe(12);
  });

  it('«Text» goes to a picked text layer', () => {
    const { doc, other } = seed();
    setObjectPicks(doc.id, [{ layerId: other.id, ids: [other.id] }]);
    expect(pasteStyle(sid, doc.id, 'text')).toBe(1);
    expect(size(doc.id, other.id)).toBe(72);
  });

  it('«All» with shapes picked and only a text style copied tells the user instead of silently doing nothing', () => {
    const { doc, other, v } = seed();
    useStore.setState({ sessions: { ...useStore.getState().sessions, [sid]: { ...useStore.getState().sessions[sid], docs: [{ ...getDoc(sid, doc.id)!, activeLayerId: other.id }] } } });
    setObjectPicks(doc.id, [{ layerId: v.id, ids: [v.shapes[0].id] }]);
    const before = useStore.getState().ui.toasts.length;
    expect(pasteStyle(sid, doc.id, 'all')).toBe(0);
    expect(size(doc.id, other.id)).toBe(12);
    expect(useStore.getState().ui.toasts.length).toBeGreaterThan(before);
  });
});
