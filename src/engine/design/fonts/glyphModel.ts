/**
 * Parametric font data model & built-in skeleton alphabet (A-Z, a-z, 0-9, punctuation).
 * Coordinates use standard OpenType 1000 UPM space:
 *   descender = -200, baseline = 0, xHeight = 500, capHeight = 700, ascender = 800.
 */

export interface FontPoint {
  x: number;
  y: number;
}

/** A polyline stroke in font units (open or closed). */
export interface SkeletonStroke {
  points: FontPoint[];
  closed?: boolean;
}

export interface GlyphDef {
  char: string;
  unicode: number;
  name: string;
  /** Advance width in font units (before parametric width/tracking). */
  advanceWidth: number;
  /** Editable skeleton strokes (parametric weight/contrast/serifs apply directly). */
  strokes: SkeletonStroke[];
  /** Optional closed contour polygons (from imported .ttf/.otf or image tracing). */
  contours?: FontPoint[][];
  /** Whether this glyph is lowercase (affected by xHeight slider). */
  isLowercase?: boolean;
  /** Round glyph that benefits from optical overshoot at baseline/x-height/cap. */
  isRound?: boolean;
}

export interface FontParams {
  /** Stroke thickness in font units (24..140, default 64). */
  weight: number;
  /** Horizontal width multiplier (0.6..1.5, default 1.0). */
  width: number;
  /** Italic slant in degrees (-20..20, default 0). */
  slant: number;
  /** Lowercase x-height ratio (0.75..1.25, default 1.0). */
  xHeight: number;
  /** Stroke contrast: thins horizontal segments vs verticals (0..0.75, default 0.15). */
  contrast: number;
  /** Corner & cap roundness (0..1, default 0.35). */
  roundness: number;
  /** Parametric serif size added to vertical stem terminals (0..1, default 0). */
  serifSize: number;
  /** Global tracking / sidebearing adjustment (-60..140, default 0). */
  tracking: number;
  /** Fixed advance width across all glyphs. */
  monospace: boolean;
  /** Slight vertical overshoot on round glyphs (O, C, G, Q, S, c, e, o, s, 0, 8). */
  opticalOvershoot: boolean;
}

export interface FontProject {
  familyName: string;
  styleName: string;
  unitsPerEm: number;
  ascender: number;
  descender: number;
  params: FontParams;
  glyphs: Record<string, GlyphDef>;
}

export const DEFAULT_FONT_PARAMS: FontParams = {
  weight: 64,
  width: 1,
  slant: 0,
  xHeight: 1,
  contrast: 0.15,
  roundness: 0.35,
  serifSize: 0,
  tracking: 0,
  monospace: false,
  opticalOvershoot: true,
};

export const GLYPH_ORDER =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?-+:;/&()@';

export const ROUND_CHARS = new Set(['C', 'G', 'O', 'Q', 'S', 'U', 'c', 'e', 'g', 'o', 's', '0', '3', '6', '8', '9']);

/** Adobe Glyph List PostScript names for non-alphanumeric punctuation (avoids illegal PostScript delimiters). */
const AGL_GLYPH_NAMES: Record<string, string> = {
  ' ': 'space', '.': 'period', ',': 'comma', '!': 'exclam', '?': 'question',
  '-': 'hyphen', '+': 'plus', ':': 'colon', ';': 'semicolon', '/': 'slash',
  '&': 'ampersand', '(': 'parenleft', ')': 'parenright', '@': 'at',
};

export function postScriptGlyphName(ch: string, unicode: number): string {
  if (AGL_GLYPH_NAMES[ch]) return AGL_GLYPH_NAMES[ch];
  if (/^[A-Za-z0-9]$/.test(ch)) return ch;
  return `uni${unicode.toString(16).toUpperCase().padStart(4, '0')}`;
}

function arc(cx: number, cy: number, rx: number, ry: number, a0Deg: number, a1Deg: number, steps = 14): FontPoint[] {
  const pts: FontPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = a0Deg + ((a1Deg - a0Deg) * i) / steps;
    const rad = (t * Math.PI) / 180;
    pts.push({ x: Math.round(cx + Math.cos(rad) * rx), y: Math.round(cy + Math.sin(rad) * ry) });
  }
  return pts;
}

const pt = (x: number, y: number): FontPoint => ({ x, y });
const st = (pts: FontPoint[], closed = false): SkeletonStroke => ({ points: pts, ...(closed ? { closed: true } : {}) });
const seg = (...coords: Array<[number, number]>): SkeletonStroke => st(coords.map(([x, y]) => pt(x, y)));

type RawGlyph = [number, SkeletonStroke[]];

function buildDefaultSkeletons(): Record<string, RawGlyph> {
  const cap = 700;
  const xh = 500;
  const desc = -180;
  return {
    // Uppercase A-Z
    A: [620, [seg([90, 0], [310, cap], [530, 0]), seg([165, 220], [455, 220])]],
    B: [600, [seg([110, 0], [110, cap]), st([pt(110, cap), pt(330, cap), ...arc(330, 535, 165, 165, 90, -90, 10), pt(110, 370)]), st([pt(110, 370), pt(350, 370), ...arc(350, 185, 185, 185, 90, -90, 10), pt(110, 0)])]],
    C: [620, [st(arc(340, 350, 235, 350, 42, 318, 20))]],
    D: [640, [seg([110, 0], [110, cap]), st([pt(110, cap), pt(290, cap), ...arc(290, 350, 250, 350, 90, -90, 16), pt(110, 0)])]],
    E: [560, [seg([480, cap], [110, cap], [110, 0], [490, 0]), seg([110, 365], [430, 365])]],
    F: [540, [seg([470, cap], [110, cap], [110, 0]), seg([110, 365], [420, 365])]],
    G: [660, [st(arc(350, 350, 245, 350, 38, 355, 22)), seg([360, 340], [595, 340], [595, 0])]],
    H: [640, [seg([110, 0], [110, cap]), seg([530, 0], [530, cap]), seg([110, 365], [530, 365])]],
    I: [300, [seg([150, 0], [150, cap])]],
    J: [500, [st([pt(390, cap), pt(390, 190), ...arc(235, 190, 155, 190, 0, -165, 12)])]],
    K: [600, [seg([110, 0], [110, cap]), seg([500, cap], [120, 320]), seg([245, 420], [520, 0])]],
    L: [520, [seg([110, cap], [110, 0], [470, 0])]],
    M: [760, [seg([100, 0], [100, cap], [380, 150], [660, cap], [660, 0])]],
    N: [660, [seg([110, 0], [110, cap], [550, 0], [550, cap])]],
    O: [680, [st(arc(340, 350, 240, 350, 0, 360, 24), true)]],
    P: [580, [seg([110, 0], [110, cap]), st([pt(110, cap), pt(330, cap), ...arc(330, 515, 185, 185, 90, -90, 12), pt(110, 330)])]],
    Q: [680, [st(arc(340, 350, 240, 350, 0, 360, 24), true), seg([390, 170], [590, -40])]],
    R: [600, [seg([110, 0], [110, cap]), st([pt(110, cap), pt(330, cap), ...arc(330, 520, 180, 180, 90, -90, 12), pt(110, 340)]), seg([340, 340], [520, 0])]],
    S: [580, [st([...arc(290, 530, 190, 170, 22, 260, 14), ...arc(290, 175, 200, 175, 80, -165, 14)])]],
    T: [580, [seg([60, cap], [520, cap]), seg([290, cap], [290, 0])]],
    U: [640, [st([pt(110, cap), pt(110, 230), ...arc(320, 230, 210, 230, 180, 360, 14), pt(530, cap)])]],
    V: [620, [seg([80, cap], [310, 0], [540, cap])]],
    W: [840, [seg([70, cap], [230, 0], [420, 480], [610, 0], [770, cap])]],
    X: [600, [seg([90, cap], [510, 0]), seg([510, cap], [90, 0])]],
    Y: [600, [seg([80, cap], [300, 340], [520, cap]), seg([300, 340], [300, 0])]],
    Z: [580, [seg([90, cap], [490, cap], [90, 0], [490, 0])]],

    // Lowercase a-z
    a: [540, [st([...arc(265, 385, 165, 115, 155, 0, 10), pt(430, 0)]), st(arc(265, 145, 165, 145, 0, 360, 18), true)]],
    b: [560, [seg([110, cap], [110, 0]), st(arc(290, 250, 180, 250, 0, 360, 20), true)]],
    c: [500, [st(arc(275, 250, 185, 250, 45, 315, 18))]],
    d: [560, [seg([450, cap], [450, 0]), st(arc(270, 250, 180, 250, 0, 360, 20), true)]],
    e: [540, [st([pt(90, 260), pt(450, 260), ...arc(270, 250, 180, 250, 0, 325, 20)])]],
    f: [360, [st([...arc(270, 610, 110, 110, 65, 180, 10), pt(160, 0)]), seg([70, xh], [310, xh])]],
    g: [560, [st(arc(270, 260, 180, 240, 0, 360, 20), true), st([pt(450, xh), pt(450, -30), ...arc(275, -30, 175, 150, 0, -155, 12)])]],
    h: [560, [seg([110, cap], [110, 0]), st([pt(110, 330), ...arc(280, 330, 170, 170, 180, 0, 12), pt(450, 0)])]],
    i: [260, [seg([130, 0], [130, xh]), seg([130, 640], [130, 690])]],
    j: [280, [st([pt(175, xh), pt(175, -40), ...arc(90, -40, 85, 140, 0, -155, 10)]), seg([175, 640], [175, 690])]],
    k: [520, [seg([110, cap], [110, 0]), seg([435, xh], [120, 210]), seg([225, 290], [450, 0])]],
    l: [260, [seg([130, cap], [130, 0])]],
    m: [800, [seg([100, xh], [100, 0]), st([pt(100, 340), ...arc(245, 340, 145, 160, 180, 0, 10), pt(390, 0)]), st([pt(390, 340), ...arc(545, 340, 155, 160, 180, 0, 10), pt(700, 0)])]],
    n: [560, [seg([110, xh], [110, 0]), st([pt(110, 330), ...arc(280, 330, 170, 170, 180, 0, 12), pt(450, 0)])]],
    o: [560, [st(arc(280, 250, 190, 250, 0, 360, 20), true)]],
    p: [560, [seg([110, xh], [110, desc]), st(arc(290, 250, 180, 250, 0, 360, 20), true)]],
    q: [560, [seg([450, xh], [450, desc]), st(arc(270, 250, 180, 250, 0, 360, 20), true)]],
    r: [380, [seg([115, xh], [115, 0]), st([...arc(255, 345, 140, 155, 180, 70, 10)])]],
    s: [480, [st([...arc(240, 380, 150, 120, 25, 260, 12), ...arc(240, 125, 160, 125, 80, -165, 12)])]],
    t: [380, [st([pt(170, 640), pt(170, 105), ...arc(255, 105, 85, 105, 180, 290, 8)]), seg([70, xh], [310, xh])]],
    u: [560, [st([pt(110, xh), pt(110, 170), ...arc(280, 170, 170, 170, 180, 360, 12), pt(450, xh)]), seg([450, xh], [450, 0])]],
    v: [520, [seg([75, xh], [260, 0], [445, xh])]],
    w: [740, [seg([65, xh], [200, 0], [370, 380], [540, 0], [675, xh])]],
    x: [500, [seg([85, xh], [415, 0]), seg([415, xh], [85, 0])]],
    y: [520, [seg([80, xh], [265, 30]), seg([440, xh], [170, desc])]],
    z: [480, [seg([85, xh], [395, xh], [85, 0], [395, 0])]],

    // Digits 0-9
    '0': [580, [st(arc(290, 350, 200, 350, 0, 360, 22), true)]],
    '1': [460, [seg([130, 560], [260, cap], [260, 0]), seg([120, 0], [380, 0])]],
    '2': [560, [st([...arc(280, 520, 185, 180, 165, -25, 14), pt(95, 0), pt(485, 0)])]],
    '3': [560, [st(arc(270, 530, 175, 170, 155, -90, 14)), st(arc(275, 180, 190, 180, 90, -165, 14))]],
    '4': [580, [seg([405, 0], [405, cap], [85, 225], [495, 225])]],
    '5': [560, [seg([460, cap], [135, cap], [115, 390]), st(arc(275, 210, 195, 210, 130, -160, 16))]],
    '6': [580, [st([...arc(300, 350, 200, 350, 48, 220, 14)]), st(arc(290, 210, 195, 210, 0, 360, 18), true)]],
    '7': [540, [seg([80, cap], [470, cap], [200, 0])]],
    '8': [580, [st(arc(290, 530, 170, 170, 0, 360, 18), true), st(arc(290, 180, 195, 180, 0, 360, 18), true)]],
    '9': [580, [st(arc(290, 490, 195, 210, 0, 360, 18), true), st(arc(280, 350, 200, 350, 15, -135, 14))]],

    // Punctuation
    '.': [260, [seg([130, 0], [130, 45])]],
    ',': [260, [seg([140, 40], [100, -110])]],
    '!': [280, [seg([140, cap], [140, 200]), seg([140, 0], [140, 45])]],
    '?': [520, [st([...arc(255, 540, 160, 160, 165, -45, 12), pt(255, 240)]), seg([255, 0], [255, 45])]],
    '-': [380, [seg([85, 310], [295, 310])]],
    '+': [540, [seg([85, 340], [455, 340]), seg([270, 155], [270, 525])]],
    ':': [260, [seg([130, 390], [130, 435]), seg([130, 0], [130, 45])]],
    ';': [260, [seg([130, 390], [130, 435]), seg([140, 40], [100, -110])]],
    '/': [420, [seg([340, cap], [80, -40])]],
    '&': [640, [st([...arc(265, 550, 130, 140, 20, 250, 12), ...arc(250, 185, 170, 185, 115, 370, 14), pt(520, 340)]), seg([220, 420], [530, 0])]],
    '(': [340, [st(arc(320, 320, 200, 440, 125, 235, 14))]],
    ')': [340, [st(arc(20, 320, 200, 440, 55, -55, 14))]],
    '@': [760, [st(arc(380, 330, 290, 340, -25, 325, 24)), st(arc(370, 330, 130, 155, 0, 360, 16), true), seg([500, 480], [500, 175])]],
  };
}

export function createDefaultFontProject(familyName = 'Parametric Sans'): FontProject {
  const raw = buildDefaultSkeletons();
  const glyphs: Record<string, GlyphDef> = {
    ' ': { char: ' ', unicode: 32, name: 'space', advanceWidth: 280, strokes: [] },
  };
  for (const ch of GLYPH_ORDER) {
    const entry = raw[ch];
    if (!entry) continue;
    const isLower = ch >= 'a' && ch <= 'z';
    glyphs[ch] = {
      char: ch,
      unicode: ch.charCodeAt(0),
      name: postScriptGlyphName(ch, ch.charCodeAt(0)),
      advanceWidth: entry[0],
      strokes: entry[1],
      isLowercase: isLower,
      isRound: ROUND_CHARS.has(ch),
    };
  }
  return {
    familyName,
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    params: { ...DEFAULT_FONT_PARAMS },
    glyphs,
  };
}
