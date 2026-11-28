import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import '../src/engine/commands/index';
import { run } from '../src/engine/commands/run';
import { useStore } from '../src/store/store';
import { createDoc, newTextLayer, newVectorLayer } from '../src/engine/design/doc';
import { addDoc, getDoc, undoDoc } from '../src/engine/design/actions';
import { clearProfileMemoryCache, encodeBase64, loadProfileBytes, registerProfile } from '../src/engine/color/profiles';
import { deltaE00 } from '../src/engine/color/deltaE';
import { rgbFloatToLab } from '../src/engine/color/lcmsEngine';
import type { ProfileSummary } from '../src/engine/color/types';

function hexToFloatRgb(hex: string): Float32Array {
  return new Float32Array([
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ]);
}

describe('T1 document color commands, legacy reopen, assign/convert & custom ICC persistence', () => {
  const sessionId = () => useStore.getState().activeSessionId;

  beforeEach(() => {
    clearProfileMemoryCache();
  });

  it('reopens a legacy DesignDoc (no color field) cleanly as sRGB 8-bit', async () => {
    const legacy = createDoc('Legacy Sheet', 640, 480, '#ffffff');
    delete (legacy as { color?: unknown }).color;
    addDoc(sessionId(), legacy);

    const res = await run({ cmd: 'designer.color.inspect', on: { session: sessionId(), doc: legacy.id } }, { caller: 'agent' });
    expect(res.ok).toBe(true);
    const report = res.results[0] as Record<string, unknown>;
    expect(report.working_profile).toBe('builtin:srgb');
    expect(report.precision).toBe('8-bit');
    expect(report.missing_profile_policy).toBe('assume-srgb');
    expect(report.source_profile).toBeNull();

    const docRead = await run({ cmd: 'designer.doc.read', on: { session: sessionId(), doc: legacy.id } }, { caller: 'agent' });
    expect(docRead.ok).toBe(true);
    expect((docRead.results[0] as { color: { working_profile: string } }).color.working_profile).toBe('builtin:srgb');
  });

  it('assign retains exact sample values while convert preserves Lab appearance and undoes in 1 step', async () => {
    const doc = createDoc('Color Sheet', 400, 300, '#ffffff');
    const txt = newTextLayer('Red Sample', 'Red', { x: 10, y: 10, width: 100 }, { color: '#ff0000' });
    const vec = newVectorLayer('Swatch', [{ type: 'rect', x: 10, y: 50, w: 80, h: 80, radius: 0, fill: '#ff0000', stroke: 'none', strokeWidth: 0 }]);
    doc.layers = [vec, txt];
    addDoc(sessionId(), doc);

    // 1. Assign Display P3: exact hex numbers MUST stay #ff0000.
    const assigned = await run(
      { cmd: 'designer.color.assign', on: { session: sessionId(), doc: doc.id }, args: { profile: 'builtin:display-p3' } },
      { caller: 'agent' },
    );
    expect(assigned.ok).toBe(true);
    const afterAssign = getDoc(sessionId(), doc.id)!;
    expect(afterAssign.color?.workingProfile).toBe('builtin:display-p3');
    expect((afterAssign.layers[1] as { color: string }).color).toBe('#ff0000');

    // Undo back to sRGB before testing Convert.
    undoDoc(sessionId(), doc.id);
    expect(getDoc(sessionId(), doc.id)!.color).toBeUndefined();

    // 2. Convert sRGB -> Display P3: numeric hex changes (~#ea3323) while Lab appearance stays within ΔE00 <= 0.5.
    const converted = await run(
      { cmd: 'designer.color.convert', on: { session: sessionId(), doc: doc.id }, args: { profile: 'builtin:display-p3', intent: 'relative-colorimetric', bpc: true } },
      { caller: 'agent' },
    );
    expect(converted.ok).toBe(true);
    const afterConvert = getDoc(sessionId(), doc.id)!;
    const convertedHex = (afterConvert.layers[1] as { color: string }).color;
    expect(convertedHex).not.toBe('#ff0000');

    const [srgbBytes, p3Bytes] = await Promise.all([
      loadProfileBytes('builtin:srgb'),
      loadProfileBytes('builtin:display-p3'),
    ]);
    const [labOrig, labConv] = await Promise.all([
      rgbFloatToLab(hexToFloatRgb('#ff0000'), srgbBytes),
      rgbFloatToLab(hexToFloatRgb(convertedHex), p3Bytes),
    ]);
    const de = deltaE00([labOrig[0], labOrig[1], labOrig[2]], [labConv[0], labConv[1], labConv[2]]);
    expect(de).toBeLessThanOrEqual(0.5);

    // Undo restores original sRGB hex and profile in a single step.
    undoDoc(sessionId(), doc.id);
    const undone = getDoc(sessionId(), doc.id)!;
    expect((undone.layers[1] as { color: string }).color).toBe('#ff0000');
  });

  it('registers a custom ICC profile by SHA-256 and reloads it after memory cache clears (source file moved)', async () => {
    const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/icc/ProPhoto-v4.icc')));
    const reg = await run(
      { cmd: 'designer.color.profile_register', args: { base64: encodeBase64(raw), name: 'Studio ProPhoto' } },
      { caller: 'agent' },
    );
    expect(reg.ok).toBe(true);
    const summary = reg.results[0] as ProfileSummary;
    expect(summary.id).toMatch(/^icc:[0-9a-f]{64}$/);
    expect(summary.name).toBe('Studio ProPhoto');

    const doc = createDoc('Custom Profile Doc', 300, 300, '#ffffff');
    addDoc(sessionId(), doc);
    const assign = await run(
      { cmd: 'designer.color.assign', on: { session: sessionId(), doc: doc.id }, args: { profile: summary.id } },
      { caller: 'agent' },
    );
    expect(assign.ok).toBe(true);
    expect(getDoc(sessionId(), doc.id)!.color?.profileDeps?.some((p) => p.id === summary.id)).toBe(true);

    // Simulate app reopen after the original .icc file on disk was moved/deleted: clear memory caches.
    clearProfileMemoryCache();
    const reloaded = await loadProfileBytes(summary.id);
    expect(reloaded).toEqual(raw);
  });

  it('prefers ICC header description over generic PNG iCCP chunk names like "icc"', async () => {
    const p3 = new Uint8Array(readFileSync(join(process.cwd(), 'public/icc/DisplayP3-v4.icc')));
    const imported = await registerProfile(p3, 'icc', { preferHeaderName: true });
    expect(imported.name).toBe('Display P3');
    expect(imported.space).toBe('RGB');
  });
});
