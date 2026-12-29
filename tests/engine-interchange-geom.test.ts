// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { TextLayer, VectorLayer } from '../src/engine/types';

vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined },
  cacheDb: { get: async () => undefined },
  blobDb: { set: async () => undefined },
}));

import { importSvg } from '../src/engine/design/svgImport';
import type { Rasterizer } from '../src/engine/design/svgImport/rasterize';
import { createDoc, newVectorLayer } from '../src/engine/design/doc';
import { MAX_PATH_LENGTH } from '../src/engine/design/path';
import { pasteSvgText } from '../src/engine/design/objectClipboard';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { useStore } from '../src/store/store';
import { exportDocToSearchablePdf } from '../src/engine/pdf/pdfSelectableExport';
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { unzlibSync } from 'fflate';

function fakeRasterizer(calls: Array<{ reasons: string[]; text: boolean }> = []): Rasterizer {
  return async (item) => {
    calls.push({ reasons: item.reasons, text: item.text });
    const w = Math.max(1, Math.ceil(item.hint.w || 16));
    const h = Math.max(1, Math.ceil(item.hint.h || 16));
    return { box: item.hint, canvas: { width: w, height: h } as HTMLCanvasElement, engine: 'browser' };
  };
}

describe('Engine interchange: long external QR paths & objectBoundingBox gradients', () => {
  it('splits external compound <path> > 20k chars into editable chunks instead of rasterizing', async () => {
    const parts: string[] = [];
    for (let r = 0; r < 25; r++) {
      for (let c = 0; c < 25; c++) {
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const bigD = parts.join(' ');
    expect(bigD.length).toBeGreaterThan(MAX_PATH_LENGTH);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><path d="${bigD}" fill="#000000"/></svg>`;
    const res = await importSvg(svg, 'ext-qr', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    const vec = res.doc.layers[0] as VectorLayer;
    expect(vec.shapes.length).toBeGreaterThan(1);
    for (const s of vec.shapes) {
      expect(s.type).toBe('path');
      expect((s.d ?? '').length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
    }
  });

  it('keeps nonzero opposite-winding outer+hole subpaths atomic when splitting > 20k compound paths', async () => {
    const parts: string[] = ['M 0 0 L 40 0 L 40 40 L 0 40 Z'];
    for (let i = 0; i < 600; i++) {
      const x = 60 + (i % 30) * 12;
      const y = Math.floor(i / 30) * 12;
      parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
    }
    parts.push('M 10 10 L 10 30 L 30 30 L 30 10 Z');
    const bigD = parts.join(' ');
    expect(bigD.length).toBeGreaterThan(MAX_PATH_LENGTH);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><path d="${bigD}" fill="#000000"/></svg>`;
    const res = await importSvg(svg, 'nonzero-hole', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    const vec = res.doc.layers[0] as VectorLayer;
    expect(vec.shapes.length).toBeGreaterThan(1);
    const outerChunk = vec.shapes.find((s) => (s.d ?? '').includes('M 0 0 L 40 0'));
    expect(outerChunk).toBeDefined();
    expect(outerChunk!.d).toContain('M 10 10 L 10 30 L 30 30 L 30 10 Z');
  });

  it('handles large evenodd QR (> 100 KB, ~2500 subpaths + concentric finders) quickly', async () => {
    const parts: string[] = [
      'M 0 0 L 70 0 L 70 70 L 0 70 Z',
      'M 10 10 L 60 10 L 60 60 L 10 60 Z',
      'M 20 20 L 50 20 L 50 50 L 20 50 Z',
    ];
    for (let r = 0; r < 52; r++) {
      for (let c = 0; c < 52; c++) {
        if (r < 8 && c < 8) continue;
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const hugeD = parts.join(' ');
    expect(hugeD.length).toBeGreaterThan(100_000);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="520"><path d="${hugeD}" fill="#000000" fill-rule="evenodd"/></svg>`;
    const t0 = performance.now();
    const res = await importSvg(svg, 'huge-evenodd-qr', fakeRasterizer());
    const elapsedMs = performance.now() - t0;
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(0);
    expect(elapsedMs).toBeLessThan(500);
    const vec = res.doc.layers[0] as VectorLayer;
    const finderChunk = vec.shapes.find((s) => (s.d ?? '').includes('M 0 0 L 70 0'));
    expect(finderChunk?.d).toContain('M 10 10 L 60 10');
    expect(finderChunk?.d).toContain('M 20 20 L 50 20');
  });

  it('preserves full raster hint box when a > 20k compound path has a clip-path', async () => {
    const parts: string[] = [];
    for (let r = 0; r < 25; r++) {
      for (let c = 0; c < 25; c++) {
        const x = c * 10, y = r * 10;
        parts.push(`M ${x} ${y} L ${x + 8} ${y} L ${x + 8} ${y + 8} L ${x} ${y + 8} Z`);
      }
    }
    const bigD = parts.join(' ');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300">
      <defs><clipPath id="cp"><circle cx="125" cy="125" r="120"/></clipPath></defs>
      <path d="${bigD}" fill="#000000" clip-path="url(#cp)"/>
    </svg>`;
    const boxes: Array<{ w: number; h: number }> = [];
    const res = await importSvg(svg, 'clipped-big-path', async (item) => {
      boxes.push({ w: item.hint.w, h: item.hint.h });
      return { box: item.hint, canvas: { width: 16, height: 16 } as HTMLCanvasElement, engine: 'browser' };
    });
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.rasterized).toBe(1);
    expect(boxes[0].w).toBeGreaterThanOrEqual(248);
    expect(boxes[0].h).toBeGreaterThanOrEqual(248);
  });

  it('computes exact objectBoundingBox linear gradient angle under non-uniform ctm scale(4 1)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="200">
      <defs>
        <linearGradient id="diag" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ff0000"/>
          <stop offset="100%" stop-color="#0000ff"/>
        </linearGradient>
      </defs>
      <rect width="100" height="100" transform="scale(4 1)" fill="url(#diag)"/>
    </svg>`;
    const res = await importSvg(svg, 'obb-ctm-scale', fakeRasterizer());
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    const g = (res.doc.layers[0] as VectorLayer).shapes[0].fillGradient!;
    expect(g.kind).toBe('linear');
    expect(g.x1).toBeCloseTo(0, 2);
    expect(g.y1).toBeCloseTo(0, 2);
    expect(g.x2).toBeCloseTo(800 / 17, 1);
    expect(g.y2).toBeCloseTo(3200 / 17, 1);
  });

  it('imports objectBoundingBox linear (including diagonal on non-square) and square radial gradients as editable', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="300">
      <defs>
        <linearGradient id="lg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#ff0000"/>
          <stop offset="100%" stop-color="#0000ff"/>
        </linearGradient>
        <radialGradient id="rg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#000000"/>
        </radialGradient>
      </defs>
      <rect x="20" y="30" width="400" height="100" fill="url(#lg)"/>
      <rect x="20" y="150" width="100" height="100" fill="url(#rg)"/>
      <rect x="150" y="150" width="200" height="80" fill="url(#rg)"/>
    </svg>`;
    const calls: Array<{ reasons: string[]; text: boolean }> = [];
    const res = await importSvg(svg, 'obb-grad', fakeRasterizer(calls));
    expect('error' in res).toBe(false);
    if ('error' in res) return;
    expect(res.report.editable).toBe(2);
    expect(res.report.rasterized).toBe(1);
    expect(calls[0].reasons).toEqual(['gradient']);

    const vec = res.doc.layers[0] as VectorLayer;
    const lin = vec.shapes[0].fillGradient!;
    expect(lin.kind).toBe('linear');
    expect(lin.x1).toBeCloseTo(20, 1);
    expect(lin.y1).toBeCloseTo(30, 1);
    expect(lin.y2 - lin.y1).toBeGreaterThan(lin.x2 - lin.x1);

    const rad = vec.shapes[1].fillGradient!;
    expect(rad.kind).toBe('radial');
    expect(rad.x1).toBeCloseTo(70, 1);
    expect(rad.y1).toBeCloseTo(200, 1);
    expect(Math.hypot(rad.x2 - rad.x1, rad.y2 - rad.y1)).toBeCloseTo(50, 1);
  });
});

describe('Engine interchange: clipboard paste & selectable PDF pathTransform', () => {
  it('pasteSvgText preserves editable TextLayer instead of discarding it', async () => {
    const sid = useStore.getState().activeSessionId;
    const hostDoc = createDoc('PasteHost', 500, 400, '#ffffff');
    addDoc(sid, hostDoc);
    const pastedIds = await pasteSvgText(
      sid,
      hostDoc.id,
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><text x="20" y="50" font-size="20" fill="#222222">Pasted Copy</text></svg>',
      { inPlace: true },
    );
    expect(pastedIds).not.toBeNull();
    expect(pastedIds!.length).toBe(1);
    const updated = getDoc(sid, hostDoc.id)!;
    const textLayer = updated.layers.find((l): l is TextLayer => l.type === 'text');
    expect(textLayer?.text).toBe('Pasted Copy');
  });

  it('exportDocToSearchablePdf emits transformed path coordinates, rotated rounded rect curves, dash array, and round cap', async () => {
    const doc = createDoc('PdfPath', 400, 300, '#ffffff');
    const deg45 = Math.SQRT1_2;
    const vec = newVectorLayer('PdfGeom', [
      {
        type: 'path',
        d: 'M 0 0 L 50 0 L 50 50 L 0 50 Z',
        box0: { x: 0, y: 0, w: 50, h: 50 },
        x: 120,
        y: 80,
        w: 100,
        h: 100,
        fill: '#111827',
        stroke: '#ef4444',
        strokeWidth: 2,
        dash: [4, 2],
        cap: 'round',
        radius: 0,
      },
      {
        type: 'rect',
        x: 240,
        y: 60,
        w: 80,
        h: 50,
        rx: 12,
        ry: 12,
        rot: [deg45, deg45, -deg45, deg45],
        fill: '#2563eb',
        stroke: null,
        strokeWidth: 0,
        radius: 0,
      },
    ]);
    doc.layers = [vec];
    const pdfRes = await exportDocToSearchablePdf(doc);
    expect(pdfRes.bytes.byteLength).toBeGreaterThan(400);
    expect(new TextDecoder('latin1').decode(pdfRes.bytes.slice(0, 5))).toBe('%PDF-');

    const loaded = await PDFDocument.load(pdfRes.bytes);
    const page = loaded.getPage(0);
    const contentsObj = page.node.lookup(PDFName.of('Contents'));
    const streams: PDFRawStream[] = [];
    if (contentsObj instanceof PDFRawStream) {
      streams.push(contentsObj);
    } else if (contentsObj instanceof PDFArray) {
      for (let i = 0; i < contentsObj.size(); i++) {
        const s = contentsObj.lookup(i);
        if (s instanceof PDFRawStream) streams.push(s);
      }
    }
    expect(streams.length).toBeGreaterThan(0);
    const ops = streams.map((st) => {
      const isFlate = st.dict.get(PDFName.of('Filter'))?.toString().includes('FlateDecode');
      return new TextDecoder('latin1').decode(isFlate ? unzlibSync(st.contents) : st.contents);
    }).join('\n');
    expect(ops).not.toMatch(/0\.75\s+0\s+0\s+-0\.75\s+0\s+0\s+cm/);
    expect(ops).toMatch(/\b90\s+60\s+m\b/);
    expect(ops).toMatch(/\b165\s+60\s+l\b/);
    expect(ops).toMatch(/\b165\s+135\s+l\b/);
    expect(ops).toMatch(/\b1\.5\s+w\b/);
    expect(ops).toMatch(/\[\s*6(?:\.0+)?\s+3(?:\.0+)?\s*\]\s+0\s+d/);
    expect(ops).toMatch(/\b1\s+J\b/);
    expect(ops).toMatch(/-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+c\b/);
  });
});
