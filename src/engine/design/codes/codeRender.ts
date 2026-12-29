import type { ShapeSpec, VectorLayer } from '../../types';
import { uid } from '../../../lib/id';
import { addTextLayer, addVectorLayer, deleteLayer, patchLayer } from '../actions';
import { activePageOf } from '../pages';
import { getDoc } from '../docActions';
import { openHistoryGroup } from '../history';
import { computeGs1CheckDigit, encodeBarcode, type BarcodeResult, type BarcodeSymbology } from './barcodeEncoder';
import { encodeQr, type QrEccLevel, type QrMatrixResult } from './qrEncoder';

export type QrModuleStyle = 'square' | 'rounded' | 'dots' | 'diamond';
export type QrCornerStyle = 'square' | 'rounded' | 'dot';

export interface QrRenderParams {
  data: string;
  ecc: QrEccLevel;
  size: number;
  quietZone: number; // modules (ISO recommends >= 4)
  moduleStyle: QrModuleStyle;
  cornerStyle: QrCornerStyle;
  roundness: number; // 0..1
  fgColor: string;
  bgColor: string;
  finderColor?: string;
  plateRadius?: number;
  showBackground: boolean;
  invertColors: boolean;
  logoDataUrl?: string;
  logoScale: number; // 0.1..0.3
  hideDotsBehindLogo: boolean;
}

export interface BarcodeRenderParams {
  symbology: BarcodeSymbology;
  data: string;
  width: number;
  barHeight: number;
  quietZone: number; // modules (ISO recommends >= 10)
  fgColor: string;
  bgColor: string;
  showBackground: boolean;
  invertColors: boolean;
  showText: boolean;
  barRoundness: number; // 0..1
  barWidthRatio?: number; // 0.7..1.05 print-gain BWR compensation
  plateRadius?: number; // 0..24 px
  padY?: number; // 4..32 px
  textSize?: number; // 10..28 px
  textGap?: number; // 2..24 px
  textAlign?: 'left' | 'center' | 'right';
  textPosition?: 'bottom' | 'top';
}

export interface ScannabilityAudit {
  ok: boolean;
  contrastRatio: number;
  warnings: string[];
}

export const DEFAULT_QR_PARAMS: QrRenderParams = {
  data: 'https://opengeneration.studio',
  ecc: 'M',
  size: 320,
  quietZone: 4,
  moduleStyle: 'square',
  cornerStyle: 'square',
  roundness: 0.35,
  fgColor: '#111827',
  bgColor: '#ffffff',
  plateRadius: 0,
  showBackground: true,
  invertColors: false,
  logoScale: 0.2,
  hideDotsBehindLogo: true,
};

export const DEFAULT_BARCODE_PARAMS: BarcodeRenderParams = {
  symbology: 'code128',
  data: 'OGS-2026-001',
  width: 360,
  barHeight: 110,
  quietZone: 10,
  fgColor: '#111827',
  bgColor: '#ffffff',
  showBackground: true,
  invertColors: false,
  showText: true,
  barRoundness: 0,
  barWidthRatio: 1,
  plateRadius: 0,
  padY: 12,
  textSize: 14,
  textGap: 8,
  textAlign: 'center',
  textPosition: 'bottom',
};

const SAFE_LOGO_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const KAPPA = 0.55228475; // cubic Bezier quarter-circle constant
const MAX_QR_SHAPE_PATH = 18_000; // safely under OGS MAX_PATH_LENGTH (20_000)

export function isSafeLogoDataUrl(url?: string): url is string {
  return typeof url === 'string' && SAFE_LOGO_DATA_RE.test(url.trim());
}

function resolveCodeColors(p: { fgColor: string; bgColor: string; invertColors: boolean }): { fg: string; bg: string } {
  return {
    fg: p.invertColors ? p.bgColor : p.fgColor,
    bg: p.invertColors ? p.fgColor : p.bgColor,
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0, 0, 0];
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(fg: string, bg: string): number {
  const l1 = relLuminance(parseHexRgb(fg));
  const l2 = relLuminance(parseHexRgb(bg));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export function auditQrScannability(p: QrRenderParams): ScannabilityAudit {
  const { fg, bg } = resolveCodeColors(p);
  const ratio = contrastRatio(fg, bg);
  const warnings: string[] = [];
  if (ratio < 4.5) warnings.push(`Low contrast (${ratio}:1 · ISO/WCAG recommends ≥ 4.5:1).`);
  if (relLuminance(parseHexRgb(fg)) > relLuminance(parseHexRgb(bg))) {
    warnings.push('Light foreground on dark background may fail on older scanners.');
  }
  if (!p.showBackground) warnings.push('Background plate disabled: ensure canvas provides high contrast.');
  if (p.quietZone < 4) warnings.push(`Quiet zone is ${p.quietZone} modules (ISO/IEC 18004 recommends ≥ 4).`);
  if (p.logoDataUrl && p.logoScale > 0.16 && (p.ecc === 'L' || p.ecc === 'M')) {
    warnings.push('Logo enabled with low ECC: switch to Q or H for reliable scanning.');
  }
  const gs1GtinMatch = p.data.match(/\/01\/(\d{14})(?:\/|\?|$)/);
  if (gs1GtinMatch) {
    const gtin = gs1GtinMatch[1];
    const expected = computeGs1CheckDigit(gtin.slice(0, 13));
    if (expected !== Number(gtin[13])) {
      warnings.push(`GS1 GTIN-14 check digit mismatch (expected ${expected}, got ${gtin[13]}).`);
    }
  }
  return { ok: warnings.length === 0, contrastRatio: ratio, warnings };
}

export function auditBarcodeScannability(p: BarcodeRenderParams, precomputed?: BarcodeResult): ScannabilityAudit {
  const { fg, bg } = resolveCodeColors(p);
  const ratio = contrastRatio(fg, bg);
  const warnings: string[] = [];
  if (ratio < 4.5) warnings.push(`Low contrast (${ratio}:1 · ISO 15416 recommends ≥ 4.5:1).`);
  if (relLuminance(parseHexRgb(fg)) > relLuminance(parseHexRgb(bg))) {
    warnings.push('Inverted light bars on dark background fail on laser scanners.');
  }
  if (p.quietZone < 10) warnings.push(`Quiet zone is ${p.quietZone} modules (GS1/ISO recommends ≥ 10).`);
  if (p.barHeight < 40) warnings.push('Bar height is very short for optical scanners.');
  if (p.barRoundness > 0.2) warnings.push('Rounded bars may reduce GS1 print-grade scannability.');
  let bc = precomputed;
  if (!bc) {
    try { bc = encodeBarcode(p.symbology, p.data); } catch { /* handled by caller */ }
  }
  if (bc) {
    const modW = p.width / (bc.totalModules + p.quietZone * 2);
    if (modW < 0.8) {
      warnings.push(`Narrowest bar is ${modW.toFixed(2)}px (< 0.8px): increase width or shorten payload to prevent bar merging.`);
    }
  }
  return { ok: warnings.length === 0, contrastRatio: ratio, warnings };
}

function isInFinder(x: number, y: number, n: number): boolean {
  return (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
}

function isBehindLogo(x: number, y: number, n: number, logoScale: number): boolean {
  const half = (n * logoScale) / 2;
  const c = n / 2;
  return Math.abs(x + 0.5 - c) <= half && Math.abs(y + 0.5 - c) <= half;
}

const fmt = (v: number) => Number(v.toFixed(2));
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Emits pure absolute M/L/C/Z rect (optional corner radius and winding) compatible with OGS path.ts. */
function rectPath(x: number, y: number, w: number, h: number, r = 0, ccw = false): string {
  const x2 = x + w;
  const y2 = y + h;
  const rr = Math.min(Math.max(0, r), w / 2, h / 2);
  if (rr <= 0.05) {
    return ccw
      ? `M ${fmt(x)} ${fmt(y)} L ${fmt(x)} ${fmt(y2)} L ${fmt(x2)} ${fmt(y2)} L ${fmt(x2)} ${fmt(y)} Z`
      : `M ${fmt(x)} ${fmt(y)} L ${fmt(x2)} ${fmt(y)} L ${fmt(x2)} ${fmt(y2)} L ${fmt(x)} ${fmt(y2)} Z`;
  }
  const k = rr * KAPPA;
  if (!ccw) {
    return [
      `M ${fmt(x + rr)} ${fmt(y)}`,
      `L ${fmt(x2 - rr)} ${fmt(y)}`,
      `C ${fmt(x2 - rr + k)} ${fmt(y)} ${fmt(x2)} ${fmt(y + rr - k)} ${fmt(x2)} ${fmt(y + rr)}`,
      `L ${fmt(x2)} ${fmt(y2 - rr)}`,
      `C ${fmt(x2)} ${fmt(y2 - rr + k)} ${fmt(x2 - rr + k)} ${fmt(y2)} ${fmt(x2 - rr)} ${fmt(y2)}`,
      `L ${fmt(x + rr)} ${fmt(y2)}`,
      `C ${fmt(x + rr - k)} ${fmt(y2)} ${fmt(x)} ${fmt(y2 - rr + k)} ${fmt(x)} ${fmt(y2 - rr)}`,
      `L ${fmt(x)} ${fmt(y + rr)}`,
      `C ${fmt(x)} ${fmt(y + rr - k)} ${fmt(x + rr - k)} ${fmt(y)} ${fmt(x + rr)} ${fmt(y)} Z`,
    ].join(' ');
  }
  return [
    `M ${fmt(x + rr)} ${fmt(y)}`,
    `C ${fmt(x + rr - k)} ${fmt(y)} ${fmt(x)} ${fmt(y + rr - k)} ${fmt(x)} ${fmt(y + rr)}`,
    `L ${fmt(x)} ${fmt(y2 - rr)}`,
    `C ${fmt(x)} ${fmt(y2 - rr + k)} ${fmt(x + rr - k)} ${fmt(y2)} ${fmt(x + rr)} ${fmt(y2)}`,
    `L ${fmt(x2 - rr)} ${fmt(y2)}`,
    `C ${fmt(x2 - rr + k)} ${fmt(y2)} ${fmt(x2)} ${fmt(y2 - rr + k)} ${fmt(x2)} ${fmt(y2 - rr)}`,
    `L ${fmt(x2)} ${fmt(y + rr)}`,
    `C ${fmt(x2)} ${fmt(y + rr - k)} ${fmt(x2 - rr + k)} ${fmt(y)} ${fmt(x2 - rr)} ${fmt(y)} Z`,
  ].join(' ');
}

function circlePath(cx: number, cy: number, r: number): string {
  const k = r * KAPPA;
  return [
    `M ${fmt(cx)} ${fmt(cy - r)}`,
    `C ${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + r)} ${fmt(cy)}`,
    `C ${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)}`,
    `C ${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - r)} ${fmt(cy)}`,
    `C ${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} Z`,
  ].join(' ');
}

function finderPathD(ox: number, oy: number, cell: number, style: QrCornerStyle): string {
  const w7 = cell * 7;
  const w5 = cell * 5;
  const w3 = cell * 3;
  const rOut = style === 'dot' ? w7 / 2 : style === 'rounded' ? cell * 1.4 : 0;
  const rIn = style === 'dot' ? w5 / 2 : style === 'rounded' ? cell * 0.9 : 0;
  const rDot = style === 'dot' ? w3 / 2 : style === 'rounded' ? cell * 0.65 : 0;
  return [
    rectPath(ox, oy, w7, w7, rOut, false),
    rectPath(ox + cell, oy + cell, w5, w5, rIn, true),
    rectPath(ox + cell * 2, oy + cell * 2, w3, w3, rDot, false),
  ].join(' ');
}

function buildQrModuleParts(qr: QrMatrixResult, p: QrRenderParams): { parts: string[]; totalSize: number } {
  const n = qr.size;
  const totalMods = n + p.quietZone * 2;
  const cell = p.size / totalMods;
  const pad = p.quietZone * cell;
  const parts: string[] = [
    finderPathD(pad, pad, cell, p.cornerStyle),
    finderPathD(pad + (n - 7) * cell, pad, cell, p.cornerStyle),
    finderPathD(pad, pad + (n - 7) * cell, cell, p.cornerStyle),
  ];

  const hasValidLogo = isSafeLogoDataUrl(p.logoDataUrl);
  const useLogoMask = hasValidLogo && p.hideDotsBehindLogo;
  const r = p.moduleStyle === 'rounded' ? Math.max(0, Math.min(0.5, p.roundness * 0.5)) * cell : 0;
  const isActive = (x: number, y: number): boolean =>
    Boolean(qr.modules[y][x]) &&
    !isInFinder(x, y, n) &&
    !(useLogoMask && !qr.isFunction[y][x] && isBehindLogo(x, y, n, p.logoScale));

  const mergeSquareRuns = p.moduleStyle === 'square' || (p.moduleStyle === 'rounded' && r <= 0.1);
  for (let y = 0; y < n; y++) {
    const py = pad + y * cell;
    for (let x = 0; x < n; x++) {
      if (!isActive(x, y)) continue;
      if (mergeSquareRuns) {
        let end = x + 1;
        while (end < n && isActive(end, y)) end++;
        parts.push(rectPath(pad + x * cell, py, (end - x) * cell, cell, 0));
        x = end - 1;
        continue;
      }
      const px = pad + x * cell;
      if (p.moduleStyle === 'dots') {
        parts.push(circlePath(px + cell / 2, py + cell / 2, cell * 0.44));
      } else if (p.moduleStyle === 'diamond') {
        const cx = px + cell / 2;
        const cy = py + cell / 2;
        const h = cell * 0.48;
        parts.push(`M ${fmt(cx)} ${fmt(cy - h)} L ${fmt(cx + h)} ${fmt(cy)} L ${fmt(cx)} ${fmt(cy + h)} L ${fmt(cx - h)} ${fmt(cy)} Z`);
      } else {
        const inset = cell * 0.04;
        parts.push(rectPath(px + inset, py + inset, cell - inset * 2, cell - inset * 2, r));
      }
    }
  }
  return { parts, totalSize: p.size };
}

function chunkPathParts(parts: readonly string[], maxLen = MAX_QR_SHAPE_PATH): string[] {
  const chunks: string[] = [];
  let cur = '';
  for (const part of parts) {
    if (!cur) {
      cur = part;
    } else if (cur.length + 1 + part.length <= maxLen) {
      cur += ` ${part}`;
    } else {
      chunks.push(cur);
      cur = part;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export function renderQrSvg(p: QrRenderParams, precomputedQr?: QrMatrixResult): { svg: string; qr: QrMatrixResult; audit: ScannabilityAudit } {
  if (!p.data.length) throw new Error('QR payload cannot be empty.');
  const qr = precomputedQr ?? encodeQr(p.data, p.ecc);
  const { fg, bg } = resolveCodeColors(p);
  const { parts, totalSize } = buildQrModuleParts(qr, p);
  const pathEls = chunkPathParts(parts)
    .map((d) => `<path d="${d}" fill="${escXml(fg)}" fill-rule="evenodd" />`)
    .join('');
  const pr = Math.max(0, Math.min(totalSize / 4, p.plateRadius ?? 0));
  const bgEl = p.showBackground ? `<rect x="0" y="0" width="${fmt(totalSize)}" height="${fmt(totalSize)}"${pr > 0 ? ` rx="${fmt(pr)}" ry="${fmt(pr)}"` : ''} fill="${escXml(bg)}" />` : '';
  let logoEl = '';
  if (isSafeLogoDataUrl(p.logoDataUrl)) {
    const logoSize = totalSize * (qr.size / (qr.size + p.quietZone * 2)) * p.logoScale;
    const pos = (totalSize - logoSize) / 2;
    const pad = logoSize * 0.1;
    logoEl =
      `<rect data-ogs-logo-bg="1" x="${fmt(pos - pad)}" y="${fmt(pos - pad)}" width="${fmt(logoSize + pad * 2)}" height="${fmt(logoSize + pad * 2)}" rx="${fmt(pad * 1.5)}" fill="${escXml(bg)}" />` +
      `<image href="${escXml(p.logoDataUrl.trim())}" x="${fmt(pos)}" y="${fmt(pos)}" width="${fmt(logoSize)}" height="${fmt(logoSize)}" preserveAspectRatio="xMidYMid meet" />`;
  }
  const { logoDataUrl: _omitLogo, ...metaQr } = p;
  void _omitLogo;
  const metaAttr = escXml(JSON.stringify({ mode: 'qr', qr: metaQr }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-ogs-code="${metaAttr}" viewBox="0 0 ${fmt(totalSize)} ${fmt(totalSize)}" width="${fmt(totalSize)}" height="${fmt(totalSize)}">${bgEl}${pathEls}${logoEl}</svg>`;
  return { svg, qr, audit: auditQrScannability(p) };
}

export function qrToShapes(p: QrRenderParams, offsetX = 0, offsetY = 0): { shapes: ShapeSpec[]; qr: QrMatrixResult } {
  if (!p.data.length) throw new Error('QR payload cannot be empty.');
  const qr = encodeQr(p.data, p.ecc);
  const { fg, bg } = resolveCodeColors(p);
  const { parts, totalSize } = buildQrModuleParts(qr, p);
  const chunks = chunkPathParts(parts);
  const pr = Math.max(0, Math.min(totalSize / 4, p.plateRadius ?? 0));
  const shapes: ShapeSpec[] = [];
  if (p.showBackground) {
    shapes.push({
      type: 'rect',
      name: 'QR Background',
      x: offsetX,
      y: offsetY,
      w: totalSize,
      h: totalSize,
      fill: bg,
      stroke: null,
      strokeWidth: 0,
      radius: pr,
      ...(pr > 0 ? { rx: pr, ry: pr } : {}),
    });
  }
  chunks.forEach((d, idx) => {
    shapes.push({
      type: 'path',
      name: chunks.length === 1 ? `QR v${qr.version} (${qr.ecc})` : `QR v${qr.version} (${qr.ecc}) #${idx + 1}`,
      d,
      box0: { x: 0, y: 0, w: totalSize, h: totalSize },
      x: offsetX,
      y: offsetY,
      w: totalSize,
      h: totalSize,
      fill: fg,
      fillRule: 'evenodd',
      stroke: null,
      strokeWidth: 0,
      radius: 0,
    });
  });
  return { shapes, qr };
}

function buildBarcodeBarsPath(bc: BarcodeResult, p: BarcodeRenderParams): { d: string; totalW: number; totalH: number; padX: number; barsY: number; textY: number; textSize: number } {
  const totalMods = bc.totalModules + p.quietZone * 2;
  const modW = p.width / totalMods;
  const padX = p.quietZone * modW;
  const bw = bc.bearerBox ? Math.max(3, modW * 2) : 0;
  const basePadY = p.padY ?? 12;
  const padY = bc.bearerBox ? Math.max(basePadY, Math.ceil(bw) + 4) : basePadY;
  const hasTall = bc.bars.some((b) => b.tall);
  const textOnTop = p.showText && p.textPosition === 'top';
  // ISO/IEC 15420 §4.3.3: guard bars (and 1st/last digit in UPC-A) extend downward by 5X
  const guardExt = hasTall && !textOnTop ? Math.min(18, Math.max(6, Math.round(modW * 5))) : 0;
  const textSize = Math.max(8, Math.min(32, p.textSize ?? 14));
  const textGap = Math.max(2, Math.min(28, p.textGap ?? 8));
  const effectiveBottomGap = Math.max(textGap, guardExt + 2);
  const textZone = p.showText ? textSize + (textOnTop ? textGap : effectiveBottomGap) + 6 : guardExt;
  const barsY = padY + (textOnTop ? textZone : 0);
  const totalH = padY * 2 + p.barHeight + textZone;
  const rr = Math.min(modW * 0.45, p.barRoundness * modW * 0.5);
  const bwr = Math.max(0.7, Math.min(1.05, p.barWidthRatio ?? 1));
  const parts: string[] = [];

  if (bc.bearerBox) {
    const bearerX = Math.max(2, padX - bw);
    const bearerW = Math.min(p.width - bearerX * 2, bc.totalModules * modW + bw * 2);
    parts.push(
      rectPath(bearerX, barsY - bw, bearerW, bw, 0),
      rectPath(bearerX, barsY + p.barHeight, bearerW, bw, 0),
    );
  }

  for (const bar of bc.bars) {
    const rawW = bar.w * modW;
    const w = Math.max(0.5, rawW * bwr);
    const x = padX + bar.x * modW + (rawW - w) / 2;
    const h = bar.tall && guardExt > 0 ? p.barHeight + guardExt : p.barHeight;
    parts.push(rectPath(x, barsY, w, h, rr));
  }
  const textY = textOnTop ? padY + textSize : barsY + p.barHeight + effectiveBottomGap + textSize;
  return { d: parts.join(' '), totalW: p.width, totalH, padX, barsY, textY, textSize };
}

export function renderBarcodeSvg(p: BarcodeRenderParams): { svg: string; barcode: BarcodeResult; audit: ScannabilityAudit } {
  const barcode = encodeBarcode(p.symbology, p.data);
  const { fg, bg } = resolveCodeColors(p);
  const { d, totalW, totalH, padX, textY, textSize } = buildBarcodeBarsPath(barcode, p);
  const pr = Math.max(0, Math.min(totalH / 3, p.plateRadius ?? 0));
  const bgEl = p.showBackground ? `<rect x="0" y="0" width="${fmt(totalW)}" height="${fmt(totalH)}"${pr > 0 ? ` rx="${fmt(pr)}" ry="${fmt(pr)}"` : ''} fill="${escXml(bg)}" />` : '';
  const align = p.textAlign ?? 'center';
  const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
  const tx = align === 'left' ? padX : align === 'right' ? totalW - padX : totalW / 2;
  const txtEl = p.showText
    ? `<text x="${fmt(tx)}" y="${fmt(textY)}" text-anchor="${anchor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fmt(textSize)}" letter-spacing="1.5" fill="${escXml(fg)}">${escXml(barcode.displayText)}</text>`
    : '';
  const metaAttr = escXml(JSON.stringify({ mode: 'barcode', barcode: p }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-ogs-code="${metaAttr}" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH)}" width="${fmt(totalW)}" height="${fmt(totalH)}">${bgEl}<path d="${d}" fill="${escXml(fg)}" />${txtEl}</svg>`;
  return { svg, barcode, audit: auditBarcodeScannability(p, barcode) };
}

export function barcodeToShapes(p: BarcodeRenderParams, offsetX = 0, offsetY = 0): { shapes: ShapeSpec[]; barcode: BarcodeResult; totalW: number; totalH: number; textY: number; textSize: number } {
  const barcode = encodeBarcode(p.symbology, p.data);
  const { fg, bg } = resolveCodeColors(p);
  const { d, totalW, totalH, textY, textSize } = buildBarcodeBarsPath(barcode, p);
  const pr = Math.max(0, Math.min(totalH / 3, p.plateRadius ?? 0));
  const shapes: ShapeSpec[] = [];
  if (p.showBackground) {
    shapes.push({
      type: 'rect',
      name: 'Barcode Background',
      x: offsetX,
      y: offsetY,
      w: totalW,
      h: totalH,
      fill: bg,
      stroke: null,
      strokeWidth: 0,
      radius: pr,
      ...(pr > 0 ? { rx: pr, ry: pr } : {}),
    });
  }
  shapes.push({
    type: 'path',
    name: `${barcode.symbology.toUpperCase()} Bars`,
    d,
    box0: { x: 0, y: 0, w: totalW, h: totalH },
    x: offsetX,
    y: offsetY,
    w: totalW,
    h: totalH,
    fill: fg,
    stroke: null,
    strokeWidth: 0,
    radius: 0,
  });
  return { shapes, barcode, totalW, totalH, textY, textSize };
}

/** Inserts a parametric QR code as an editable vector layer centered on the active page. */
export function insertQrToDoc(sessionId: string, docId: string, params: QrRenderParams): { layerId: string; version: number; size: number } {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No active document.');
  const page = activePageOf(doc);
  const ox = Math.round(page.x + (page.width - params.size) / 2);
  const oy = Math.round(page.y + (page.height - params.size) / 2);
  const vecParams = params.logoDataUrl ? { ...params, logoDataUrl: undefined } : params;
  const { shapes, qr } = qrToShapes(vecParams, ox, oy);
  const layerId = addVectorLayer(sessionId, docId, shapes, 'QR Code');
  if (!layerId) throw new Error('Could not insert QR layer.');
  patchLayer(sessionId, docId, layerId, { codeSpec: { kind: 'qr', params: { ...vecParams } } }, { record: false });
  return { layerId, version: qr.version, size: qr.size };
}

/** Updates an existing parametric QR vector layer in place, preserving its canvas position. */
export function updateQrLayer(sessionId: string, docId: string, layerId: string, params: QrRenderParams): { layerId: string; version: number; size: number } {
  const doc = getDoc(sessionId, docId);
  const layer = doc?.layers.find((l): l is VectorLayer => l.id === layerId && l.type === 'vector');
  if (!layer) throw new Error('QR layer not found.');
  if (layer.locked) throw new Error('Cannot update a locked QR layer.');
  const ox = layer.shapes[0]?.x ?? 0;
  const oy = layer.shapes[0]?.y ?? 0;
  const vecParams = params.logoDataUrl ? { ...params, logoDataUrl: undefined } : params;
  const { shapes, qr } = qrToShapes(vecParams, ox, oy);
  patchLayer(sessionId, docId, layerId, {
    shapes: shapes.map((s) => ({ ...s, id: uid('sh') })),
    codeSpec: { kind: 'qr', params: { ...vecParams } },
  });
  return { layerId, version: qr.version, size: qr.size };
}

/** Inserts a parametric 1D barcode as an editable vector layer (+ optional human-readable text layer) as one atomic undo step. */
export function insertBarcodeToDoc(sessionId: string, docId: string, params: BarcodeRenderParams): { layerId: string; textLayerId?: string; displayText: string } {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No active document.');
  const page = activePageOf(doc);
  const built = barcodeToShapes(params, 0, 0);
  const ox = Math.round(page.x + (page.width - built.totalW) / 2);
  const oy = Math.round(page.y + (page.height - built.totalH) / 2);
  const placedShapes = built.shapes.map((s) => ({ ...s, x: s.x + ox, y: s.y + oy }));
  const group = openHistoryGroup(docId, { join: true });
  try {
    const layerId = addVectorLayer(sessionId, docId, placedShapes, params.symbology.toUpperCase());
    if (!layerId) throw new Error('Could not insert barcode layer.');
    let textLayerId: string | undefined;
    if (params.showText) {
      const { fg } = resolveCodeColors(params);
      const tid = addTextLayer(
        sessionId,
        docId,
        built.barcode.displayText,
        { x: ox, y: Math.round(oy + built.textY - built.textSize), width: built.totalW },
        { fontFamily: 'Inter', fontSize: built.textSize, fontWeight: 500, align: params.textAlign ?? 'center', letterSpacing: 1.5, color: fg },
        `${params.symbology.toUpperCase()} Label`,
      );
      if (tid) textLayerId = tid;
    }
    patchLayer(
      sessionId,
      docId,
      layerId,
      { codeSpec: { kind: 'barcode', params: { ...params }, ...(textLayerId ? { textLayerId } : {}) } },
      { record: false },
    );
    return { layerId, ...(textLayerId ? { textLayerId } : {}), displayText: built.barcode.displayText };
  } finally {
    group.close();
  }
}

/** Updates an existing parametric 1D barcode vector layer (and its linked label text layer) in one atomic undo step. */
export function updateBarcodeLayer(sessionId: string, docId: string, layerId: string, params: BarcodeRenderParams): { layerId: string; textLayerId?: string; displayText: string } {
  const doc = getDoc(sessionId, docId);
  const layer = doc?.layers.find((l): l is VectorLayer => l.id === layerId && l.type === 'vector');
  if (!layer) throw new Error('Barcode layer not found.');
  if (layer.locked) throw new Error('Cannot update a locked barcode layer.');
  const ox = layer.shapes[0]?.x ?? 0;
  const oy = layer.shapes[0]?.y ?? 0;
  const built = barcodeToShapes(params, ox, oy);
  const { fg } = resolveCodeColors(params);

  let textLayerId = layer.codeSpec?.textLayerId;
  const linkedText = textLayerId ? doc?.layers.find((l) => l.id === textLayerId && l.type === 'text') : undefined;
  const hasLinkedText = Boolean(linkedText);
  if (linkedText?.locked) {
    throw new Error('Cannot update barcode while its linked label layer is locked.');
  }

  const group = openHistoryGroup(docId, { join: true });
  try {
    if (params.showText) {
      const textProps = {
        name: `${params.symbology.toUpperCase()} Label`,
        text: built.barcode.displayText,
        x: ox,
        y: Math.round(oy + built.textY - built.textSize),
        width: built.totalW,
        fontSize: built.textSize,
        align: params.textAlign ?? 'center',
        color: fg,
        visible: true,
      };
      if (hasLinkedText && textLayerId) {
        patchLayer(sessionId, docId, textLayerId, textProps);
      } else {
        const tid = addTextLayer(
          sessionId,
          docId,
          built.barcode.displayText,
          { x: textProps.x, y: textProps.y, width: textProps.width },
          { fontFamily: 'Inter', fontSize: built.textSize, fontWeight: 500, align: params.textAlign ?? 'center', letterSpacing: 1.5, color: fg },
          textProps.name,
        );
        textLayerId = tid ?? undefined;
      }
    } else if (hasLinkedText && textLayerId) {
      deleteLayer(sessionId, docId, textLayerId);
      textLayerId = undefined;
    }

    patchLayer(sessionId, docId, layerId, {
      name: params.symbology.toUpperCase(),
      shapes: built.shapes.map((s) => ({ ...s, id: uid('sh') })),
      codeSpec: { kind: 'barcode', params: { ...params }, ...(textLayerId ? { textLayerId } : {}) },
    });
    return { layerId, ...(textLayerId ? { textLayerId } : {}), displayText: built.barcode.displayText };
  } finally {
    group.close();
  }
}
