// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeHighPrecisionBuffer } from '../server/color-io.mjs';
import { readPngPhysDpi } from '../server/pngPhys.mjs';
import { decodeExr } from '../src/engine/color/exrCodec';
import { deleteHighPrecisionBuffer, setHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { TiledBuffer } from '../src/engine/color/tiledBuffer';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { exportPlan } from '../src/engine/design/exportJob';
import { exportDoc } from '../src/engine/design/exportRaster';
import { DEFAULT_EXPORT } from '../src/engine/design/exportSettings';
import { addPage } from '../src/engine/design/pageOps';
import { exportAllPages } from '../src/engine/design/pagesExport';
import { composePrecisionDocument } from '../src/engine/design/precisionComposition';
import type { SvgDeps } from '../src/engine/design/export';
import type { FxLayer } from '../src/engine/fx/types';
import type { RasterLayer } from '../src/engine/types';

const deps: SvgDeps = {
  rasterHref: async () => null,
  layout: () => ({ lines: [], width: 0, lineHeightPx: 0 }),
  ascent: () => 0,
};

beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    const data = new Uint8ClampedArray(w * h * 4);
    const ctx = {
      canvas: this,
      fillStyle: '#000000',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      getTransform: () => ({
        a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true,
        inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      }),
      save() {},
      restore() {},
      beginPath() {},
      rect() {},
      clip() {},
      setTransform() {},
      transform() {},
      drawImage() {
        for (let i = 0; i < data.length; i += 4) {
          data[i] = 200;
          data[i + 1] = 100;
          data[i + 2] = 50;
          data[i + 3] = 128;
        }
      },
      fillRect() {
        if (this.fillStyle === '#ffffff') {
          for (let i = 0; i < data.length; i += 4) {
            data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
          }
        }
      },
      getImageData: (_x: number, _y: number, gw: number, gh: number) => ({
        data: data.slice(0, gw * gh * 4),
        width: gw,
        height: gh,
      }),
    };
    return new Proxy(ctx, {
      get: (obj, key) => (key in obj ? obj[key as keyof typeof obj] : () => undefined),
    }) as unknown as CanvasRenderingContext2D;
  } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('B2 high-precision region, FX, Pages & 8-bit pHYs', () => {
  it('supports FX layers with explicit 8-bit notice while keeping HDR layers intact', async () => {
    const hdr: RasterLayer = {
      id: 'hdr-fx', name: 'HDR', type: 'raster', visible: true, locked: false,
      opacity: 1, blend: 'normal', x: 0, y: 0, width: 4, height: 4, pxWidth: 4, pxHeight: 4, rev: 0,
    };
    const vec = newVectorLayer('Vec', [{ type: 'rect', x: 0, y: 0, w: 4, h: 4, radius: 0, fill: '#ff0000', stroke: null, strokeWidth: 0 }]);
    const fx: FxLayer = {
      id: 'fx-1', name: 'Blur', type: 'fx', group: 'filter', visible: true, locked: false,
      opacity: 1, blend: 'normal', scope: 'layer',
      ops: [{ id: 'op-1', kind: 'blur', enabled: true, params: { radius: 1 } }],
    };
    const doc = { ...createDoc('FX Doc', 4, 4, null), layers: [hdr, vec, fx] };
    const buf = new TiledBuffer(4, 4, '32-bit-float');
    buf.setPixel(0, 0, 2.5, 0.5, 0.25, 1);
    setHighPrecisionBuffer(hdr.id, buf);
    const notices: string[] = [];
    try {
      const comp = await composePrecisionDocument(doc, undefined, {
        box: { x: 0, y: 0, w: 4, h: 4 },
        width: 4,
        height: 4,
        scale: 1,
        onNotice: (m) => notices.push(m),
      });
      expect(notices).toEqual(['FX layers were composited via an 8-bit raster pass; other layers kept full precision.']);
      expect(comp.rgba[0]).toBeGreaterThan(2.0);
    } finally {
      deleteHighPrecisionBuffer(hdr.id);
    }
  });

  it('applies region mask alpha and composites linear background underneath', async () => {
    const hdr: RasterLayer = {
      id: 'hdr-mask', name: 'HDR', type: 'raster', visible: true, locked: false,
      opacity: 1, blend: 'normal', x: 0, y: 0, width: 2, height: 2, pxWidth: 2, pxHeight: 2, rev: 0,
    };
    const doc = { ...createDoc('Mask', 2, 2, null), layers: [hdr] };
    const buf = new TiledBuffer(2, 2, '32-bit-float');
    buf.setPixel(0, 0, 1, 0, 0, 1);
    setHighPrecisionBuffer(hdr.id, buf);
    const mask = document.createElement('canvas');
    mask.width = 2; mask.height = 2;
    try {
      const comp = await composePrecisionDocument(doc, undefined, {
        box: { x: 0, y: 0, w: 2, h: 2 },
        width: 2,
        height: 2,
        scale: 1,
        mask,
        background: '#ffffff',
      });
      // Mock drawImage fills mask alpha=128 (~0.502), then white background (1,1,1,1) destination-over -> outA=1, g~0.498
      expect(comp.rgba[3]).toBeCloseTo(1, 3);
      expect(comp.rgba[1]).toBeGreaterThan(0.45);
      expect(comp.rgba[1]).toBeLessThan(0.55);
    } finally {
      deleteHighPrecisionBuffer(hdr.id);
    }
  });

  it('forwards dpi, tiffCompression, tiffQuality and scaled region in exportPlan and supports Pages in EXR', async () => {
    const fetchCalls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      fetchCalls.push(String(input));
      return new Response(new Uint8Array([0x49, 0x49, 0x2a, 0x00]), {
        status: 200,
        headers: { 'content-type': 'image/tiff', 'x-ogs-depth': '8-bit', 'x-ogs-colorspace': 'CMYK', 'x-ogs-embedded-profile': '1' },
      });
    }));

    const vec = newVectorLayer('Rect', [{ type: 'rect', x: 2, y: 2, w: 10, h: 5, radius: 0, fill: '#ff0000', stroke: null, strokeWidth: 0 }]);
    const doc = { ...createDoc('Pro', 20, 10, '#ffffff'), layers: [vec] };
    const [file] = await exportPlan(doc, {
      ...DEFAULT_EXPORT,
      format: 'tiff-cmyk',
      area: 'content',
      size: 2,
      dpi: 300,
      tiffCompression: 'jpeg',
      tiffQuality: 88,
    }, {}, deps);
    expect(file.name).toBe('Pro@2x.tiff');
    expect(fetchCalls).toHaveLength(1);
    const url = new URL(fetchCalls[0], 'http://localhost');
    expect(url.searchParams.get('width')).toBe('20');
    expect(url.searchParams.get('height')).toBe('10');
    expect(url.searchParams.get('dpi')).toBe('300');
    expect(url.searchParams.get('compression')).toBe('jpeg');
    expect(url.searchParams.get('quality')).toBe('88');

    const added = addPage(doc, { name: 'Page 2', x: 30, y: 0, width: 12, height: 8, background: null });
    const pageFiles = await exportAllPages(added.doc, { format: 'exr-float', scale: 2, renderMode: 'master' });
    expect(pageFiles.map((f) => f.name)).toEqual(['Pro-Page-1.exr', 'Pro-Page-2.exr']);
    const p2 = decodeExr(new Uint8Array(await pageFiles[1].bytes.arrayBuffer()));
    expect([p2.width, p2.height]).toEqual([24, 16]);
  });

  it('injects real pHYs DPI chunk on 8-bit PNG exportDoc', async () => {
    const realPng = await encodeHighPrecisionBuffer({
      rawRgba16: new Uint16Array([65535, 0, 0, 65535]),
      width: 1,
      height: 1,
      format: 'png16',
      embedProfile: false,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb) {
      cb(new NodeBlob([Uint8Array.from(realPng.buffer)], { type: 'image/png' }) as unknown as Blob);
    });
    const doc = createDoc('Png8', 1, 1, '#ffffff');
    const out = await exportDoc(doc, 'image/png', { width: 1, height: 1, box: { x: 0, y: 0, w: 1, h: 1 }, scale: 1, dpi: 300 });
    const bytes = new Uint8Array(await out.arrayBuffer());
    expect(Math.round(readPngPhysDpi(bytes) ?? 0)).toBe(300);
  });
});
