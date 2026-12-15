import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/docActions';
import { paletteToGpl } from '../src/engine/design/palettes';
import { applyColorMapToDocument, parseGplPalette, parsePaletteText, previewRecolorMap } from '../src/engine/design/paletteRecolor';
import { useStore } from '../src/store/store';

describe('Lote 7: Palette import (.gpl/.json/.hex) and Recolor preview', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('round-trips GIMP .gpl palettes and parses JSON & plain hex files', () => {
    const gpl = paletteToGpl({ id: 'p1', name: 'Sunset', colors: ['#ff5500', '#112233', '#ffffff'] });
    const parsedGpl = parseGplPalette(gpl);
    expect(parsedGpl.name).toBe('Sunset');
    expect(parsedGpl.colors).toEqual(['#ff5500', '#112233', '#ffffff']);

    const fromJson = parsePaletteText(JSON.stringify({ name: 'Brand', colors: ['#abc', '#123456', '#AABBCC'] }), 'brand.json');
    expect(fromJson).toEqual({ name: 'Brand', colors: ['#aabbcc', '#123456'] });

    const fromTxt = parsePaletteText('primary: #0af; accent: #ff0088; dup: #00aaff', 'tokens.css');
    expect(fromTxt).toEqual({ name: 'tokens', colors: ['#00aaff', '#ff0088'] });
  });

  it('previews recolor mappings non-destructively and applies edited mappings in one undo step', () => {
    const sid = 'sess-recolor';
    useStore.setState({
      activeSessionId: sid,
      sessions: {
        [sid]: {
          id: sid, title: 'Recolor', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
          pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
        } as never,
      },
    });
    const doc = createDoc('Poster', 800, 600, '#ffffff');
    doc.layers = [
      newVectorLayer('Shapes', [
        { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#ff0000', stroke: '#0000ff', strokeWidth: 2, radius: 0 },
        { type: 'rect', x: 120, y: 0, w: 100, h: 100, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0 },
      ]),
    ];
    addDoc(sid, doc);

    const preview = previewRecolorMap(doc, ['#cc2222', '#2222cc', '#f0f0f0']);
    expect(preview).toEqual([
      { from: '#ff0000', to: '#cc2222', count: 2 },
      { from: '#ffffff', to: '#f0f0f0', count: 1 },
      { from: '#0000ff', to: '#2222cc', count: 1 },
    ]);

    // Apply custom override on top of preview
    const changed = applyColorMapToDocument(sid, doc.id, [
      { from: '#ff0000', to: '#10b981' },
      { from: '#0000ff', to: '#111111' },
    ]);
    expect(changed).toBe(3);
    const updated = getDoc(sid, doc.id)!;
    expect(updated.layers[0].type === 'vector' && updated.layers[0].shapes[0].fill).toBe('#10b981');
    expect(updated.layers[0].type === 'vector' && updated.layers[0].shapes[0].stroke).toBe('#111111');

    // One undo step restores all remapped colors
    undoDoc(sid, doc.id);
    const undone = getDoc(sid, doc.id)!;
    expect(undone.layers[0].type === 'vector' && undone.layers[0].shapes[0].fill).toBe('#ff0000');
  });
});
