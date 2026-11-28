import { describe, expect, it } from 'vitest';
import '../src/engine/commands/index';
import { run } from '../src/engine/commands/run';
import { useStore } from '../src/store/store';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, redoDoc, undoDoc } from '../src/engine/design/actions';
import { CMYK_SEPARATION_POLICY } from '../src/engine/color/paintTypes';
import type { ObjectPaintRecord } from '../src/engine/design/paintActions';

describe('T2 per-object paint inspection, CMYK/Lab preservation, and stable ID targeting', () => {
  const sessionId = () => useStore.getState().activeSessionId;

  it('distinguishes K-only black [0,0,0,1] from 4-ink black [0.6,0.4,0.4,1] across save/reopen and undo/redo', async () => {
    const doc = createDoc('Press Blacks', 600, 400, '#ffffff');
    const kText = newTextLayer('K-only text', 'Black K-only', { x: 20, y: 20, width: 200 }, { color: '#000000' });
    const richText = newTextLayer('4-ink text', 'Rich 4-ink black', { x: 20, y: 80, width: 200 }, { color: '#000000' });
    doc.layers = [kText, richText];
    addDoc(sessionId(), doc);

    // Set K-only [0,0,0,1] on kText and 4-ink [0.6,0.4,0.4,1] on richText via ADR 0030 commands.
    const r1 = await run({
      cmd: 'designer.paint.set',
      on: { session: sessionId(), doc: doc.id },
      args: {
        layer: kText.id,
        slot: 'text',
        color_value: { model: 'cmyk', channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' },
      },
    }, { caller: 'agent' });
    expect(r1.ok).toBe(true);

    const r2 = await run({
      cmd: 'designer.paint.set',
      on: { session: sessionId(), doc: doc.id },
      args: {
        layer: richText.id,
        slot: 'text',
        color_value: { model: 'cmyk', channels: [0.6, 0.4, 0.4, 1], profile: 'builtin:cmyk-fogra39' },
      },
    }, { caller: 'agent' });
    expect(r2.ok).toBe(true);

    // Inspect both and verify exact CMYK recipes are preserved and distinct.
    const insK = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: doc.id },
      args: { layer: kText.id, slot: 'text' },
    }, { caller: 'agent' });
    const insRich = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: doc.id },
      args: { layer: richText.id, slot: 'text' },
    }, { caller: 'agent' });

    expect(insK.ok).toBe(true);
    expect(insRich.ok).toBe(true);
    const recK = insK.results[0] as ObjectPaintRecord;
    const recRich = insRich.results[0] as ObjectPaintRecord;
    expect(recK.preserves_cmyk).toBe(true);
    expect(recRich.preserves_cmyk).toBe(true);
    expect(recK.cmyk).toEqual([0, 0, 0, 1]);
    expect(recRich.cmyk).toEqual([0.6, 0.4, 0.4, 1]);
    expect(recK.color_value.profile).toBe('builtin:cmyk-fogra39');
    expect(recK.separation_policy).toEqual(CMYK_SEPARATION_POLICY);

    // JSON round-trip (save/reopen simulation) preserves exact recipes.
    const serialized = JSON.stringify(getDoc(sessionId(), doc.id));
    const reopened = JSON.parse(serialized);
    reopened.id = `${doc.id}_reopened`;
    addDoc(sessionId(), reopened);
    const insReopenK = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: reopened.id },
      args: { layer: kText.id, slot: 'text' },
    }, { caller: 'agent' });
    const insReopenRich = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: reopened.id },
      args: { layer: richText.id, slot: 'text' },
    }, { caller: 'agent' });
    expect((insReopenK.results[0] as ObjectPaintRecord).cmyk).toEqual([0, 0, 0, 1]);
    expect((insReopenRich.results[0] as ObjectPaintRecord).cmyk).toEqual([0.6, 0.4, 0.4, 1]);

    // Undo/redo restores exact separation cleanly.
    undoDoc(sessionId(), doc.id);
    const afterUndo = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: doc.id },
      args: { layer: richText.id, slot: 'text' },
    }, { caller: 'agent' });
    expect((afterUndo.results[0] as ObjectPaintRecord).preserves_cmyk).toBe(false);

    redoDoc(sessionId(), doc.id);
    const afterRedo = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: doc.id },
      args: { layer: richText.id, slot: 'text' },
    }, { caller: 'agent' });
    expect((afterRedo.results[0] as ObjectPaintRecord).cmyk).toEqual([0.6, 0.4, 0.4, 1]);
  });

  it('targets named text runs, shape fills, strokes, and gradient stops by stable ID', async () => {
    const doc = createDoc('Objects Sheet', 600, 400, '#ffffff');
    const txt = newTextLayer('Headline', 'Hello World', { x: 20, y: 20, width: 300 }, { color: '#111111' });
    const vec = newVectorLayer('Swatches', [{
      type: 'rect',
      x: 20,
      y: 80,
      w: 200,
      h: 80,
      radius: 0,
      fill: '#ff0000',
      stroke: '#0000ff',
      strokeWidth: 2,
      fillGradient: {
        kind: 'linear',
        x1: 20,
        y1: 80,
        x2: 220,
        y2: 80,
        stops: [
          { id: 'stop_a', offset: 0, color: '#ff0000', alpha: 1 },
          { id: 'stop_b', offset: 1, color: '#0000ff', alpha: 0.5 },
        ],
      },
    }]);
    const shapeId = vec.shapes[0].id;
    doc.layers = [vec, txt];
    addDoc(sessionId(), doc);

    // 1. Set a named text run with Lab color.
    const runRes = await run({
      cmd: 'designer.paint.set',
      on: { session: sessionId(), doc: doc.id },
      args: {
        layer: txt.id,
        slot: 'text',
        run: 'run_accent',
        run_range: { start: 6, end: 11 },
        color_value: { model: 'lab', channels: [54, 80, 69] },
      },
    }, { caller: 'agent' });
    expect(runRes.ok).toBe(true);
    expect((runRes.results[0] as ObjectPaintRecord).color_value.model).toBe('lab');

    // 2. Set gradient stop by stable stop_id with CMYK color + opacity.
    const stopRes = await run({
      cmd: 'designer.paint.set',
      on: { session: sessionId(), doc: doc.id },
      args: {
        layer: vec.id,
        shape: shapeId,
        slot: 'fill_stop',
        stop_id: 'stop_b',
        color_value: { model: 'cmyk', channels: [1, 0, 0, 0], profile: 'builtin:cmyk-fogra39' },
        opacity: 0.75,
      },
    }, { caller: 'agent' });
    expect(stopRes.ok).toBe(true);
    const stopRec = stopRes.results[0] as ObjectPaintRecord;
    expect(stopRec.cmyk).toEqual([1, 0, 0, 0]);
    expect(stopRec.opacity).toBe(0.75);

    // 3. List objects returns all stable IDs (text runs, shape, gradient stops).
    const listed = await run({
      cmd: 'designer.object.list',
      on: { session: sessionId(), doc: doc.id },
    }, { caller: 'agent' });
    expect(listed.ok).toBe(true);
    const body = listed.results[0] as { layers: Array<{ id: string; runs?: Array<{ id: string }>; shapes?: Array<{ id: string; fill_stops?: Array<{ id: string }> }> }> };
    expect(body.layers[1].runs?.some((r) => r.id === 'run_accent')).toBe(true);
    expect(body.layers[0].shapes?.[0].id).toBe(shapeId);
    expect(body.layers[0].shapes?.[0].fill_stops?.map((s) => s.id)).toEqual(['stop_a', 'stop_b']);
  });

  it('preserves CMYK separations verbatim during designer.color.convert while updating display hex', async () => {
    const doc = createDoc('CMYK Convert Policy', 400, 300, '#ffffff');
    const vec = newVectorLayer('Ink Box', [{
      type: 'rect', x: 10, y: 10, w: 100, h: 100, radius: 0, fill: '#000000', stroke: 'none', strokeWidth: 0,
    }]);
    const shapeId = vec.shapes[0].id;
    doc.layers = [vec];
    addDoc(sessionId(), doc);

    // Set exact CMYK cyan [1, 0, 0, 0] on shape fill.
    await run({
      cmd: 'designer.paint.set',
      on: { session: sessionId(), doc: doc.id },
      args: {
        layer: vec.id,
        shape: shapeId,
        slot: 'fill',
        color_value: { model: 'cmyk', channels: [1, 0, 0, 0], profile: 'builtin:cmyk-fogra39' },
      },
    }, { caller: 'agent' });

    const beforeHex = (getDoc(sessionId(), doc.id)!.layers[0] as { shapes: Array<{ fill: string }> }).shapes[0].fill;

    // Convert document working space sRGB -> Display P3.
    const conv = await run({
      cmd: 'designer.color.convert',
      on: { session: sessionId(), doc: doc.id },
      args: { profile: 'builtin:display-p3' },
    }, { caller: 'agent' });
    expect(conv.ok).toBe(true);

    // CMYK channels [1, 0, 0, 0] MUST be preserved verbatim; display hex updates for Display P3.
    const ins = await run({
      cmd: 'designer.paint.inspect',
      on: { session: sessionId(), doc: doc.id },
      args: { layer: vec.id, shape: shapeId, slot: 'fill' },
    }, { caller: 'agent' });
    expect(ins.ok).toBe(true);
    const rec = ins.results[0] as ObjectPaintRecord;
    expect(rec.preserves_cmyk).toBe(true);
    expect(rec.cmyk).toEqual([1, 0, 0, 0]);
    expect(rec.display_hex).not.toBe(beforeHex);
  });
});
