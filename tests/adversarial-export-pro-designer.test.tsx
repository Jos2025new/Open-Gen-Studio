// @vitest-environment jsdom
import { createServer } from 'node:http';
import sharp from 'sharp';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  blobDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

const mocks = vi.hoisted(() => ({
  composeSpy: vi.fn(),
  previewSpy: vi.fn(),
}));

vi.mock('../src/engine/design/precisionComposition', async (orig) => {
  const actual = await orig<typeof import('../src/engine/design/precisionComposition')>();
  return {
    ...actual,
    composePrecisionDocument: (...args: Parameters<typeof actual.composePrecisionDocument>) => {
      mocks.composeSpy(...args);
      return actual.composePrecisionDocument(...args);
    },
  };
});

vi.mock('../src/engine/design/exportDesign', async (orig) => ({
  ...(await orig<typeof import('../src/engine/design/exportDesign')>()),
  prepareDesignPreview: (...args: unknown[]) => {
    mocks.previewSpy(...args);
    return new Promise<HTMLCanvasElement>(() => undefined);
  },
}));

import { createColorIoMiddleware, encodeHighPrecisionBuffer } from '../server/color-io.mjs';
import { injectPngPhys, readPngPhysDpi } from '../server/pngPhys.mjs';
import { deleteHighPrecisionBuffer, setHighPrecisionBuffer } from '../src/engine/color/highPrecisionStore';
import { TiledBuffer } from '../src/engine/color/tiledBuffer';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { validateExport } from '../src/engine/design/exportJob';
import { DEFAULT_EXPORT, type ExportSettings } from '../src/engine/design/exportSettings';
import { addPage } from '../src/engine/design/pageOps';
import { exportSinglePage } from '../src/engine/design/pagesExport';
import { setSelection } from '../src/engine/design/pixelSelection';
import { composePrecisionDocument } from '../src/engine/design/precisionComposition';
import type { FxLayer } from '../src/engine/fx/types';
import type { RasterLayer } from '../src/engine/types';
import { ExportPanel } from '../src/components/designer/ExportPanel';
import { NewDocumentDialog } from '../src/components/designer/NewDocumentDialog';
import { GuidesModule, ToolModule, TransformModule } from '../src/components/designer/PanelExtraModules';
import { PropertiesModule } from '../src/components/designer/PropertiesModule';
import { PANEL_LAYOUT_KEY, readStoredPanelLayout } from '../src/components/designer/panelModules';
import { newSession, setSettings, setUi, useStore } from '../src/store/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function mountUi(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => { root!.render(node); });
  return host;
}

const click = (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  act(() => { (el as HTMLElement).click(); });
};

function setInput(el: HTMLInputElement, val: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, val);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function countChunks(png: Uint8Array, type: string): number {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let count = 0;
  while (pos + 12 <= png.byteLength) {
    const len = view.getUint32(pos, false);
    const tag = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    if (tag === type) count++;
    pos += 12 + len;
  }
  return count;
}

function installCanvasMock() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    const data = new Uint8ClampedArray(w * h * 4);
    const ctx = {
      canvas: this,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      filter: 'none',
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {
        for (let i = 0; i < data.length; i += 4) { data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255; }
      },
      drawImage() {
        for (let i = 0; i < data.length; i += 4) { data[i] = 180; data[i + 1] = 90; data[i + 2] = 45; data[i + 3] = 255; }
      },
      getImageData: (_x: number, _y: number, gw: number, gh: number) => ({
        data: data.slice(0, gw * gh * 4),
        width: gw,
        height: gh,
      }),
    };
    return new Proxy(ctx, { get: (o, k) => (k in o ? o[k as keyof typeof o] : () => undefined) }) as unknown as CanvasRenderingContext2D;
  } as never);
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  useStore.setState({ sessions: {}, activeSessionId: '' });
});

afterEach(() => {
  if (root) { act(() => { root!.unmount(); }); root = null; }
  host?.remove();
  host = null;
  document.body.innerHTML = '';
  localStorage.clear();
  setSettings({ designExportPresets: [], designExportPinned: [] });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mocks.composeSpy.mockReset();
  mocks.previewSpy.mockReset();
});

describe('1. server/pngPhys.mjs adversarial', () => {
  it('returns corrupt/truncated/no-IHDR PNGs and invalid DPI inputs intact without crashing', async () => {
    const valid = (await encodeHighPrecisionBuffer({
      rawRgba16: new Uint16Array([65535, 0, 0, 65535]),
      width: 1,
      height: 1,
      format: 'png16',
      embedProfile: false,
    })).buffer;

    const corrupt = new Uint8Array([0, 1, 2, 3, 4, 5]);
    const empty = new Uint8Array(0);
    const truncatedSig = valid.subarray(0, 8);
    const truncatedIhdr = valid.subarray(0, 20);
    const wrongIhdrLen = Uint8Array.from(valid);
    wrongIhdrLen[11] = 12;
    const noIhdr = Uint8Array.from(valid);
    noIhdr[12] = 0x74; // tEXt instead of IHDR
    const truncatedChunk = Uint8Array.from([...valid.subarray(0, 33), 0, 0, 0, 10, 0x74, 0x45, 0x58, 0x74]);
    const hugeChunkLen = Uint8Array.from([...valid.subarray(0, 33), 0xff, 0xff, 0xff, 0xff, 0x74, 0x45, 0x58, 0x74, 0, 0, 0, 0]);

    for (const badBytes of [corrupt, empty, truncatedSig, truncatedIhdr, wrongIhdrLen, noIhdr, truncatedChunk, hugeChunkLen]) {
      expect(injectPngPhys(badBytes, 300)).toBe(badBytes);
      expect(readPngPhysDpi(badBytes)).toBeNull();
    }
    for (const badDpi of [0, -10, NaN, Infinity, -Infinity, 1e305]) {
      expect(injectPngPhys(valid, badDpi)).toBe(valid);
    }
    // Non-meter pHYs unit (unit=0) yields null on read
    const nonMeter = Uint8Array.from(injectPngPhys(valid, 72));
    nonMeter[33 + 16] = 0;
    expect(readPngPhysDpi(nonMeter)).toBeNull();
  });

  it('replaces an existing 72 DPI pHYs chunk with 300 DPI leaving exactly 1 pHYs chunk', async () => {
    const base = (await encodeHighPrecisionBuffer({
      rawRgba16: new Uint16Array([0, 65535, 0, 65535]),
      width: 1,
      height: 1,
      format: 'png16',
      embedProfile: true,
      dpi: 72,
    })).buffer;
    expect(countChunks(base, 'pHYs')).toBe(1);
    expect(Math.round(readPngPhysDpi(base) ?? 0)).toBe(72);

    const updated = injectPngPhys(base, 300);
    expect(countChunks(updated, 'pHYs')).toBe(1);
    const dpi = readPngPhysDpi(updated);
    expect(dpi).not.toBeNull();
    expect(Math.abs(dpi! - 300)).toBeLessThan(0.1);
    expect((await sharp(updated).metadata()).density).toBe(300);

    // Cross-realm Buffer (where `buf instanceof Uint8Array` can be false in jsdom) still works
    const nodeBuf = (globalThis as unknown as { Buffer: { from(u: Uint8Array): Uint8Array } }).Buffer.from(base);
    expect(Math.round(readPngPhysDpi(nodeBuf) ?? 0)).toBe(72);
    expect(Math.abs((readPngPhysDpi(injectPngPhys(nodeBuf, 300)) ?? 0) - 300)).toBeLessThan(0.1);
  });
});

describe('2. server/color-io.mjs adversarial (real sharp)', () => {
  const u16 = new Uint16Array(4 * 4 * 4).fill(40000);

  it('rejects tiff16 + jpeg explicitly (no silent 8-bit downgrade) and validates tiff16 none/lzw/deflate', async () => {
    await expect(
      encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff16', compression: 'jpeg', dpi: 300 }),
    ).rejects.toThrow(/8-bit CMYK TIFF/);

    for (const compression of ['none', 'lzw', 'deflate'] as const) {
      const res = await encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff16', compression, dpi: 300 });
      const meta = await sharp(res.buffer).metadata();
      expect(meta.format).toBe('tiff');
      expect(meta.depth).toBe('ushort');
      expect(meta.channels).toBe(4);
      expect(meta.density).toBe(300);
    }
  });

  it('encodes tiff-cmyk with lzw and jpeg(80) preserving CMYK space, FOGRA39 ICC > 100 KB, and 300 DPI', async () => {
    for (const [compression, extra] of [['lzw', {}], ['jpeg', { quality: 80 }]] as const) {
      const res = await encodeHighPrecisionBuffer({
        rawRgba16: u16, width: 4, height: 4, format: 'tiff-cmyk', compression, dpi: 300, ...extra,
      });
      const meta = await sharp(res.buffer).metadata();
      expect(meta.format).toBe('tiff');
      expect(meta.space).toBe('cmyk');
      expect(meta.channels).toBe(4);
      expect(meta.icc?.length).toBeGreaterThan(100 * 1024);
      expect(meta.density).toBe(300);
    }
  });

  it('encodes png16 at 300 DPI with pHYs and embedded ICC profile', async () => {
    for (const destinationProfile of ['builtin:srgb', 'builtin:display-p3'] as const) {
      const res = await encodeHighPrecisionBuffer({
        rawRgba16: u16, width: 4, height: 4, format: 'png16', destinationProfile, embedProfile: true, dpi: 300,
      });
      const dpi = readPngPhysDpi(res.buffer);
      expect(dpi).not.toBeNull();
      expect(Math.abs(dpi! - 300)).toBeLessThan(0.1);
      const meta = await sharp(res.buffer).metadata();
      expect(meta.depth).toBe('ushort');
      expect(meta.density).toBe(300);
      expect(meta.icc?.length).toBeGreaterThan(0);
    }
  });

  it('rejects out-of-range dpi, bogus compression, and invalid JPEG quality in both buffer API and HTTP middleware', async () => {
    await expect(encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'png16', dpi: 0 })).rejects.toThrow(/DPI/);
    await expect(encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'png16', dpi: 9999 })).rejects.toThrow(/DPI/);
    await expect(encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff16', compression: 'bogus' as never })).rejects.toThrow(/compression/);
    await expect(encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff-cmyk', compression: 'jpeg', quality: 0 })).rejects.toThrow(/quality/);
    await expect(encodeHighPrecisionBuffer({ rawRgba16: u16, width: 4, height: 4, format: 'tiff-cmyk', compression: 'jpeg', quality: 101 })).rejects.toThrow(/quality/);

    let middleware: ReturnType<typeof createColorIoMiddleware>;
    const server = createServer((req, res) => { void middleware(req, res, () => { res.statusCode = 404; res.end(); }); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as { port: number };
      middleware = createColorIoMiddleware({ port: addr.port });
      const origin = `http://127.0.0.1:${addr.port}`;
      for (const query of [
        'format=png16&dpi=0',
        'format=png16&dpi=9999',
        'format=tiff16&compression=bogus',
        'format=tiff-cmyk&compression=jpeg&quality=0',
        'format=tiff-cmyk&compression=jpeg&quality=101',
        'format=tiff16&compression=jpeg',
      ]) {
        const res = await fetch(`${origin}/x/io/encode?width=4&height=4&${query}`, {
          method: 'POST', headers: { origin }, body: u16.buffer,
        });
        expect(res.status).toBe(400);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(resolve));
    }
  });
});

describe('3. exportJob.ts + pagesExport.ts adversarial bounds & scopes', () => {
  const s = (over: Partial<ExportSettings> = {}): ExportSettings => ({ ...DEFAULT_EXPORT, ...over });

  it('enforces 8192 px & 512 MiB caps while accepting A3 and A2 at 300 DPI', () => {
    for (const format of ['png16', 'tiff16'] as const) {
      expect(() => validateExport(createDoc('TooWide', 8193, 100), s({ format }), {})).toThrow(/8192/);
      expect(() => validateExport(createDoc('Over512', 4500, 4500), s({ format, size: 2 }), {})).toThrow(/8192|512 MiB/);
      expect(() => validateExport(createDoc('A3', 3508, 4961), s({ format }), {})).not.toThrow();
      expect(() => validateExport(createDoc('A2', 4961, 7016), s({ format }), {})).not.toThrow();
    }
  });

  it('allows Drawing, Selection, Layer and size:2 for pro raster formats while restricting pdfx4 to canvas 1x', () => {
    const vec = newVectorLayer('Rect', [{ type: 'rect', x: 5, y: 5, w: 30, h: 20, radius: 0, fill: '#f00', stroke: null, strokeWidth: 0 }]);
    const doc = { ...createDoc('Scopes', 100, 80), layers: [vec], activeLayerId: vec.id };
    const sel = { points: [[0, 0], [40, 0], [40, 40], [0, 40]] as Array<[number, number]>, inverted: false };
    const objects = [{ layerId: vec.id, ids: [vec.shapes[0].id] }];
    setSelection(doc.id, sel);
    try {
      for (const format of ['tiff16', 'png16', 'exr-half'] as const) {
        for (const area of ['content', 'selection', 'objects', 'layer'] as const) {
          expect(() => validateExport(doc, s({ format, area, size: 2 }), { layerId: vec.id, selection: sel, objects })).not.toThrow();
        }
      }
      expect(() => validateExport(doc, s({ format: 'pdfx4', area: 'canvas', size: 1 }), {})).not.toThrow();
      expect(() => validateExport(doc, s({ format: 'pdfx4', area: 'content', size: 1 }), {})).toThrow(/Professional PDF\/X-4/);
      expect(() => validateExport(doc, s({ format: 'pdfx4', area: 'layer', size: 1 }), { layerId: vec.id })).toThrow(/Professional PDF\/X-4/);
      expect(() => validateExport(doc, s({ format: 'pdfx4', area: 'selection', size: 1 }), {})).toThrow(/Professional PDF\/X-4/);
      expect(() => validateExport(doc, s({ format: 'pdfx4', area: 'canvas', size: 2 }), {})).toThrow(/Professional PDF\/X-4/);
    } finally {
      setSelection(doc.id, null);
    }
  });

  it('exportSinglePage rejects > 8192 px, > 512 MiB, and tiff16 + jpeg before composing', async () => {
    const base = createDoc('Pages', 100, 100);
    const wide = addPage(base, { name: 'Wide', width: 8193, height: 100 });
    const big = addPage(wide.doc, { name: 'Big', width: 5000, height: 5000 });

    await expect(exportSinglePage(big.doc, wide.page.id, { format: 'png16' })).rejects.toThrow(/8192/);
    await expect(exportSinglePage(big.doc, big.page.id, { format: 'tiff16', scale: 2 })).rejects.toThrow(/8192|512 MiB/);
    await expect(exportSinglePage(big.doc, undefined, { format: 'tiff16', tiffCompression: 'jpeg' })).rejects.toThrow(/CMYK TIFF/);
    expect(mocks.composeSpy).not.toHaveBeenCalled();
  });
});

describe('4. precisionComposition.ts adversarial', () => {
  it('aborts immediately when signal is already aborted without composing', async () => {
    const doc = createDoc('Abort', 20, 20);
    const ac = new AbortController();
    ac.abort('cancelled');
    await expect(composePrecisionDocument(doc, undefined, {
      box: { x: 0, y: 0, w: 20, h: 20 }, width: 20, height: 20, scale: 1, signal: ac.signal,
    })).rejects.toBe('cancelled');
  });

  it('handles clip and below FX layers without throwing and emits explicit onNotice', async () => {
    installCanvasMock();
    const hdr: RasterLayer = {
      id: 'hdr-1', name: 'HDR', type: 'raster', visible: true, locked: false,
      opacity: 1, blend: 'normal', x: 0, y: 0, width: 8, height: 8, pxWidth: 8, pxHeight: 8, rev: 0,
    };
    const vec = newVectorLayer('Rect', [{ type: 'rect', x: 0, y: 0, w: 8, h: 8, radius: 0, fill: '#f00', stroke: null, strokeWidth: 0 }]);
    const clipFx: FxLayer = {
      id: 'fx-clip', name: 'Blur', type: 'fx', group: 'filter', visible: true, locked: false,
      opacity: 1, blend: 'normal', scope: 'layer', ops: [{ id: 'o1', kind: 'blur', enabled: true, params: { radius: 1 } }],
    };
    const belowFx: FxLayer = {
      id: 'fx-below', name: 'Bright', type: 'fx', group: 'filter', visible: true, locked: false,
      opacity: 1, blend: 'normal', scope: 'below', ops: [{ id: 'o2', kind: 'brightness', enabled: true, params: { amount: 1.2 } }],
    };
    const doc = { ...createDoc('FX', 8, 8, null), layers: [vec, clipFx, belowFx, hdr] };
    const buf = new TiledBuffer(8, 8, '32-bit-float');
    buf.setPixel(0, 0, 3.0, 0.4, 0.2, 1);
    setHighPrecisionBuffer(hdr.id, buf);
    const notices: string[] = [];
    try {
      const res = await composePrecisionDocument(doc, undefined, {
        box: { x: 0, y: 0, w: 8, h: 8 }, width: 8, height: 8, scale: 1, onNotice: (m) => notices.push(m),
      });
      expect(notices).toEqual(['FX layers were composited via an 8-bit raster pass; other layers kept full precision.']);
      expect(res.rgba[0]).toBeGreaterThan(2.5);

      // Clip FX directly on HDR layer also runs without throwing and emits the notice
      const directNotices: string[] = [];
      await composePrecisionDocument({ ...doc, layers: [hdr, clipFx] }, undefined, {
        box: { x: 0, y: 0, w: 8, h: 8 }, width: 8, height: 8, scale: 1, onNotice: (m) => directNotices.push(m),
      });
      expect(directNotices).toEqual(['FX layers were composited via an 8-bit raster pass; other layers kept full precision.']);
    } finally {
      deleteHighPrecisionBuffer(hdr.id);
    }
  });

  it('produces exact width × height for cropped region box at scale: 2', async () => {
    installCanvasMock();
    const vec = newVectorLayer('Rect', [{ type: 'rect', x: 10, y: 20, w: 15, h: 12, radius: 0, fill: '#0f0', stroke: null, strokeWidth: 0 }]);
    const doc = { ...createDoc('Crop', 100, 100, '#ffffff'), layers: [vec] };
    const res = await composePrecisionDocument(doc, undefined, {
      box: { x: 10, y: 20, w: 15, h: 12 }, width: 30, height: 24, scale: 2,
    });
    expect(res.width).toBe(30);
    expect(res.height).toBe(24);
    expect(res.rgba.length).toBe(30 * 24 * 4);
  });
});

describe('5. ExportPanel + NewDocumentDialog UI adversarial', () => {
  const vec = newVectorLayer('Rect', [{ type: 'rect', x: 0, y: 0, w: 60, h: 40, radius: 0, fill: '#09f', stroke: null, strokeWidth: 0 }]);
  const doc = { ...createDoc('UI', 120, 80), layers: [vec], activeLayerId: vec.id };
  const btn = (label: string) =>
    [...document.body.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === label || b.getAttribute('aria-label')?.startsWith(`${label} · `) || b.querySelector('.opt-label')?.textContent === label,
    );
  const pick = (label: string, opt: string) => {
    click(btn(label));
    click([...document.body.querySelectorAll('[role="option"]')].find((e) => e.textContent?.startsWith(opt)));
  };

  it('normalizes tiff-cmyk(jpeg) -> tiff16(lzw), preserves pixel geometry on DPI change, and avoids duplicate PDF Print shop options', () => {
    mountUi(createElement(ExportPanel, { sessionId: 's', doc }));
    click([...document.body.querySelectorAll('[aria-label="Export mode"] [role="tab"]')].find((b) => b.textContent?.trim() === 'Advance'));

    // 1) tiff-cmyk + jpeg -> tiff16 normalizes to lzw with zero validation errors
    pick('Format', 'TIFF CMYK');
    click(document.querySelector('[aria-label="Format options"]'));
    pick('TIFF compression', 'JPEG');
    click(document.querySelector('[aria-label="Format options"]'));
    pick('Format', 'TIFF 16-bit');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(( [...document.querySelectorAll('button[type="submit"]')].find((b) => b.textContent === 'Export') as HTMLButtonElement).disabled).toBe(false);
    click(document.querySelector('[aria-label="Format options"]'));
    expect(btn('TIFF compression')?.textContent).toContain('LZW');
    click(document.querySelector('[aria-label="Format options"]'));

    // 2) Changing DPI does not alter geometry width/height
    const wInput = document.querySelector('input[aria-label="Export width"]') as HTMLInputElement;
    const hInput = document.querySelector('input[aria-label="Export height"]') as HTMLInputElement;
    const dpiInput = document.querySelector('input[aria-label="Export DPI"]') as HTMLInputElement;
    expect([wInput.value, hInput.value]).toEqual(['120', '80']);
    act(() => { setInput(dpiInput, '300'); });
    expect([wInput.value, hInput.value]).toEqual(['120', '80']);
    expect(document.querySelector('.new-doc-preview-caption')?.textContent).toContain('120 × 80 px');

    // 3) PDF Print shop Format options popover does not duplicate Bleed, Crop marks or Raster resolution
    click(document.querySelector('button[aria-label="Export preset"]'));
    click([...document.body.querySelectorAll('.export-preset-tabs [role="tab"]')].find((b) => b.textContent?.trim() === 'Print'));
    click([...document.body.querySelectorAll('[role="option"]')].find((e) => e.textContent?.includes('Print shop')));
    expect(document.querySelectorAll('input[aria-label="Bleed"]')).toHaveLength(1);
    expect(document.querySelectorAll('input[aria-label="Raster resolution"]')).toHaveLength(1);
    expect([...document.querySelectorAll('[role="switch"]')].filter((el) => el.textContent?.includes('Crop marks'))).toHaveLength(1);

    click(document.querySelector('[aria-label="Format options"]'));
    const pop = document.querySelector('.export-fmt-opts-pop')!;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('input[aria-label="Bleed"]')).toBeNull();
    expect(pop.querySelector('input[aria-label="Raster resolution"]')).toBeNull();
    expect(pop.textContent).not.toContain('Crop marks');
    expect(document.querySelectorAll('input[aria-label="Bleed"]')).toHaveLength(1);
    expect(document.querySelectorAll('input[aria-label="Raster resolution"]')).toHaveLength(1);
  });

  it('NewDocumentDialog Escape closes only the open popover while keeping the modal open', () => {
    const sid = newSession();
    const onClose = vi.fn();
    mountUi(createElement(NewDocumentDialog, { open: true, sessionId: sid, onClose }));

    click(document.querySelector('button[aria-label="Color tag"]'));
    expect(document.querySelector('[role="dialog"][aria-label="Color tag"]')).not.toBeNull();

    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(document.querySelector('[role="dialog"][aria-label="Color tag"]')).toBeNull();
    expect(document.querySelector('[role="dialog"][aria-label="New document"]')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('6. panelModules + PropertiesModule + TransformModule + GuidesModule + ToolModule', () => {
  it('normalizes legacy localStorage layout without guides and preserves floating.transform', () => {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify({
      railOrder: ['navigator', 'pages', 'layers', 'transform'],
      dockedOrder: ['navigator', 'layers', 'transform'],
      openModules: ['navigator', 'transform'],
      floating: { transform: { x: 120, y: 84, w: 290, h: 360, z: 3, pinned: true } },
    }));
    const layout = readStoredPanelLayout();
    expect(layout.railOrder).toContain('guides');
    expect(layout.dockedOrder).toContain('guides');
    expect(layout.floating.transform).toEqual({ x: 120, y: 84, w: 290, h: 360, z: 1, pinned: true });
  });

  it('splits TransformModule, GuidesModule, PropertiesModule and ToolModule cleanly without duplicate #designer-align-panel', () => {
    const sid = newSession();
    const vec = newVectorLayer('Rect', [{ type: 'rect', x: 10, y: 10, w: 50, h: 40, radius: 0, fill: '#f00', stroke: null, strokeWidth: 0 }]);
    const doc = { ...createDoc('Panels', 200, 200), layers: [vec], activeLayerId: vec.id };
    setUi({ tool: 'move' });

    const el = mountUi(createElement('div', null,
      createElement('div', { id: 't-mod' }, createElement(TransformModule, { sessionId: sid, doc })),
      createElement('div', { id: 'g-mod' }, createElement(GuidesModule, { sessionId: sid, doc })),
      createElement('div', { id: 'p-mod' }, createElement(PropertiesModule, { sessionId: sid, doc })),
      createElement('div', { id: 'tool-mod' }, createElement(ToolModule, { sessionId: sid, doc, selectedCurve: null })),
    ));

    const tMod = el.querySelector('#t-mod')!;
    expect(tMod.querySelector('[data-testid="live-crop-btn"]')).not.toBeNull();
    expect(tMod.querySelector('#designer-align-panel')).toBeNull();
    expect(tMod.querySelector('.geometry')).toBeNull();
    expect(tMod.textContent).not.toContain('Show guides');

    const gMod = el.querySelector('#g-mod')!;
    expect(gMod.textContent).toContain('Show rulers');
    expect(gMod.textContent).toContain('Show guides');

    const pMod = el.querySelector('#p-mod')!;
    expect(pMod.querySelector('.geometry')).not.toBeNull();
    expect(pMod.querySelectorAll('.xywh-cell')).toHaveLength(4);
    expect(pMod.querySelector('#designer-align-panel')).not.toBeNull();
    expect(pMod.textContent).not.toContain('Geometry in Transform & Page');

    const toolMod = el.querySelector('#tool-mod')!;
    expect(toolMod.querySelector('#designer-align-panel')).toBeNull();
    expect(el.querySelectorAll('#designer-align-panel')).toHaveLength(1);
  });
});
