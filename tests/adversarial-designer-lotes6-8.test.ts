import { beforeEach, describe, expect, it } from 'vitest';
import { createDoc, newRasterLayer, newTextLayer, newVectorLayer, translateLayer } from '../src/engine/design/doc';
import { addDoc, deleteDoc, getDoc, undoDoc } from '../src/engine/design/docActions';
import { PAGE_1_ID, pagesOf } from '../src/engine/design/pages';
import { addPage, duplicatePage, reorderPage } from '../src/engine/design/pageOps';
import { parseSvgPages } from '../src/engine/design/pagesSvg';
import { docToSvg } from '../src/engine/design/export';
import { SnapSession } from '../src/engine/design/snapSession';
import { addGlobalColor, bindTextGlobalColor, globalTokenRef, updateGlobalColor } from '../src/engine/design/globalColors';
import { applyColorMapToDocument, parsePaletteText } from '../src/engine/design/paletteRecolor';
import { booleanShapes, divideObjectsBelow } from '../src/engine/design/shapeBoolean';
import { createLiveBoolean, releaseLiveBoolean } from '../src/engine/design/liveBoolean';
import { FADE_MASK_PRESETS, setLayerFadeMask } from '../src/engine/design/gradientMask';
import { addLayoutGrid, setDocGrid } from '../src/engine/design/layoutGrid';
import { useStore } from '../src/store/store';

function seedSession() {
  const sid = 'sess-adv-68';
  useStore.setState({
    activeSessionId: sid,
    sessions: {
      [sid]: {
        id: sid, title: 'Adv', titleLocked: false, createdAt: Date.now(), updatedAt: Date.now(),
        pinned: false, feed: [], graph: { nodes: [], edges: [] }, docs: [], activeDocId: null, agents: {},
      } as never,
    },
  });
  return sid;
}

describe('Adversarial audit regressions (Lotes 6b–8)', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('CRITICAL #1: duplicatePage(withObjects) remaps clipBy, objectGroups, paintBaseId, and pixelMask.id', () => {
    const doc = createDoc('ClipDup', 800, 600, '#ffffff');
    const v = newVectorLayer('Clipped', [
      { type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
      { type: 'rect', x: 20, y: 20, w: 60, h: 60, fill: '#00f', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    v.shapes[1] = { ...v.shapes[1], isClip: true };
    v.shapes[0] = { ...v.shapes[0], clipBy: v.shapes[1].id, groupId: 'og-1' };
    v.objectGroups = [{ id: 'og-1', name: 'G1' }];
    v.pixelMask = newRasterLayer('Mask', { x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 });
    const r = { ...newRasterLayer('Paint', { x: 10, y: 10, width: 100, height: 100 }, { width: 100, height: 100 }), paintBaseId: 'base-1' };
    doc.layers = [v, r];

    const dup = duplicatePage(doc, PAGE_1_ID, true).doc;
    expect(dup.layers).toHaveLength(4);
    const vCopy = dup.layers[2];
    const rCopy = dup.layers[3];
    expect(vCopy.type).toBe('vector');
    if (vCopy.type === 'vector') {
      expect(vCopy.shapes[1].id).not.toBe(v.shapes[1].id);
      expect(vCopy.shapes[0].clipBy).toBe(vCopy.shapes[1].id);
      expect(vCopy.objectGroups?.[0].id).not.toBe('og-1');
      expect(vCopy.shapes[0].groupId).toBe(vCopy.objectGroups?.[0].id);
      expect(vCopy.pixelMask?.id).not.toBe(v.pixelMask.id);
    }
    // Raster copy gets a fresh layer id while sharing the immutable paintBaseId (raster-strokes contract)
    expect(rCopy.id).not.toBe(r.id);
    expect(rCopy.type === 'raster' && rCopy.paintBaseId).toBe('base-1');
  });

  it('HIGH #3: translateLayer shifts fillGradient/strokeGradient, SnapSession snaps to Page 2, multi-page SVG emits all page backgrounds', async () => {
    let doc = createDoc('GradSnap', 800, 600, '#ffffff');
    doc = addPage(doc, { name: 'P2', background: '#222222' }).doc;
    const v = newVectorLayer('Grad', [{
      type: 'rect', x: 50, y: 50, w: 100, h: 100, fill: null, stroke: null, strokeWidth: 0, radius: 0,
      fillGradient: { kind: 'linear', x1: 50, y1: 50, x2: 150, y2: 150, stops: [{ offset: 0, color: '#f00', alpha: 1 }, { offset: 1, color: '#00f', alpha: 1 }] },
    }]);
    const shifted = translateLayer(v, 200, 100);
    expect(shifted.type === 'vector' && shifted.shapes[0].fillGradient?.x1).toBe(250);
    expect(shifted.type === 'vector' && shifted.shapes[0].fillGradient?.y2).toBe(250);

    // SnapSession includes Page 2 left edge (820) and right edge (1620)
    const snap = new SnapSession(doc, 'none', { on: true, page: true, layers: false, guides: false }, 1, { x0: 0, y0: 0, x1: 2000, y1: 1000 });
    expect(snap.targets().xs).toContain(820);
    expect(snap.targets().xs).toContain(1620);

    // Multi-page SVG emits Page 2's background rect
    const svg = await docToSvg(doc, { rasterHref: async () => null, layout: () => ({ lines: [], width: 0, lineHeightPx: 16 }), ascent: () => 12 });
    expect(svg).toContain('fill="#222222"');
  });

  it('HIGH #6: reorderPage keeps activePageId tracking the moved PAGE_1_ID', () => {
    let doc = createDoc('Order', 800, 600, '#ffffff');
    doc = addPage(doc, { name: 'Page 2' }).doc;
    doc = { ...doc, activePageId: PAGE_1_ID };
    const reordered = reorderPage(doc, PAGE_1_ID, 1);
    const pages = pagesOf(reordered);
    expect(pages[0].name).toBe('Page 2');
    expect(pages[1].name).toBe('Page 1');
    // activePageId must follow Page 1 to its new id at index 1!
    expect(reordered.activePageId).toBe(pages[1].id);
  });

  it('HIGH #7: parseSvgPages ignores commented-out <inkscape:page> tags', () => {
    const svg = `<svg><!-- <inkscape:page x="0" y="0" width="999" height="999" id="fake"/> --><inkscape:page x="0" y="0" width="400" height="300" id="real" inkscape:label="Real"/></svg>`;
    const pages = parseSvgPages(svg);
    expect(pages).toHaveLength(1);
    expect(pages[0].name).toBe('Real');
  });

  it('MEDIUM #8 & #9: globalColors keeps TextLayer/backgroundToken bound after edits; paletteRecolor skips locked layers and no-op undo', () => {
    const sid = seedSession();
    let doc = createDoc('Tokens', 800, 600, '#ffffff');
    const t = newTextLayer('T', 'Hi', { x: 10, y: 10, width: 100 }, { color: '#000000' });
    const locked = { ...newVectorLayer('Locked', [{ type: 'rect', x: 0, y: 0, w: 50, h: 50, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0 }]), locked: true };
    doc.layers = [t, locked];

    const added = addGlobalColor(doc, 'Brand', '#111111');
    doc = added.doc;
    doc = bindTextGlobalColor(doc, t.id, added.color.id);
    doc = { ...doc, backgroundToken: globalTokenRef(added.color.id, '#111111'), background: '#111111' };
    doc = updateGlobalColor(doc, added.color.id, '#222222');
    expect(doc.backgroundToken?.value).toBe('#222222');
    expect(doc.layers[0].type === 'text' && doc.layers[0].colorToken?.value).toBe('#222222');

    // Locked layer is NOT modified by paletteRecolor, and 0 changes does not push undo
    addDoc(sid, doc);
    const changed = applyColorMapToDocument(sid, doc.id, [{ from: '#ff0000', to: '#00ff00' }]);
    expect(changed).toBe(0);
    const lockedLayer = getDoc(sid, doc.id)!.layers[1];
    expect(lockedLayer.type === 'vector' && lockedLayer.shapes[0].fill).toBe('#ff0000');
    // Undo on untouched doc is a no-op
    undoDoc(sid, doc.id);
    expect(getDoc(sid, doc.id)!.background).toBe('#222222');
  });

  it('MEDIUM #10: restyle drops liveBoolean/placeholder metadata and divideObjectsBelow ignores hidden shapes', () => {
    const v = newVectorLayer('Shapes', [
      { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0, hidden: true },
      { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#0f0', stroke: null, strokeWidth: 0, radius: 0, placeholder: { kind: 'image' } },
      { type: 'rect', x: 50, y: 0, w: 100, h: 100, fill: '#00f', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    // Hidden shape at index 0 must not be cut by divideObjectsBelow
    const div = divideObjectsBelow(v.shapes, v.shapes[2].id);
    expect(typeof div).not.toBe('string');
    if (typeof div !== 'string') {
      expect(div.shapes[0].id).toBe(v.shapes[0].id);
      expect(div.shapes[0].hidden).toBe(true);
    }

    // Standard boolean on a liveBoolean/placeholder shape strips stale metadata
    const live = createLiveBoolean('union', [v.shapes[1], v.shapes[2]]);
    expect(typeof live).not.toBe('string');
    if (typeof live !== 'string') {
      const plain = booleanShapes('union', [live, v.shapes[2]]);
      expect(typeof plain).not.toBe('string');
      if (typeof plain !== 'string') {
        expect(plain.shapes[0].liveBoolean).toBeUndefined();
        expect(plain.shapes[0].placeholder).toBeUndefined();
      }
    }
  });

  it('HIGH #4: soft-deleting last doc leaves it restorable from trashedDocs', () => {
    const sid = seedSession();
    const d = createDoc('OnlyDoc', 800, 600, '#fff');
    addDoc(sid, d);
    deleteDoc(sid, d.id);
    expect(useStore.getState().sessions[sid].docs).toHaveLength(0);
    expect(useStore.getState().sessions[sid].trashedDocs?.map((x) => x.id)).toEqual([d.id]);
  });

  it('OPUS VERDICT CRITICALS #5, #6, #7 & IMPORTANTS: liveBoolean clip guard + move sources, fadeMask SVG export, doc.grid + layoutGrids snap, Lospec hex, XML unescape', async () => {
    // #5: createLiveBoolean rejects isClip & translates sources when moved
    const v = newVectorLayer('LB', [
      { type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#f00', stroke: null, strokeWidth: 0, radius: 0 },
      { type: 'rect', x: 50, y: 0, w: 100, h: 100, fill: '#00f', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    expect(typeof createLiveBoolean('union', [{ ...v.shapes[0], isClip: true }, v.shapes[1]])).toBe('string');
    const live = createLiveBoolean('union', v.shapes);
    expect(typeof live).not.toBe('string');
    if (typeof live !== 'string') {
      const movedLayer = translateLayer({ ...v, shapes: [live] }, 100, 50);
      if (movedLayer.type === 'vector') {
        const released = releaseLiveBoolean(movedLayer.shapes[0]);
        expect(released[0].x).toBe(100);
        expect(released[0].y).toBe(50);
      }
    }

    // #6: fadeMask emits SVG <linearGradient> and <mask>
    let doc = createDoc('FadeSvg', 400, 300, '#ffffff');
    doc.layers = [v];
    doc = setLayerFadeMask(doc, v.id, FADE_MASK_PRESETS.bottom);
    const svg = await docToSvg(doc, { rasterHref: async () => null, layout: () => ({ lines: [], width: 0, lineHeightPx: 16 }), ascent: () => 12 });
    expect(svg).toContain(`<mask id="fm-${v.id}"`);
    expect(svg).toContain(`mask="url(#fm-${v.id})"`);

    // #7: SnapSession includes layoutGrids columns and respects doc.grid
    doc = setDocGrid(doc, { visible: true, size: 25 });
    doc = addLayoutGrid(doc, { kind: 'columns', count: 2, gutter: 20, margin: 40 }).doc;
    const snap = new SnapSession(doc, 'none', { on: true, page: false, layers: false, guides: true, grid: 50 }, 1, { x0: 0, y0: 0, x1: 400, y1: 300 });
    expect(snap.targets().xs).toContain(40);

    // Lospec .hex without '#' & XML entity unescape in parseSvgPages
    const lospec = parsePaletteText('ff5500\n00aaff\n112233\n', 'lospec.hex');
    expect(lospec.colors).toEqual(['#ff5500', '#00aaff', '#112233']);
    const pages = parseSvgPages('<svg><inkscape:page x="0" y="0" width="100" height="100" id="p1" inkscape:label="A &amp; B"/></svg>');
    expect(pages[0].name).toBe('A & B');
  });
});
