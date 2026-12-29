import { Font, Glyph, Path, parse } from 'opentype.js';
import type { KitFont } from '../../libraryTypes';
import { downloadBlob } from '../../../lib/media';
import { keepInLibrary, keepInSession, storeFonts } from '../../fontFiles';
import { createDefaultFontProject, postScriptGlyphName, ROUND_CHARS, type FontPoint, type FontProject, type GlyphDef } from './glyphModel';
import { buildGlyphOutline, calcAdvanceWidth } from './parametricOutline';

const safeFontFilename = (familyName: string) => `${(familyName || 'ParametricSans').replace(/[^a-zA-Z0-9_-]+/g, '-')}.otf`;

function weightClassOf(weight: number): number {
  // Maps parametric weight (24..140) to standard OpenType OS/2 usWeightClass (100..900)
  const norm = Math.max(0, Math.min(1, (weight - 24) / (140 - 24)));
  return Math.max(100, Math.min(900, Math.round((1 + norm * 8) * 100 / 100) * 100));
}

/** Converts a FontProject + its live FontParams into a valid binary OpenType (.otf) buffer. */
export function compileParametricFont(project: FontProject): Uint8Array {
  const otGlyphs: Glyph[] = [];

  // Required .notdef glyph (index 0) — CFF winding: outer CCW, inner hole CW
  const notdefPath = new Path();
  notdefPath.moveTo(80, 0);
  notdefPath.lineTo(520, 0);
  notdefPath.lineTo(520, 700);
  notdefPath.lineTo(80, 700);
  notdefPath.close();
  notdefPath.moveTo(140, 60);
  notdefPath.lineTo(140, 640);
  notdefPath.lineTo(460, 640);
  notdefPath.lineTo(460, 60);
  notdefPath.close();
  otGlyphs.push(new Glyph({ name: '.notdef', unicode: 0, advanceWidth: 600, path: notdefPath }));

  // Space glyph
  const spaceDef = project.glyphs[' '];
  const spaceAdv = calcAdvanceWidth(spaceDef?.advanceWidth ?? 280, project.params);
  otGlyphs.push(new Glyph({ name: 'space', unicode: 32, advanceWidth: spaceAdv, path: new Path() }));

  // All defined glyphs
  for (const glyph of Object.values(project.glyphs)) {
    if (glyph.unicode === 32 || glyph.unicode === 0) continue;
    const built = buildGlyphOutline(glyph, project.params);
    const p = new Path();
    for (const poly of built.contours) {
      if (poly.length < 3) continue;
      p.moveTo(Math.round(poly[0].x), Math.round(poly[0].y));
      for (let i = 1; i < poly.length; i++) {
        p.lineTo(Math.round(poly[i].x), Math.round(poly[i].y));
      }
      p.close();
    }
    otGlyphs.push(new Glyph({
      name: postScriptGlyphName(glyph.char, glyph.unicode),
      unicode: glyph.unicode,
      advanceWidth: built.advanceWidth,
      path: p,
    }));
  }

  const font = new Font({
    familyName: project.familyName.trim() || 'Parametric Sans',
    styleName: project.styleName.trim() || 'Regular',
    unitsPerEm: project.unitsPerEm || 1000,
    ascender: project.ascender || 800,
    descender: project.descender || -200,
    weightClass: weightClassOf(project.params.weight),
    italicAngle: project.params.slant !== 0 ? -project.params.slant : 0,
    glyphs: otGlyphs,
  });

  return new Uint8Array(font.toArrayBuffer());
}

/** Flattens opentype.js Path commands into closed polygon contours for parametric editing. */
function flattenOtPath(path: Path, scale: number): FontPoint[][] {
  const contours: FontPoint[][] = [];
  let cur: FontPoint[] = [];
  let cx = 0;
  let cy = 0;

  for (const cmd of path.commands) {
    if (cmd.type === 'M' && cmd.x != null && cmd.y != null) {
      if (cur.length >= 3) contours.push(cur);
      cx = cmd.x * scale;
      cy = cmd.y * scale;
      cur = [{ x: cx, y: cy }];
    } else if (cmd.type === 'L' && cmd.x != null && cmd.y != null) {
      cx = cmd.x * scale;
      cy = cmd.y * scale;
      cur.push({ x: cx, y: cy });
    } else if (cmd.type === 'Q' && cmd.x1 != null && cmd.y1 != null && cmd.x != null && cmd.y != null) {
      const x0 = cx, y0 = cy;
      const x1 = cmd.x1 * scale, y1 = cmd.y1 * scale;
      const x2 = cmd.x * scale, y2 = cmd.y * scale;
      const steps = 6;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        cur.push({
          x: mt * mt * x0 + 2 * mt * t * x1 + t * t * x2,
          y: mt * mt * y0 + 2 * mt * t * y1 + t * t * y2,
        });
      }
      cx = x2;
      cy = y2;
    } else if (cmd.type === 'C' && cmd.x1 != null && cmd.y1 != null && cmd.x2 != null && cmd.y2 != null && cmd.x != null && cmd.y != null) {
      const x0 = cx, y0 = cy;
      const x1 = cmd.x1 * scale, y1 = cmd.y1 * scale;
      const x2 = cmd.x2 * scale, y2 = cmd.y2 * scale;
      const x3 = cmd.x * scale, y3 = cmd.y * scale;
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        cur.push({
          x: mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
          y: mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
        });
      }
      cx = x3;
      cy = y3;
    } else if (cmd.type === 'Z') {
      if (cur.length >= 3) contours.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 3) contours.push(cur);
  return contours;
}

function readNameEntry(parsed: Font, field: 'fontFamily' | 'fontSubfamily'): string | undefined {
  const tables = [parsed.names?.windows, parsed.names?.macintosh, parsed.names?.unicode, parsed.names];
  for (const tbl of tables) {
    const rec = tbl?.[field];
    if (!rec) continue;
    const val = rec.en ?? Object.values(rec)[0];
    if (val && val.trim()) return val.trim();
  }
  return undefined;
}

/** Imports an existing .ttf/.otf ArrayBuffer into a parametrically editable FontProject. */
export function importFontBuffer(buffer: ArrayBuffer, fallbackName = 'Imported Font'): FontProject {
  const parsed = parse(buffer);
  const base = createDefaultFontProject(readNameEntry(parsed, 'fontFamily') || fallbackName);
  base.styleName = readNameEntry(parsed, 'fontSubfamily') || 'Regular';
  const upm = parsed.unitsPerEm || 1000;
  const scale = 1000 / upm;
  if (parsed.ascender) base.ascender = Math.round(parsed.ascender * scale);
  if (parsed.descender) base.descender = Math.round(parsed.descender * scale);

  const imported: Record<string, GlyphDef> = { ...base.glyphs };
  for (let i = 0; i < parsed.glyphs.length; i++) {
    const g = parsed.glyphs.get(i);
    const code = g.unicode;
    // Support ASCII + Latin-1/Extended (áéíóúñü¿¡, European) + Euro sign
    if (!code || code < 32 || (code > 0x024f && code !== 0x20ac)) continue;
    const ch = String.fromCodePoint(code);
    if (ch === ' ') {
      imported[' '] = { char: ' ', unicode: 32, name: 'space', advanceWidth: Math.round((g.advanceWidth || 280) * scale), strokes: [] };
      continue;
    }
    const contours = flattenOtPath(g.path, scale);
    if (contours.length > 0) {
      imported[ch] = {
        char: ch,
        unicode: code,
        name: postScriptGlyphName(ch, code),
        advanceWidth: Math.max(160, Math.round((g.advanceWidth || 560) * scale)),
        strokes: [],
        contours,
        isLowercase: ch >= 'a' && ch <= 'z',
        isRound: ROUND_CHARS.has(ch),
      };
    }
  }
  base.glyphs = imported;
  return base;
}

/** Compiles the parametric font to .otf and installs it into OGS (session + optionally Library). */
export async function installParametricFontToOgs(
  project: FontProject,
  sessionId: string,
  saveToLibrary = true,
): Promise<{ font: KitFont; bytes: Uint8Array }> {
  const bytes = compileParametricFont(project);
  const file = new File([bytes.slice()], safeFontFilename(project.familyName), { type: 'font/otf' });
  const [stored] = await storeFonts([file]);
  if (!stored) throw new Error('Could not store compiled font.');
  keepInSession(sessionId, [stored]);
  if (saveToLibrary) keepInLibrary([stored]);
  return { font: stored, bytes };
}

/** Triggers a browser download for a compiled .otf font. */
export function downloadFontOtf(bytes: Uint8Array, familyName: string): void {
  downloadBlob(new Blob([bytes.slice()], { type: 'font/otf' }), safeFontFilename(familyName));
}
