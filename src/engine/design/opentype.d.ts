declare module 'opentype.js' {
  export interface PathCommand {
    type: 'M' | 'L' | 'C' | 'Q' | 'Z';
    x?: number;
    y?: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  }
  export class Path {
    commands: PathCommand[];
    constructor();
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
    quadraticCurveTo(x1: number, y1: number, x: number, y: number): void;
    close(): void;
    toPathData(decimalPlaces?: number): string;
  }
  export interface GlyphOptions {
    name: string;
    unicode?: number;
    unicodes?: number[];
    index?: number;
    advanceWidth?: number;
    leftSideBearing?: number;
    path: Path;
  }
  export class Glyph {
    name: string;
    unicode?: number;
    unicodes: number[];
    index: number;
    advanceWidth: number;
    path: Path;
    constructor(options: GlyphOptions);
  }
  export interface GlyphSet {
    length: number;
    get(index: number): Glyph;
  }
  export interface FontOptions {
    familyName: string;
    styleName: string;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    weightClass?: number;
    italicAngle?: number;
    glyphs: Glyph[];
  }
  export interface FontNameTable {
    fontFamily?: Record<string, string>;
    fontSubfamily?: Record<string, string>;
  }
  export class Font {
    names: {
      windows?: FontNameTable;
      macintosh?: FontNameTable;
      unicode?: FontNameTable;
      fontFamily?: Record<string, string>;
      fontSubfamily?: Record<string, string>;
    };
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: GlyphSet;
    constructor(options: FontOptions);
    getPath(text: string, x: number, y: number, fontSize: number, options?: { kerning?: boolean; letterSpacing?: number }): Path;
    getAdvanceWidth(text: string, fontSize: number, options?: { kerning?: boolean; letterSpacing?: number }): number;
    toArrayBuffer(): ArrayBuffer;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
