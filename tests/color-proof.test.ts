import { beforeEach, describe, expect, it } from 'vitest';
import { deltaE00 } from '../src/engine/color/deltaE';
import { rgbFloatToLab } from '../src/engine/color/lcmsEngine';
import { loadProfileBytes } from '../src/engine/color/profiles';
import { applyProofLutRgba8, buildProofLut33, parseAlarmRgb, softProofRgba8Cpu } from '../src/engine/color/proofEngine';
import { inspectProofView, setProofView } from '../src/engine/color/proofStore';
import { run } from '../src/engine/commands';
import * as A from '../src/engine/design/actions';
import { docToSvg } from '../src/engine/design/export';
import { layoutText, textAscent } from '../src/engine/design/render';
import { useStore } from '../src/store/store';

function makeSession() {
  const id = `sess_proof_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  useStore.setState((s) => ({
    activeSessionId: id,
    sessions: {
      ...s.sessions,
      [id]: {
        id,
        title: 'Proof Test',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        docs: [],
        activeDocId: null,
        assets: [],
        generations: [],
      } as never,
    },
  }));
  return id;
}

describe('T3 Soft-Proof, Gamut Warning, 33^3 LUT & View Commands', () => {
  beforeEach(() => {
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('distinguishes in-gamut vs out-of-gamut patches against FOGRA39 CMYK and matches CPU reference within tolerance', async () => {
    const srgb = await loadProfileBytes('builtin:srgb');
    const fogra = await loadProfileBytes('builtin:cmyk-fogra39');

    // 10 test patches: neutral/in-gamut + vivid out-of-gamut RGB primaries + ramp intermediates.
    const patches = new Uint8ClampedArray([
      128, 128, 128, 255, // 0: mid-gray (in-gamut)
      40, 40, 40, 255,    // 1: dark neutral (in-gamut)
      180, 120, 90, 200,  // 2: warm skin/terracotta (in-gamut, alpha=200)
      0, 255, 0, 255,     // 3: pure sRGB green (out-of-gamut in CMYK)
      0, 0, 255, 255,     // 4: pure sRGB blue (out-of-gamut in CMYK)
      255, 0, 255, 255,   // 5: pure sRGB magenta (out-of-gamut in CMYK)
      20, 90, 140, 255,   // 6: deep slate blue
      220, 200, 50, 255,  // 7: warm yellow
      96, 160, 110, 255,  // 8: sage green
      245, 245, 245, 255, // 9: near-white
    ]);

    const alarmRgb = parseAlarmRgb('#ff00d4');
    const inputs = {
      workingBytes: srgb,
      proofBytes: fogra,
      displayBytes: srgb,
      intent: 'relative-colorimetric' as const,
      bpc: true,
    };

    // 1. CPU reference proof (no gamut warning) vs 33^3 LUT proof
    const cpuProof = await softProofRgba8Cpu(patches, { ...inputs, proofEnabled: true, gamutWarning: false, alarmRgb });
    const lut = await buildProofLut33('test-srgb-fogra-rel-1', inputs);
    const lutProof = new Uint8ClampedArray(patches);
    applyProofLutRgba8(lutProof, lut, { proofEnabled: true, gamutWarning: false, alarmRgb });

    // Alpha preserved verbatim on every patch
    for (let i = 0; i < patches.length; i += 4) {
      expect(cpuProof[i + 3]).toBe(patches[i + 3]);
      expect(lutProof[i + 3]).toBe(patches[i + 3]);
    }

    // LUT interpolation accuracy vs CPU reference: check max ΔE00 <= 1.0 (and <= 3 LSB on smooth patches)
    const count = patches.length / 4;
    const cpuF = new Float32Array(count * 3);
    const lutF = new Float32Array(count * 3);
    for (let i = 0, j = 0; i < patches.length; i += 4, j += 3) {
      cpuF[j] = cpuProof[i] / 255; cpuF[j + 1] = cpuProof[i + 1] / 255; cpuF[j + 2] = cpuProof[i + 2] / 255;
      lutF[j] = lutProof[i] / 255; lutF[j + 1] = lutProof[i + 1] / 255; lutF[j + 2] = lutProof[i + 2] / 255;
    }
    const cpuLab = await rgbFloatToLab(cpuF, srgb);
    const lutLab = await rgbFloatToLab(lutF, srgb);
    let maxDe = 0;
    for (let p = 0; p < count; p++) {
      const de = deltaE00(
        [cpuLab[p * 3], cpuLab[p * 3 + 1], cpuLab[p * 3 + 2]],
        [lutLab[p * 3], lutLab[p * 3 + 1], lutLab[p * 3 + 2]],
      );
      if (de > maxDe) maxDe = de;
    }
    expect(maxDe).toBeLessThanOrEqual(1.0);

    // Proofing pure green #00ff00 through FOGRA39 visibly shifts it (desaturates green into CMYK gamut)
    expect(cpuProof[3 * 4 + 1]).toBeLessThan(230);

    // 2. Gamut warning: in-gamut mid-gray (patch 0) & warm terracotta (patch 2) NOT flagged; pure green/blue (3, 4) FLAGGED
    const cpuGamut = await softProofRgba8Cpu(patches, { ...inputs, proofEnabled: true, gamutWarning: true, alarmRgb });
    const lutGamut = new Uint8ClampedArray(patches);
    applyProofLutRgba8(lutGamut, lut, { proofEnabled: true, gamutWarning: true, alarmRgb });

    const isAlarm = (buf: Uint8ClampedArray, idx: number) =>
      buf[idx * 4] === alarmRgb[0] && buf[idx * 4 + 1] === alarmRgb[1] && buf[idx * 4 + 2] === alarmRgb[2];

    expect(isAlarm(cpuGamut, 0)).toBe(false);
    expect(isAlarm(lutGamut, 0)).toBe(false);
    expect(isAlarm(cpuGamut, 2)).toBe(false);
    expect(isAlarm(lutGamut, 2)).toBe(false);
    expect(isAlarm(cpuGamut, 3)).toBe(true);
    expect(isAlarm(lutGamut, 3)).toBe(true);
    expect(isAlarm(cpuGamut, 4)).toBe(true);
    expect(isAlarm(lutGamut, 4)).toBe(true);
  });

  it('performs monitor/display conversion exactly once (sRGB -> sRGB identity proof has <= 1 LSB diff)', async () => {
    const srgb = await loadProfileBytes('builtin:srgb');
    const ramp = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < 16; i++) {
      const v = Math.round((i / 15) * 255);
      ramp[i * 4] = v;
      ramp[i * 4 + 1] = (v * 3) & 255;
      ramp[i * 4 + 2] = 255 - v;
      ramp[i * 4 + 3] = 255;
    }
    const lut = await buildProofLut33('test-srgb-identity', {
      workingBytes: srgb,
      proofBytes: srgb,
      displayBytes: srgb,
      intent: 'relative-colorimetric',
      bpc: true,
    });
    const out = new Uint8ClampedArray(ramp);
    applyProofLutRgba8(out, lut, { proofEnabled: true, gamutWarning: false });
    let maxDiff = 0;
    for (let i = 0; i < ramp.length; i++) {
      const d = Math.abs(out[i] - ramp[i]);
      if (d > maxDiff) maxDiff = d;
    }
    expect(maxDiff).toBeLessThanOrEqual(1);
  });

  it('exposes view state via designer.view.proof_get/set and leaves normal export bytes bit-identical', async () => {
    const sessionId = makeSession();
    const doc = A.newBlankDoc(sessionId, { label: 'Proof Export Sheet', width: 200, height: 120, background: '#ffffff' });
    A.addVectorLayer(sessionId, doc.id, [
      { type: 'rect', x: 10, y: 10, w: 80, h: 80, fill: '#00ff00', stroke: null, strokeWidth: 0, radius: 0 },
    ], 'Vivid Green');

    const svgDeps = { rasterHref: async () => null, layout: layoutText, ascent: textAscent };
    const freshBefore = A.getDoc(sessionId, doc.id)!;
    const svgBefore = await docToSvg(freshBefore, svgDeps);

    // Inspect default via ADR 0030 command
    const resGet0 = await run(
      { cmd: 'designer.view.proof_get', on: { session: sessionId, doc: doc.id } },
      { caller: 'cli', approver: async () => true },
    );
    expect(resGet0.ok).toBe(true);
    expect(resGet0.results?.[0]).toMatchObject({ enabled: false, gamut_warning: false, proof_profile: 'builtin:cmyk-fogra39' });

    // Enable soft-proof + gamut warning via ADR 0030 command
    const resSet = await run(
      {
        cmd: 'designer.view.proof_set',
        on: { session: sessionId, doc: doc.id },
        args: { enabled: true, gamut_warning: true, proof_profile: 'builtin:cmyk-fogra39', intent: 'perceptual', bpc: true },
      },
      { caller: 'cli', approver: async () => true },
    );
    expect(resSet.ok).toBe(true);
    expect(resSet.results?.[0]).toMatchObject({
      enabled: true,
      gamut_warning: true,
      proof_profile: 'builtin:cmyk-fogra39',
      intent: 'perceptual',
      bpc: true,
      lut_ready: true,
    });

    // Normal export remains bit-identical regardless of active soft-proof + gamut warning
    const freshAfter = A.getDoc(sessionId, doc.id)!;
    const svgAfter = await docToSvg(freshAfter, svgDeps);
    expect(svgAfter).toBe(svgBefore);

    // Cleanly toggle off via store
    await setProofView(freshAfter, { enabled: false, gamutWarning: false });
    expect(inspectProofView(freshAfter).enabled).toBe(false);
  });
});
