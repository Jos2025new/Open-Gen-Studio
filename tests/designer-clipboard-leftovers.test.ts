// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newTextLayer } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { clearCopiedStyle, copyStyle, pasteStyle, pasteSvgText } from '../src/engine/design/objectClipboard';
import { useStore } from '../src/store/store';

function seedSession() {
  const sid = 'sess-clip';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'Clip', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
  });
  const doc = createDoc('ClipDoc', 800, 600, '#ffffff');
  addDoc(sid, doc);
  return { sid, docId: doc.id };
}

describe('Clipboard leftovers: rich SVG paste & Text paste properties', () => {
  beforeEach(() => {
    clearCopiedStyle();
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('preserves layer opacity, blend mode, visibility, and groups when pasting external SVG', async () => {
    const { sid, docId } = seedSession();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="400" height="300">
      <g inkscape:groupmode="layer" inkscape:label="FX Layer" opacity="0.5" style="mix-blend-mode:multiply">
        <g id="grp1">
          <rect x="10" y="20" width="80" height="60" fill="#ff0000"/>
          <rect x="100" y="20" width="80" height="60" fill="#0000ff"/>
        </g>
      </g>
      <g inkscape:groupmode="layer" inkscape:label="Hidden Layer" style="display:none">
        <rect x="10" y="100" width="40" height="40" fill="#00ff00"/>
      </g>
    </svg>`;

    const ids = await pasteSvgText(sid, docId, svg, { inPlace: true });
    expect(ids?.length).toBe(3);
    const doc = getDoc(sid, docId)!;
    const fxLayer = doc.layers.find((l) => l.name === 'FX Layer');
    const hiddenLayer = doc.layers.find((l) => l.name === 'Hidden Layer');
    expect(fxLayer?.opacity).toBeCloseTo(0.5, 2);
    expect(fxLayer?.blend).toBe('multiply');
    expect(fxLayer?.type === 'vector' && (fxLayer.objectGroups?.length ?? 0)).toBeGreaterThanOrEqual(1);
    expect(hiddenLayer?.visible).toBe(false);
  });

  it('copies and pastes Text properties (fontFamily, fontSize, fontWeight, color, align)', () => {
    const { sid, docId } = seedSession();
    const t1 = newTextLayer('Heading', 'Hello', { x: 20, y: 20, width: 200 }, {
      fontFamily: 'Georgia', fontSize: 42, fontWeight: 700, italic: true, color: '#ff3366', align: 'center',
    });
    const t2 = newTextLayer('Body', 'World', { x: 20, y: 120, width: 200 }, {
      fontFamily: 'Arial', fontSize: 14, fontWeight: 400, italic: false, color: '#111111', align: 'left',
    });
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: { ...st.sessions[sid], docs: [{ ...getDoc(sid, docId)!, layers: [t1, t2], activeLayerId: t1.id }] },
      },
    }));

    expect(copyStyle(sid, docId)).toBe(true);
    // Switch active layer to t2 and paste only 'text' part
    useStore.setState((st) => ({
      sessions: {
        ...st.sessions,
        [sid]: { ...st.sessions[sid], docs: [{ ...getDoc(sid, docId)!, activeLayerId: t2.id }] },
      },
    }));
    expect(pasteStyle(sid, docId, 'text')).toBe(1);
    const updated = getDoc(sid, docId)!.layers.find((l) => l.id === t2.id);
    expect(updated?.type === 'text' && updated.fontFamily).toBe('Georgia');
    expect(updated?.type === 'text' && updated.fontSize).toBe(42);
    expect(updated?.type === 'text' && updated.color).toBe('#ff3366');
    expect(updated?.type === 'text' && updated.align).toBe('center');
  });
});
