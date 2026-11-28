import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blobDb } from '../src/lib/idb';
import { developSceneLinear, getDevelopLayerRecord, importDevelopSource, updateDevelopSettings } from '../src/engine/color/developEngine';
import { decodeExr, encodeExr, EXR_CHROMATICITIES_P3 } from '../src/engine/color/exrCodec';
import { getHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { decodeDng, encodeSyntheticDng } from '../src/engine/color/rawDecode';
import { applyViewTransformRgba8, evalViewTransformRgb, VIEW_TRANSFORM_CATALOG } from '../src/engine/color/viewTransform';
import { run } from '../src/engine/commands';
import * as A from '../src/engine/design/actions';
import { useStore } from '../src/store/store';

function makeSession() {
  const id = `sess_dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  useStore.setState((s) => ({
    activeSessionId: id,
    sessions: {
      ...s.sessions,
      [id]: {
        id,
        title: 'Develop Test',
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

function readLayerFloat(layerId: string, w: number, h: number): Float32Array {
  const tb = getHighPrecisionBuffer(layerId)!;
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = tb.getPixel(x, y);
      const idx = (y * w + x) * 4;
      out[idx] = r; out[idx + 1] = g; out[idx + 2] = b; out[idx + 3] = a;
    }
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

/** Builds a 16x16 scene-linear HDR ramp with neutral patches + unclipped highlights up to 6.0 linear (> +2.5 EV). */
function makeHdrSyntheticScene(w = 16, h = 16): Float32Array {
  const rgba = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      // Left half: neutral 0.18 mid-gray; right half: HDR highlight gradient 1.5 .. 6.0 (unclipped above 1.0!)
      const val = x < w / 2 ? 0.18 : 1.5 + ((x - w / 2) / (w / 2 - 1)) * 4.5;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 1;
    }
  }
  return rgba;
}

describe('T5 RAW/EXR non-destructive development & Standard/AgX/ACES view transforms', () => {
  beforeEach(() => {
    const blobs = new Map<string, Blob>();
    vi.spyOn(blobDb, 'set').mockImplementation(async (key, blob) => { blobs.set(key, blob); });
    vi.spyOn(blobDb, 'get').mockImplementation(async (key) => blobs.get(key));
    useStore.setState({ sessions: {}, activeSessionId: '' });
  });

  it('imports two variants of one synthetic 16-bit DNG with identical sourceHash and recovers unclipped highlights at -3 EV', async () => {
    const hdr = makeHdrSyntheticScene(16, 16);
    const dngBytes = encodeSyntheticDng(hdr, 16, 16, { baselineExposureEv: 3.0 });
    const decoded = decodeDng(dngBytes);
    expect(decoded.width).toBe(16);
    expect(decoded.height).toBe(16);
    // Unclipped highlight on right edge exceeds 1.0 in scene-linear!
    const rightPeak = decoded.rgba[(8 * 16 + 15) * 4];
    expect(rightPeak).toBeGreaterThan(4.0);

    const sessionId = makeSession();
    const doc = A.newBlankDoc(sessionId, { label: 'RAW Variants', width: 16, height: 16, background: '#000000' });

    const v1 = await importDevelopSource(sessionId, doc.id, dngBytes, {
      name: 'Variant 0 EV',
      format: 'dng',
      settings: { exposureEv: 0, viewTransform: 'standard-srgb-v1' },
    });
    const v2 = await importDevelopSource(sessionId, doc.id, dngBytes, {
      name: 'Variant -3 EV',
      format: 'dng',
      settings: { exposureEv: -3, viewTransform: 'agx-inset-v1' },
    });

    // Both variants reference the exact same immutable SHA-256 source
    expect(v1.settings.sourceHash).toBe(v2.settings.sourceHash);
    expect(v1.settings.sourceHash).toHaveLength(64);

    // At 0 EV under Standard sRGB, the 1.5..6.0 HDR highlight ramp clips to 255
    const buf1 = readLayerFloat(v1.layer, 16, 16);
    const buf2 = readLayerFloat(v2.layer, 16, 16);
    const std0 = applyViewTransformRgba8(buf1, 'standard-srgb-v1');
    const recMinus3 = applyViewTransformRgba8(buf2, 'standard-srgb-v1');
    // Standard at 0 EV clips both x=10 and x=15 to 255
    expect(std0[(8 * 16 + 10) * 4]).toBe(255);
    expect(std0[(8 * 16 + 15) * 4]).toBe(255);
    // Pulling down -3 EV recovers distinct unclipped detail between x=10 and x=15!
    expect(recMinus3[(8 * 16 + 10) * 4]).toBeLessThan(recMinus3[(8 * 16 + 15) * 4]);
    expect(recMinus3[(8 * 16 + 15) * 4]).toBeLessThan(250);
  });

  it('delivers distinct named versioned Standard, AgX, and ACES view transforms on HDR > 1.0 highlights', () => {
    expect(VIEW_TRANSFORM_CATALOG['standard-srgb-v1'].version).toContain('IEC');
    expect(VIEW_TRANSFORM_CATALOG['agx-inset-v1'].version).toContain('AgX');
    expect(VIEW_TRANSFORM_CATALOG['aces-1.3-odt-srgb-v1'].version).toContain('ACES 1.3');

    const [sr] = evalViewTransformRgb(3.0, 1.2, 0.4, 'standard-srgb-v1');
    const [ar, ag] = evalViewTransformRgb(3.0, 1.2, 0.4, 'agx-inset-v1');
    const [cr, cg] = evalViewTransformRgb(3.0, 1.2, 0.4, 'aces-1.3-odt-srgb-v1');

    // Standard hard-clips 3.0 to 1.0; AgX and ACES roll off smoothly < 1.0 and differ cleanly
    expect(sr).toBeCloseTo(1, 6);
    expect(ar).toBeLessThan(1);
    expect(cr).toBeLessThan(1);
    expect(Math.abs(ar - cr) + Math.abs(ag - cg)).toBeGreaterThan(0.02);
  });

  it('preserves scene-linear EXR values > 1.0 + chromaticities and supports ADR 0030 develop commands', async () => {
    const hdr = makeHdrSyntheticScene(8, 8);
    const exrBytes = encodeExr(hdr, 8, 8, { pixelType: 'float', compress: true, chromaticities: EXR_CHROMATICITIES_P3 });
    const decoded = decodeExr(exrBytes);
    expect(decoded.pixelType).toBe('float');
    expect(decoded.chromaticities?.redX).toBeCloseTo(0.68, 4);
    expect(decoded.rgba[(4 * 8 + 7) * 4]).toBeCloseTo(6.0, 3);

    const sessionId = makeSession();
    const doc = A.newBlankDoc(sessionId, { label: 'EXR Master', width: 8, height: 8, background: '#000000' });
    const b64 = toBase64(exrBytes);

    const imp = await run(
      {
        cmd: 'designer.develop.import_raw',
        on: { session: sessionId, doc: doc.id },
        args: { base64: b64, name: 'HDR Plate', format: 'exr', view_transform: 'aces-1.3-odt-srgb-v1' },
      },
      { caller: 'cli', approver: async () => true },
    );
    expect(imp.ok).toBe(true);
    const layerId = (imp.results?.[0] as { layer: string }).layer;

    const upd = await run(
      {
        cmd: 'designer.develop.set',
        on: { session: sessionId, doc: doc.id },
        args: { layer: layerId, exposure_ev: -2.0, highlights: -40, contrast: 15, view_transform: 'agx-inset-v1' },
      },
      { caller: 'cli', approver: async () => true },
    );
    expect(upd.ok).toBe(true);
    expect(upd.results?.[0]).toMatchObject({
      layer: layerId,
      settings: { exposureEv: -2, highlights: -40, contrast: 15, viewTransform: 'agx-inset-v1' },
    });

    const ins = await run(
      { cmd: 'designer.develop.inspect', on: { session: sessionId, doc: doc.id }, args: { layer: layerId } },
      { caller: 'cli', approver: async () => true },
    );
    expect(ins.ok).toBe(true);
    expect(getDevelopLayerRecord(layerId)?.settings.viewTransform).toBe('agx-inset-v1');

    // Pure scene-linear master stays > 1.0 before display view transform
    const rawDev = developSceneLinear(hdr, {
      version: 1,
      sourceHash: 'abc',
      sourceFormat: 'exr',
      exposureEv: 0,
      temperatureK: 6500,
      tint: 0,
      highlights: 0,
      shadows: 0,
      contrast: 0,
      viewTransform: 'agx-inset-v1',
    });
    expect(rawDev[(4 * 8 + 7) * 4]).toBeGreaterThan(5.5);

    await updateDevelopSettings(sessionId, doc.id, layerId, { exposureEv: 1.5 });
    expect(getDevelopLayerRecord(layerId)?.settings.exposureEv).toBe(1.5);
  });
});
