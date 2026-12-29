import { blobToImage } from '../../../lib/media';
import { postScriptGlyphName, type FontPoint, type GlyphDef } from './glyphModel';

const MAX_TRACE_IMAGE_BYTES = 10 * 1024 * 1024;

export interface ImageTraceOptions {
  /** Luminance threshold (0..255, default 160). Pixels darker than threshold become ink. */
  threshold?: number;
  /** Invert image (for white letters on dark background). */
  invert?: boolean;
  /** Simplification tolerance in font units (default 6). */
  simplifyEps?: number;
  /** Target character sequence to assign to detected glyphs in reading order (e.g. "A" or "ABCDEFGHIJKLMNOPQRSTUVWXYZ"). */
  chars?: string;
}

export interface TracedGlyphResult {
  glyphs: GlyphDef[];
  detectedCount: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixels: number;
}

function perpDist(p: FontPoint, a: FontPoint, b: FontPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdp(pts: FontPoint[], eps: number): FontPoint[] {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let idx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], first, last);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdp(pts.slice(0, idx + 1), eps);
    const right = rdp(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function chaikinClosed(pts: FontPoint[], iterations = 1): FontPoint[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) break;
    const next: FontPoint[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      next.push(
        { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 },
        { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 },
      );
    }
    cur = next;
  }
  return cur;
}

/**
 * Extracts closed contours (both outer boundaries and inner holes) from a binary mask
 * using directed grid boundary edge chaining.
 */
function traceMaskContours(mask: Uint8Array, w: number, h: number): FontPoint[][] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] === 1 : false);
  const edgeMap = new Map<string, Array<[number, number]>>();
  const addEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const k = `${x0},${y0}`;
    const list = edgeMap.get(k);
    if (list) list.push([x1, y1]);
    else edgeMap.set(k, [[x1, y1]]);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) addEdge(x, y, x + 1, y);
      if (!at(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) addEdge(x, y + 1, x, y);
    }
  }

  const loops: FontPoint[][] = [];
  for (const [startKey, targets] of edgeMap) {
    while (targets.length > 0) {
      const [sx, sy] = startKey.split(',').map(Number);
      const next = targets.pop()!;
      const poly: FontPoint[] = [{ x: sx, y: sy }];
      let cx = next[0];
      let cy = next[1];
      let guard = 0;
      while ((cx !== sx || cy !== sy) && guard++ < w * h * 4) {
        poly.push({ x: cx, y: cy });
        const list = edgeMap.get(`${cx},${cy}`);
        if (!list || list.length === 0) break;
        const nxt = list.pop()!;
        cx = nxt[0];
        cy = nxt[1];
      }
      if (poly.length >= 4) loops.push(poly);
    }
  }
  return loops;
}

/** Finds connected ink components and merges closely overlapping vertical marks (like dots on 'i'/'j'). */
function segmentGlyphBoxes(mask: Uint8Array, w: number, h: number): BBox[] {
  const visited = new Uint8Array(w * h);
  const boxes: BBox[] = [];
  const queue = new Int32Array(w * h);
  const minPixels = Math.max(8, Math.floor((w * h) * 0.0002));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || visited[idx]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = idx;
      visited[idx] = 1;
      let minX = x, maxX = x, minY = y, maxY = y, pixels = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        pixels++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          [cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (mask[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
      if (pixels >= minPixels) {
        boxes.push({ minX, minY, maxX, maxY, pixels });
      }
    }
  }

  // Sort top-to-bottom by rows, then left-to-right within each row
  if (boxes.length <= 1) return boxes;
  const avgH = boxes.reduce((a, b) => a + (b.maxY - b.minY + 1), 0) / boxes.length;
  const rowTol = Math.max(10, avgH * 0.65);
  boxes.sort((a, b) => {
    const ay = (a.minY + a.maxY) / 2;
    const by = (b.minY + b.maxY) / 2;
    if (Math.abs(ay - by) > rowTol) return ay - by;
    return a.minX - b.minX;
  });
  return boxes;
}

/**
 * Vectorizes an RGBA ImageData (either a single drawn letter or a sheet of letters)
 * into normalized parametric GlyphDefs ready for live editing and .otf export.
 */
export function traceImageDataToGlyphs(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: ImageTraceOptions = {},
): TracedGlyphResult {
  const threshold = options.threshold ?? 160;
  const invert = options.invert ?? false;
  const simplifyEps = options.simplifyEps ?? 6;
  const targetChars = Array.from(options.chars?.trim() || 'ABCDEFGHIJKLMNOPQRSTUVWXYZ').filter((c) => !/\s/.test(c));

  const mask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    if (a < 32) continue;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isInk = invert ? lum > threshold : lum < threshold;
    if (isInk) mask[i] = 1;
  }

  const boxes = targetChars.length === 1
    ? (() => {
        const all = segmentGlyphBoxes(mask, width, height);
        if (all.length === 0) return [];
        // Merge all components into one glyph when targeting a single character
        const merged: BBox = {
          minX: Math.min(...all.map((b) => b.minX)),
          minY: Math.min(...all.map((b) => b.minY)),
          maxX: Math.max(...all.map((b) => b.maxX)),
          maxY: Math.max(...all.map((b) => b.maxY)),
          pixels: all.reduce((s, b) => s + b.pixels, 0),
        };
        return [merged];
      })()
    : segmentGlyphBoxes(mask, width, height);

  const glyphs: GlyphDef[] = [];
  const count = Math.min(boxes.length, targetChars.length);

  for (let i = 0; i < count; i++) {
    const box = boxes[i];
    const ch = targetChars[i];
    const bw = box.maxX - box.minX + 1;
    const bh = box.maxY - box.minY + 1;
    const subMask = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        subMask[y * bw + x] = mask[(box.minY + y) * width + (box.minX + x)];
      }
    }

    const rawLoops = traceMaskContours(subMask, bw, bh);
    const isLower = ch >= 'a' && ch <= 'z';
    const targetH = isLower ? 520 : 700;
    const scale = targetH / Math.max(1, bh);
    const sideBearing = 70;

    const contours: FontPoint[][] = [];
    for (const loop of rawLoops) {
      const scaled = loop.map((p) => ({
        x: sideBearing + p.x * scale,
        y: (bh - p.y) * scale,
      }));
      const simplified = rdp([...scaled, scaled[0]], simplifyEps).slice(0, -1);
      if (simplified.length < 3) continue;
      contours.push(chaikinClosed(simplified, 1));
    }

    if (contours.length > 0) {
      glyphs.push({
        char: ch,
        unicode: ch.codePointAt(0) ?? ch.charCodeAt(0),
        name: postScriptGlyphName(ch, ch.codePointAt(0) ?? ch.charCodeAt(0)),
        advanceWidth: Math.max(220, Math.round(bw * scale + sideBearing * 2)),
        strokes: [],
        contours,
        isLowercase: isLower,
      });
    }
  }

  return { glyphs, detectedCount: boxes.length };
}

/** Browser helper: decodes an uploaded image File into ImageData and traces glyphs. */
export async function traceImageFileToGlyphs(file: File, options: ImageTraceOptions = {}): Promise<TracedGlyphResult> {
  if (file.size > MAX_TRACE_IMAGE_BYTES) {
    throw new Error(`Image "${file.name}" exceeds 10 MB limit.`);
  }
  const img = await blobToImage(file);
  const maxDim = 1200;
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(1, Math.round(img.naturalWidth * ratio));
  const h = Math.max(1, Math.round(img.naturalHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.fillStyle = options.invert ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return traceImageDataToGlyphs(imgData.data, w, h, options);
}
