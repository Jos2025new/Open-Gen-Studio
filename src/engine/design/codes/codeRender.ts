import type { ShapeSpec } from '../../types';
import { addTextLayer, addVectorLayer } from '../actions';
import { activePageOf } from '../pages';
import { getDoc } from '../docActions';
import { encodeBarcode, type BarcodeResult, type BarcodeSymbology } from './barcodeEncoder';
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
  showBackground: boolean;
  invertColors: boolean;
  logoDataUrl?: string;
  logoScale: number; // 0.1..0.32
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
};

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
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const ratio = contrastRatio(fg, bg);
  const warnings: string[] = [];
  if (ratio < 4.5) warnings.push(`Low contrast (${ratio}:1 · ISO/WCAG recommends ≥ 4.5:1).`);
  if (relLuminance(parseHexRgb(fg)) > relLuminance(parseHexRgb(bg))) {
    warnings.push('Light foreground on dark background may fail on older scanners.');
  }
  if (p.quietZone < 4) warnings.push(`Quiet zone is ${p.quietZone} modules (ISO/IEC 18004 recommends ≥ 4).`);
  if (p.logoDataUrl && p.logoScale > 0.16 && (p.ecc === 'L' || p.ecc === 'M')) {
    warnings.push('Logo enabled with low ECC: switch to Q or H for reliable scanning.');
  }
  return { ok: warnings.length === 0, contrastRatio: ratio, warnings };
}

export function auditBarcodeScannability(p: BarcodeRenderParams): ScannabilityAudit {
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const ratio = contrastRatio(fg, bg);
  const warnings: string[] = [];
  if (ratio < 4.5) warnings.push(`Low contrast (${ratio}:1 · ISO 15416 recommends ≥ 4.5:1).`);
  if (p.quietZone < 10) warnings.push(`Quiet zone is ${p.quietZone} modules (GS1/ISO recommends ≥ 10).`);
  if (p.barHeight < 40) warnings.push('Bar height is very short for optical scanners.');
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

function finderPathD(ox: number, oy: number, cell: number, style: QrCornerStyle): string {
  const w7 = cell * 7;
  const w5 = cell * 5;
  const w3 = cell * 3;
  const rOut = style === 'dot' ? w7 / 2 : style === 'rounded' ? cell * 1.4 : 0;
  const rIn = style === 'dot' ? w5 / 2 : style === 'rounded' ? cell * 0.9 : 0;
  const rDot = style === 'dot' ? w3 / 2 : style === 'rounded' ? cell * 0.65 : 0;
  const rectPath = (x: number, y: number, w: number, h: number, r: number, ccw = false) => {
    const rr = Math.min(r, w / 2, h / 2);
    if (rr <= 0.01) {
      return ccw
        ? `M ${fmt(x)} ${fmt(y)} L ${fmt(x)} ${fmt(y + h)} L ${fmt(x + w)} ${fmt(y + h)} L ${fmt(x + w)} ${fmt(y)} Z`
        : `M ${fmt(x)} ${fmt(y)} L ${fmt(x + w)} ${fmt(y)} L ${fmt(x + w)} ${fmt(y + h)} L ${fmt(x)} ${fmt(y + h)} Z`;
    }
    if (!ccw) {
      return `M ${fmt(x + rr)} ${fmt(y)} L ${fmt(x + w - rr)} ${fmt(y)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + w)} ${fmt(y + rr)} L ${fmt(x + w)} ${fmt(y + h - rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + w - rr)} ${fmt(y + h)} L ${fmt(x + rr)} ${fmt(y + h)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x)} ${fmt(y + h - rr)} L ${fmt(x)} ${fmt(y + rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + rr)} ${fmt(y)} Z`;
    }
    return `M ${fmt(x + rr)} ${fmt(y)} A ${fmt(rr)} ${fmt(rr)} 0 0 0 ${fmt(x)} ${fmt(y + rr)} L ${fmt(x)} ${fmt(y + h - rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 0 ${fmt(x + rr)} ${fmt(y + h)} L ${fmt(x + w - rr)} ${fmt(y + h)} A ${fmt(rr)} ${fmt(rr)} 0 0 0 ${fmt(x + w)} ${fmt(y + h - rr)} L ${fmt(x + w)} ${fmt(y + rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 0 ${fmt(x + w - rr)} ${fmt(y)} Z`;
  };
  return [
    rectPath(ox, oy, w7, w7, rOut, false),
    rectPath(ox + cell, oy + cell, w5, w5, rIn, true),
    rectPath(ox + cell * 2, oy + cell * 2, w3, w3, rDot, false),
  ].join(' ');
}

function buildQrCompoundPath(qr: QrMatrixResult, p: QrRenderParams): { d: string; cell: number; totalSize: number } {
  const n = qr.size;
  const totalMods = n + p.quietZone * 2;
  const cell = p.size / totalMods;
  const pad = p.quietZone * cell;
  const parts: string[] = [];

  // 3 Finder patterns
  parts.push(finderPathD(pad, pad, cell, p.cornerStyle));
  parts.push(finderPathD(pad + (n - 7) * cell, pad, cell, p.cornerStyle));
  parts.push(finderPathD(pad, pad + (n - 7) * cell, cell, p.cornerStyle));

  const useLogoMask = Boolean(p.logoDataUrl && p.hideDotsBehindLogo);
  const r = p.moduleStyle === 'rounded' ? Math.max(0, Math.min(0.5, p.roundness * 0.5)) * cell : 0;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.modules[y][x]) continue;
      if (isInFinder(x, y, n)) continue;
      if (useLogoMask && isBehindLogo(x, y, n, p.logoScale)) continue;
      const px = pad + x * cell;
      const py = pad + y * cell;
      if (p.moduleStyle === 'dots') {
        const rad = cell * 0.44;
        const cx = px + cell / 2;
        const cy = py + cell / 2;
        parts.push(`M ${fmt(cx - rad)} ${fmt(cy)} A ${fmt(rad)} ${fmt(rad)} 0 1 0 ${fmt(cx + rad)} ${fmt(cy)} A ${fmt(rad)} ${fmt(rad)} 0 1 0 ${fmt(cx - rad)} ${fmt(cy)} Z`);
      } else if (p.moduleStyle === 'diamond') {
        const cx = px + cell / 2;
        const cy = py + cell / 2;
        const h = cell * 0.48;
        parts.push(`M ${fmt(cx)} ${fmt(cy - h)} L ${fmt(cx + h)} ${fmt(cy)} L ${fmt(cx)} ${fmt(cy + h)} L ${fmt(cx - h)} ${fmt(cy)} Z`);
      } else if (r > 0.1) {
        const inset = cell * 0.04;
        const w = cell - inset * 2;
        const rr = Math.min(r, w / 2);
        const rx = px + inset;
        const ry = py + inset;
        parts.push(`M ${fmt(rx + rr)} ${fmt(ry)} L ${fmt(rx + w - rr)} ${fmt(ry)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(rx + w)} ${fmt(ry + rr)} L ${fmt(rx + w)} ${fmt(ry + w - rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(rx + w - rr)} ${fmt(ry + w)} L ${fmt(rx + rr)} ${fmt(ry + w)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(rx)} ${fmt(ry + w - rr)} L ${fmt(rx)} ${fmt(ry + rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(rx + rr)} ${fmt(ry)} Z`);
      } else {
        parts.push(`M ${fmt(px)} ${fmt(py)} h ${fmt(cell)} v ${fmt(cell)} h ${fmt(-cell)} Z`);
      }
    }
  }
  return { d: parts.join(' '), cell, totalSize: p.size };
}

export function renderQrSvg(p: QrRenderParams): { svg: string; qr: QrMatrixResult; audit: ScannabilityAudit } {
  const qr = encodeQr(p.data || ' ', p.ecc);
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const { d, totalSize } = buildQrCompoundPath(qr, p);
  const bgEl = p.showBackground ? `<rect x="0" y="0" width="${fmt(totalSize)}" height="${fmt(totalSize)}" fill="${escXml(bg)}" />` : '';
  let logoEl = '';
  if (p.logoDataUrl) {
    const logoSize = totalSize * (qr.size / (qr.size + p.quietZone * 2)) * p.logoScale;
    const lx = (totalSize - logoSize) / 2;
    const pad = logoSize * 0.1;
    logoEl =
      `<rect x="${fmt(lx - pad)}" y="${fmt(lx - pad)}" width="${fmt(logoSize + pad * 2)}" height="${fmt(logoSize + pad * 2)}" rx="${fmt(pad * 1.5)}" fill="${escXml(bg)}" />` +
      `<image href="${escXml(p.logoDataUrl)}" x="${fmt(lx)}" y="${fmt(lx)}" width="${fmt(logoSize)}" height="${fmt(logoSize)}" preserveAspectRatio="xMidYMid meet" />`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalSize)} ${fmt(totalSize)}" width="${fmt(totalSize)}" height="${fmt(totalSize)}">${bgEl}<path d="${d}" fill="${escXml(fg)}" fill-rule="evenodd" />${logoEl}</svg>`;
  return { svg, qr, audit: auditQrScannability(p) };
}

export function qrToShapes(p: QrRenderParams, offsetX = 0, offsetY = 0): { shapes: ShapeSpec[]; qr: QrMatrixResult } {
  const qr = encodeQr(p.data || ' ', p.ecc);
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const { d, totalSize } = buildQrCompoundPath(qr, p);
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
      radius: 0,
    });
  }
  shapes.push({
    type: 'path',
    name: `QR v${qr.version} (${qr.ecc})`,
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
  return { shapes, qr };
}

function buildBarcodeBarsPath(bc: BarcodeResult, p: BarcodeRenderParams): { d: string; totalW: number; totalH: number; textY: number } {
  const totalMods = bc.totalModules + p.quietZone * 2;
  const modW = p.width / totalMods;
  const padX = p.quietZone * modW;
  const padY = 12;
  const textZone = p.showText ? 26 : 0;
  const totalH = padY * 2 + p.barHeight + textZone;
  const rr = Math.min(modW * 0.45, p.barRoundness * modW * 0.5);
  const parts: string[] = [];

  if (bc.bearerBox) {
    const bw = Math.max(3, modW * 2);
    parts.push(
      `M ${fmt(padX - bw)} ${fmt(padY - bw)} h ${fmt(bc.totalModules * modW + bw * 2)} v ${fmt(bw)} h ${fmt(-(bc.totalModules * modW + bw * 2))} Z`,
      `M ${fmt(padX - bw)} ${fmt(padY + p.barHeight)} h ${fmt(bc.totalModules * modW + bw * 2)} v ${fmt(bw)} h ${fmt(-(bc.totalModules * modW + bw * 2))} Z`,
    );
  }

  for (const bar of bc.bars) {
    const x = padX + bar.x * modW;
    const w = bar.w * modW;
    const h = bar.tall && p.showText ? p.barHeight + 8 : p.barHeight;
    if (rr > 0.15) {
      parts.push(`M ${fmt(x + rr)} ${fmt(padY)} L ${fmt(x + w - rr)} ${fmt(padY)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + w)} ${fmt(padY + rr)} L ${fmt(x + w)} ${fmt(padY + h - rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + w - rr)} ${fmt(padY + h)} L ${fmt(x + rr)} ${fmt(padY + h)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x)} ${fmt(padY + h - rr)} L ${fmt(x)} ${fmt(padY + rr)} A ${fmt(rr)} ${fmt(rr)} 0 0 1 ${fmt(x + rr)} ${fmt(padY)} Z`);
    } else {
      parts.push(`M ${fmt(x)} ${fmt(padY)} h ${fmt(w)} v ${fmt(h)} h ${fmt(-w)} Z`);
    }
  }
  return { d: parts.join(' '), totalW: p.width, totalH, textY: padY + p.barHeight + 19 };
}

export function renderBarcodeSvg(p: BarcodeRenderParams): { svg: string; barcode: BarcodeResult; audit: ScannabilityAudit } {
  const barcode = encodeBarcode(p.symbology, p.data);
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const { d, totalW, totalH, textY } = buildBarcodeBarsPath(barcode, p);
  const bgEl = p.showBackground ? `<rect x="0" y="0" width="${fmt(totalW)}" height="${fmt(totalH)}" fill="${escXml(bg)}" />` : '';
  const txtEl = p.showText
    ? `<text x="${fmt(totalW / 2)}" y="${fmt(textY)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" letter-spacing="1.5" fill="${escXml(fg)}">${escXml(barcode.displayText)}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH)}" width="${fmt(totalW)}" height="${fmt(totalH)}">${bgEl}<path d="${d}" fill="${escXml(fg)}" />${txtEl}</svg>`;
  return { svg, barcode, audit: auditBarcodeScannability(p) };
}

export function barcodeToShapes(p: BarcodeRenderParams, offsetX = 0, offsetY = 0): { shapes: ShapeSpec[]; barcode: BarcodeResult; totalW: number; totalH: number } {
  const barcode = encodeBarcode(p.symbology, p.data);
  const fg = p.invertColors ? p.bgColor : p.fgColor;
  const bg = p.invertColors ? p.fgColor : p.bgColor;
  const { d, totalW, totalH } = buildBarcodeBarsPath(barcode, p);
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
      radius: 0,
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
  return { shapes, barcode, totalW, totalH };
}

/** Inserts a parametric QR code as an editable vector layer centered on the active page. */
export function insertQrToDoc(sessionId: string, docId: string, params: QrRenderParams): { layerId: string; version: number; size: number } {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No active document.');
  const page = activePageOf(doc);
  const ox = Math.round(page.x + (page.width - params.size) / 2);
  const oy = Math.round(page.y + (page.height - params.size) / 2);
  const { shapes, qr } = qrToShapes(params, ox, oy);
  const layerId = addVectorLayer(sessionId, docId, shapes, `QR · ${params.data.slice(0, 24)}`);
  if (!layerId) throw new Error('Could not insert QR layer.');
  return { layerId, version: qr.version, size: qr.size };
}

/** Inserts a parametric 1D barcode as an editable vector layer (+ optional human-readable text layer). */
export function insertBarcodeToDoc(sessionId: string, docId: string, params: BarcodeRenderParams): { layerId: string; textLayerId?: string; displayText: string } {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('No active document.');
  const page = activePageOf(doc);
  const { barcode, totalW, totalH } = barcodeToShapes(params, 0, 0);
  const ox = Math.round(page.x + (page.width - totalW) / 2);
  const oy = Math.round(page.y + (page.height - totalH) / 2);
  const placed = barcodeToShapes(params, ox, oy);
  const layerId = addVectorLayer(sessionId, docId, placed.shapes, `${params.symbology.toUpperCase()} · ${barcode.displayText}`);
  if (!layerId) throw new Error('Could not insert barcode layer.');
  let textLayerId: string | undefined;
  if (params.showText) {
    const fg = params.invertColors ? params.bgColor : params.fgColor;
    const tid = addTextLayer(
      sessionId,
      docId,
      barcode.displayText,
      { x: ox, y: oy + 12 + params.barHeight + 4, width: totalW },
      { fontFamily: 'Inter', fontSize: 14, fontWeight: 500, align: 'center', letterSpacing: 1.5, color: fg },
      `${params.symbology.toUpperCase()} Label`,
    );
    if (tid) textLayerId = tid;
  }
  return { layerId, ...(textLayerId ? { textLayerId } : {}), displayText: barcode.displayText };
}
