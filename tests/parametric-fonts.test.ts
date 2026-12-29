import { describe, expect, it } from 'vitest';
import { parse } from 'opentype.js';
import { createDefaultFontProject, DEFAULT_FONT_PARAMS, GLYPH_ORDER } from '../src/engine/design/fonts/glyphModel';
import { buildGlyphOutline, contoursToSvgPath } from '../src/engine/design/fonts/parametricOutline';
import { compileParametricFont, importFontBuffer } from '../src/engine/design/fonts/fontExport';
import { traceImageDataToGlyphs } from '../src/engine/design/fonts/imageToGlyphs';

function bboxOf(contours: Array<Array<{ x: number; y: number }>>) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of contours) {
    for (const p of c) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

describe('Parametric Font Engine & OpenType Compilation', () => {
  it('propagates global parametric axes (weight, width, slant, xHeight, serifs, monospace) across all glyphs', () => {
    const project = createDefaultFontProject('Test Parametric');
    expect(Object.keys(project.glyphs).length).toBeGreaterThanOrEqual(GLYPH_ORDER.length);

    const gA = project.glyphs['A'];
    const ga = project.glyphs['a'];
    const gH = project.glyphs['H'];

    const baseA = buildGlyphOutline(gA, DEFAULT_FONT_PARAMS);
    const boldA = buildGlyphOutline(gA, { ...DEFAULT_FONT_PARAMS, weight: 120 });
    const wideA = buildGlyphOutline(gA, { ...DEFAULT_FONT_PARAMS, width: 1.4 });
    const tallLower = buildGlyphOutline(ga, { ...DEFAULT_FONT_PARAMS, xHeight: 1.2 });
    const baseLower = buildGlyphOutline(ga, DEFAULT_FONT_PARAMS);
    const serifH = buildGlyphOutline(gH, { ...DEFAULT_FONT_PARAMS, serifSize: 0.9 });
    const monoA = buildGlyphOutline(gA, { ...DEFAULT_FONT_PARAMS, monospace: true });
    const monoI = buildGlyphOutline(project.glyphs['I'], { ...DEFAULT_FONT_PARAMS, monospace: true });

    expect(bboxOf(boldA.contours).w).toBeGreaterThan(bboxOf(baseA.contours).w);
    expect(bboxOf(wideA.contours).w).toBeGreaterThan(bboxOf(baseA.contours).w * 1.2);
    expect(bboxOf(tallLower.contours).h).toBeGreaterThan(bboxOf(baseLower.contours).h);
    expect(bboxOf(serifH.contours).w).toBeGreaterThan(bboxOf(buildGlyphOutline(gH, DEFAULT_FONT_PARAMS).contours).w);
    expect(monoA.advanceWidth).toBe(monoI.advanceWidth);

    const svgD = contoursToSvgPath(baseA.contours);
    expect(svgD).toContain('M ');
    expect(svgD).toContain('Z');
  });

  it('compiles a valid OpenType (.otf) binary and round-trips through opentype.js + parametric remix', () => {
    const project = createDefaultFontProject('Studio Grotesk');
    project.styleName = 'Bold Italic';
    project.params = { ...DEFAULT_FONT_PARAMS, weight: 92, slant: 10, serifSize: 0.4 };

    const bytes = compileParametricFont(project);
    expect(bytes.byteLength).toBeGreaterThan(2000);

    // Parse back with opentype.js
    const parsed = parse(bytes.slice().buffer);
    expect(parsed.unitsPerEm).toBe(1000);
    expect(parsed.glyphs.length).toBeGreaterThanOrEqual(60);

    // Re-import into editable FontProject and verify imported contours + Latin-1/Extended glyphs respond to parametric sliders
    const reimported = importFontBuffer(bytes.slice().buffer);
    expect(reimported.glyphs['A'].contours?.length).toBeGreaterThan(0);
    const remixed = buildGlyphOutline(reimported.glyphs['A'], { ...DEFAULT_FONT_PARAMS, weight: 96, width: 1.3 });
    expect(remixed.contours.length).toBeGreaterThan(0);
    expect(remixed.advanceWidth).toBeGreaterThan(reimported.glyphs['A'].advanceWidth);

    // Verify Latin-1/Extended ('ñ' U+00F1, '€' U+20AC) survive compile -> importFontBuffer round-trip
    project.glyphs['ñ'] = { ...project.glyphs['n'], char: 'ñ', unicode: 0x00f1, name: 'ntilde' };
    project.glyphs['€'] = { ...project.glyphs['E'], char: '€', unicode: 0x20ac, name: 'Euro' };
    const latinBytes = compileParametricFont(project);
    const latinImported = importFontBuffer(latinBytes.slice().buffer);
    expect(latinImported.glyphs['ñ']?.contours?.length).toBeGreaterThan(0);
    expect(latinImported.glyphs['€']?.contours?.length).toBeGreaterThan(0);
  });

  it('vectorizes a bitmap image with multiple letters (including holes) into normalized glyphs', () => {
    const w = 160;
    const h = 80;
    const rgba = new Uint8ClampedArray(w * h * 4);
    rgba.fill(255); // white background

    const fillRect = (x0: number, y0: number, x1: number, y1: number, dark: boolean) => {
      const v = dark ? 10 : 255;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * w + x) * 4;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
          rgba[idx + 3] = 255;
        }
      }
    };

    // Draw "I" on the left (solid bar)
    fillRect(20, 15, 36, 65, true);
    // Draw "O" on the right (outer square with inner white hole)
    fillRect(80, 15, 130, 65, true);
    fillRect(92, 27, 118, 53, false);

    const traced = traceImageDataToGlyphs(rgba, w, h, { chars: 'IO', threshold: 140 });
    expect(traced.detectedCount).toBe(2);
    expect(traced.glyphs.map((g) => g.char)).toEqual(['I', 'O']);
    // "O" must have at least 2 contours (outer boundary + inner hole)
    expect(traced.glyphs[1].contours?.length).toBeGreaterThanOrEqual(2);

    // Must compile cleanly into a real .otf
    const proj = createDefaultFontProject('Traced Hand');
    for (const g of traced.glyphs) proj.glyphs[g.char] = g;
    const otf = compileParametricFont(proj);
    expect(otf.byteLength).toBeGreaterThan(2000);

    // Spaces inside options.chars are skipped instead of mapping a traced glyph to space (" ")
    const tracedWithSpace = traceImageDataToGlyphs(rgba, w, h, { chars: 'I O', threshold: 140 });
    expect(tracedWithSpace.glyphs.map((g) => g.char)).toEqual(['I', 'O']);

    // NaN/Infinity in FontParams are safely sanitized so compileParametricFont never fails
    const nanProj = createDefaultFontProject('Safe NaN');
    nanProj.params = { ...nanProj.params, weight: Number.NaN, tracking: Number.POSITIVE_INFINITY, width: Number.NaN };
    const safeOtf = compileParametricFont(nanProj);
    expect(safeOtf.byteLength).toBeGreaterThan(2000);
  });
});
