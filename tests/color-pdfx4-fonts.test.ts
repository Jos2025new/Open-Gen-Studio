import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/engine/commands/index';
import { run } from '../src/engine/commands/run';
import { useStore } from '../src/store/store';
import { createDoc, newTextLayer } from '../src/engine/design/doc';
import { addDoc } from '../src/engine/design/actions';
import { woffToSfnt } from '../src/engine/design/exportText';

vi.mock('../src/lib/externalCliTab', () => ({ getActiveExternalCliBinding: () => 'test-binding' }));
const font = (weight: number) => new Uint8Array(readFileSync(join(process.cwd(), `node_modules/@fontsource/inter/files/inter-latin-${weight}-normal.woff`)));
const ink = { model: 'cmyk' as const, channels: [0, 0, 0, 1], profile: 'builtin:cmyk-fogra39' as const };
afterEach(() => vi.unstubAllGlobals());

describe('public PDF/X-4 font resolution', () => {
  it('renders each layer using its actual bundled weight and preserves K-only ink', async () => {
    let pdf: Uint8Array | undefined;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/x/ext/artifact') {
        if (init?.headers && (init.headers as Record<string, string>)['X-OGS-Mime'] === 'application/pdf') pdf = new Uint8Array(init.body as ArrayBuffer);
        return { ok: true, json: async () => ({ ok: true, export_id: 'test', sha256: 'test', bytes: 1, expires_at: 'test' }) };
      }
      const match = /inter-latin-(\d+)-normal/.exec(String(url));
      if (!match) return { ok: false };
      const bytes = font(Number(match[1]));
      return { ok: true, arrayBuffer: async () => bytes.buffer };
    }));
    const doc = createDoc('Glyphs', 400, 160, null);
    doc.layers = [
      newTextLayer('First', 'AAAA', { x: 20, y: 15, width: 340 }, { fontFamily: 'Inter', fontWeight: 400, fontSize: 54, color: '#000000', colorValue: ink }),
      newTextLayer('Second', 'BBBB', { x: 20, y: 85, width: 340 }, { fontFamily: 'Inter', fontWeight: 700, fontSize: 54, color: '#000000', colorValue: ink }),
    ];
    const session = useStore.getState().activeSessionId;
    addDoc(session, doc);
    const result = await run({ cmd: 'designer.export.pdfx4', on: { session, doc: doc.id }, args: { color_mode: 'cmyk', bleed_mm: 0 } }, { caller: 'agent' });
    expect(result.ok).toBe(true);
    expect(pdf).toBeDefined();
    const dir = mkdtempSync(join(tmpdir(), 'ogs-pdf-glyph-'));
    try {
      const path = join(dir, 'out.pdf');
      writeFileSync(path, pdf!);
      const coverage = execFileSync('gs', ['-q', '-o', '-', '-sDEVICE=inkcov', path]).toString();
      expect(coverage).toMatch(/0\.00000\s+0\.00000\s+0\.00000\s+0\.(?!00000)\d+\s+CMYK OK/);
      execFileSync('pdftoppm', ['-r', '96', '-png', '-singlefile', path, join(dir, 'render')]);
      const actual = await sharp(join(dir, 'render.png')).greyscale().raw().toBuffer();
      for (const [text, weight, y] of [['AAAA', 400, 15], ['BBBB', 700, 85]] as const) {
        const fontPath = join(dir, `${weight}.ttf`);
        writeFileSync(fontPath, woffToSfnt(font(weight)));
        const referencePath = join(dir, `${weight}.png`);
        execFileSync('python3', ['-c', 'from PIL import Image, ImageDraw, ImageFont; import sys; im=Image.new("L",(1600,640),255); ImageDraw.Draw(im).text((80,(float(sys.argv[3])+54*.82)*4),sys.argv[2],font=ImageFont.truetype(sys.argv[1],216),fill=0,anchor="ls"); im.resize((400,160),Image.Resampling.LANCZOS).save(sys.argv[4])', fontPath, text, String(y), referencePath]);
        const expected = await sharp(referencePath).greyscale().raw().toBuffer();
        let intersection = 0, union = 0;
        for (let py = y; py < Math.min(y + 65, 160); py++) for (let x = 0; x < 400; x++) {
          const i = py * 400 + x, a = actual[i] < 128, b = expected[i] < 128;
          if (a && b) intersection++;
          if (a || b) union++;
        }
        expect(union).toBeGreaterThan(200);
        expect(intersection / union).toBeGreaterThan(0.64);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('rejects an unavailable font with layer identity instead of producing placeholder shapes', async () => {
    const doc = createDoc('Missing font', 200, 100, null);
    const layer = newTextLayer('Unavailable heading', 'AAAA', { x: 0, y: 0, width: 150 }, { fontFamily: 'Missing Family', fontWeight: 700 });
    doc.layers = [layer];
    const session = useStore.getState().activeSessionId;
    addDoc(session, doc);
    const result = await run({ cmd: 'designer.export.pdfx4', on: { session, doc: doc.id }, args: { color_mode: 'cmyk' } }, { caller: 'agent' });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain('Missing Family');
    expect(JSON.stringify(result)).toContain(layer.id);
  });
});
