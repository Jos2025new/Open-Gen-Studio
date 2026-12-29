import { blobToImage } from '../../../lib/media';
import {
  CODE128_PATTERNS,
  CODE39_MAP,
  EAN_G,
  EAN_L,
  EAN_PARITY,
  EAN_R,
  computeGs1CheckDigit,
  type BarcodeSymbology,
} from './barcodeEncoder';
import { isSafeLogoDataUrl, type BarcodeRenderParams, type QrRenderParams } from './codeRender';
import { DEFAULT_QR_PAYLOAD_FIELDS, parseQrPayloadToFields, type QrPayloadFields, type QrPayloadKind } from './payloads';

export { parseQrPayloadToFields };

export interface DecodedExternalCode {
  mode: 'qr' | 'barcode';
  symbology?: BarcodeSymbology;
  rawValue: string;
  source: 'ogs-svg' | 'barcode-detector' | 'scanline-1d';
  qrParams?: Partial<QrRenderParams>;
  barcodeParams?: Partial<BarcodeRenderParams>;
  payloadKind?: QrPayloadKind;
  payloadFields?: Partial<QrPayloadFields>;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;
const QR_ECCS = new Set(['L', 'M', 'Q', 'H']);
const QR_MODULES = new Set(['square', 'rounded', 'dots', 'diamond']);
const QR_CORNERS = new Set(['square', 'rounded', 'dot']);
const BC_SYMS = new Set<BarcodeSymbology>(['code128', 'ean13', 'upca', 'code39', 'itf14']);
const BC_ALIGN = new Set(['left', 'center', 'right']);
const BC_POS = new Set(['bottom', 'top']);

const clampNum = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined;
const asBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const asHex = (v: unknown): string | undefined => (typeof v === 'string' && HEX_COLOR_RE.test(v.trim()) ? v.trim() : undefined);

function sanitizeQrMeta(raw: Record<string, unknown>): Partial<QrRenderParams> {
  const out: Partial<QrRenderParams> = {};
  if (typeof raw.data === 'string' && raw.data.length > 0 && raw.data.length <= 4296) out.data = raw.data;
  if (typeof raw.ecc === 'string' && QR_ECCS.has(raw.ecc)) out.ecc = raw.ecc as QrRenderParams['ecc'];
  if (typeof raw.moduleStyle === 'string' && QR_MODULES.has(raw.moduleStyle)) out.moduleStyle = raw.moduleStyle as QrRenderParams['moduleStyle'];
  if (typeof raw.cornerStyle === 'string' && QR_CORNERS.has(raw.cornerStyle)) out.cornerStyle = raw.cornerStyle as QrRenderParams['cornerStyle'];
  const size = clampNum(raw.size, 64, 4096); if (size !== undefined) out.size = size;
  const qz = clampNum(raw.quietZone, 0, 16); if (qz !== undefined) out.quietZone = Math.round(qz);
  const rd = clampNum(raw.roundness, 0, 1); if (rd !== undefined) out.roundness = rd;
  const pr = clampNum(raw.plateRadius, 0, 128); if (pr !== undefined) out.plateRadius = pr;
  const ls = clampNum(raw.logoScale, 0.1, 0.3); if (ls !== undefined) out.logoScale = ls;
  const fg = asHex(raw.fgColor); if (fg) out.fgColor = fg;
  const bg = asHex(raw.bgColor); if (bg) out.bgColor = bg;
  const sb = asBool(raw.showBackground); if (sb !== undefined) out.showBackground = sb;
  const inv = asBool(raw.invertColors); if (inv !== undefined) out.invertColors = inv;
  const hide = asBool(raw.hideDotsBehindLogo); if (hide !== undefined) out.hideDotsBehindLogo = hide;
  if (typeof raw.logoDataUrl === 'string' && isSafeLogoDataUrl(raw.logoDataUrl)) out.logoDataUrl = raw.logoDataUrl.trim();
  return out;
}

function sanitizeBarcodeMeta(raw: Record<string, unknown>): Partial<BarcodeRenderParams> {
  const out: Partial<BarcodeRenderParams> = {};
  if (typeof raw.symbology === 'string' && BC_SYMS.has(raw.symbology as BarcodeSymbology)) out.symbology = raw.symbology as BarcodeSymbology;
  if (typeof raw.data === 'string' && raw.data.length > 0 && raw.data.length <= 256) out.data = raw.data;
  const width = clampNum(raw.width, 80, 4096); if (width !== undefined) out.width = width;
  const bh = clampNum(raw.barHeight, 16, 1024); if (bh !== undefined) out.barHeight = bh;
  const qz = clampNum(raw.quietZone, 0, 32); if (qz !== undefined) out.quietZone = Math.round(qz);
  const br = clampNum(raw.barRoundness, 0, 1); if (br !== undefined) out.barRoundness = br;
  const bwr = clampNum(raw.barWidthRatio, 0.7, 1.05); if (bwr !== undefined) out.barWidthRatio = bwr;
  const pr = clampNum(raw.plateRadius, 0, 48); if (pr !== undefined) out.plateRadius = pr;
  const py = clampNum(raw.padY, 0, 96); if (py !== undefined) out.padY = py;
  const ts = clampNum(raw.textSize, 8, 48); if (ts !== undefined) out.textSize = ts;
  const tg = clampNum(raw.textGap, 2, 48); if (tg !== undefined) out.textGap = tg;
  const fg = asHex(raw.fgColor); if (fg) out.fgColor = fg;
  const bg = asHex(raw.bgColor); if (bg) out.bgColor = bg;
  const sb = asBool(raw.showBackground); if (sb !== undefined) out.showBackground = sb;
  const inv = asBool(raw.invertColors); if (inv !== undefined) out.invertColors = inv;
  const st = asBool(raw.showText); if (st !== undefined) out.showText = st;
  if (typeof raw.textAlign === 'string' && BC_ALIGN.has(raw.textAlign)) out.textAlign = raw.textAlign as BarcodeRenderParams['textAlign'];
  if (typeof raw.textPosition === 'string' && BC_POS.has(raw.textPosition)) out.textPosition = raw.textPosition as BarcodeRenderParams['textPosition'];
  return out;
}

/** Extracts lossless parametric metadata (plus any external fill color edits) from an OGS-exported SVG. */
export function decodeOgsSvgCode(svgText: string): DecodedExternalCode | null {
  const m = svgText.match(/data-ogs-code="([^"]+)"/);
  if (!m) return null;
  try {
    const unescaped = m[1]
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
    const meta = JSON.parse(unescaped) as {
      mode?: 'qr' | 'barcode';
      qr?: Record<string, unknown>;
      barcode?: Record<string, unknown>;
    };
    // Pick up external fill edits on background <rect> (ignoring logo backdrop) and <path>, plus safe raster logo <image>
    const bgRectTag = [...svgText.matchAll(/<rect\b[^>]*>/gi)].find((r) => !/data-ogs-logo-bg=/i.test(r[0]))?.[0];
    const rectFill = bgRectTag?.match(/\bfill="(#[0-9a-fA-F]{3,6})"/i)?.[1];
    const pathFill = svgText.match(/<path\b[^>]*\bfill="(#[0-9a-fA-F]{3,6})"/i)?.[1];
    const rawLogoHref = svgText.match(/<image\b[^>]*\bhref="([^"]+)"/i)?.[1];
    const logoHref = isSafeLogoDataUrl(rawLogoHref) ? rawLogoHref.trim() : undefined;

    if (meta.mode === 'qr' && meta.qr && typeof meta.qr === 'object') {
      const qr = sanitizeQrMeta(meta.qr);
      if (!qr.data) return null;
      const bgFill = qr.showBackground === false ? undefined : rectFill;
      const colors = qr.invertColors
        ? { ...(bgFill ? { fgColor: bgFill } : {}), ...(pathFill ? { bgColor: pathFill } : {}) }
        : { ...(pathFill ? { fgColor: pathFill } : {}), ...(bgFill ? { bgColor: bgFill } : {}) };
      const parsed = parseQrPayloadToFields(qr.data);
      return {
        mode: 'qr',
        rawValue: qr.data,
        source: 'ogs-svg',
        qrParams: { ...qr, ...colors, ...(logoHref ? { logoDataUrl: logoHref } : {}) },
        payloadKind: parsed.kind,
        payloadFields: { ...DEFAULT_QR_PAYLOAD_FIELDS, ...parsed.fields },
      };
    }
    if (meta.mode === 'barcode' && meta.barcode && typeof meta.barcode === 'object') {
      const bc = sanitizeBarcodeMeta(meta.barcode);
      if (!bc.data || !bc.symbology) return null;
      const bgFill = bc.showBackground === false ? undefined : rectFill;
      const colors = bc.invertColors
        ? { ...(bgFill ? { fgColor: bgFill } : {}), ...(pathFill ? { bgColor: pathFill } : {}) }
        : { ...(pathFill ? { fgColor: pathFill } : {}), ...(bgFill ? { bgColor: bgFill } : {}) };
      return {
        mode: 'barcode',
        symbology: bc.symbology,
        rawValue: bc.data,
        source: 'ogs-svg',
        barcodeParams: { ...bc, ...colors },
      };
    }
  } catch {
    return null;
  }
  return null;
}

// --- Pure-TS 1D Barcode Scanline Decoder (EAN-13, UPC-A, Code 128, Code 39) ---
const CODE128_BY_PAT = new Map<string, number>(CODE128_PATTERNS.map((p, i) => [p, i]));
const CODE39_REV = new Map<string, string>(Object.entries(CODE39_MAP).map(([ch, pat]) => [pat, ch]));

function extractRuns(rgba: Uint8ClampedArray, w: number, y: number): number[] {
  let minL = 255;
  let maxL = 0;
  const lums = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    lums[x] = l;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  if (maxL - minL < 30) return [];
  const thr = (minL + maxL) / 2;
  const runs: number[] = [];
  let started = false;
  let inBar = false;
  let count = 0;
  for (let x = 0; x < w; x++) {
    const dark = lums[x] < thr;
    if (!started) {
      if (!dark) continue; // skip leading quiet zone
      started = true;
      inBar = true;
      count = 1;
      continue;
    }
    if (dark === inBar) {
      count++;
    } else {
      runs.push(count);
      inBar = dark;
      count = 1;
    }
  }
  if (started && inBar && count > 0) runs.push(count); // end on final bar (trim trailing quiet zone)
  return runs;
}

function tryDecodeEanOrUpc(runs: number[]): { symbology: 'ean13' | 'upca'; value: string } | null {
  if (runs.length !== 59) return null; // 3 left + 24 left6 + 5 center + 24 right6 + 3 right
  const totalPx = runs.reduce((a, b) => a + b, 0);
  const mod = totalPx / 95;
  if (mod < 0.8) return null;
  let bits = '';
  for (let i = 0; i < runs.length; i++) {
    const n = Math.max(1, Math.min(4, Math.round(runs[i] / mod)));
    bits += (i % 2 === 0 ? '1' : '0').repeat(n);
  }
  if (bits.length !== 95) return null;
  if (!bits.startsWith('101') || bits.slice(45, 50) !== '01010' || !bits.endsWith('101')) return null;

  const leftDigits: number[] = [];
  let parity = '';
  for (let i = 0; i < 6; i++) {
    const seg = bits.slice(3 + i * 7, 10 + i * 7);
    const lIdx = EAN_L.indexOf(seg);
    if (lIdx >= 0) {
      leftDigits.push(lIdx);
      parity += 'L';
    } else {
      const gIdx = EAN_G.indexOf(seg);
      if (gIdx < 0) return null;
      leftDigits.push(gIdx);
      parity += 'G';
    }
  }
  const rightDigits: number[] = [];
  for (let i = 0; i < 6; i++) {
    const seg = bits.slice(50 + i * 7, 57 + i * 7);
    const rIdx = EAN_R.indexOf(seg);
    if (rIdx < 0) return null;
    rightDigits.push(rIdx);
  }
  const firstDigit = EAN_PARITY.indexOf(parity);
  if (firstDigit < 0) return null;
  const full13 = `${firstDigit}${leftDigits.join('')}${rightDigits.join('')}`;
  if (computeGs1CheckDigit(full13.slice(0, 12)) !== Number(full13[12])) return null;
  if (firstDigit === 0 && parity === 'LLLLLL') {
    const upc12 = full13.slice(1);
    if (computeGs1CheckDigit(upc12.slice(0, 11)) === Number(upc12[11])) {
      return { symbology: 'upca', value: upc12 };
    }
  }
  return { symbology: 'ean13', value: full13 };
}

function tryDecodeCode128(runs: number[]): string | null {
  if (runs.length < 19 || (runs.length - 7) % 6 !== 0) return null;
  const numSyms = (runs.length - 7) / 6;
  const totalPx = runs.reduce((a, b) => a + b, 0);
  const mod = totalPx / (numSyms * 11 + 13);
  if (mod < 0.8) return null;

  const codes: number[] = [];
  for (let s = 0; s < numSyms; s++) {
    const pat = runs.slice(s * 6, s * 6 + 6).map((r) => Math.max(1, Math.min(4, Math.round(r / mod)))).join('');
    const code = CODE128_BY_PAT.get(pat);
    if (code === undefined) return null;
    codes.push(code);
  }
  const stopPat = runs.slice(numSyms * 6).map((r) => Math.max(1, Math.min(4, Math.round(r / mod)))).join('');
  if (stopPat !== '2331112') return null;

  const start = codes[0];
  if (start !== 104 && start !== 105) return null;
  const check = codes[codes.length - 1];
  let sum = start;
  for (let i = 1; i < codes.length - 1; i++) sum += codes[i] * i;
  if (sum % 103 !== check) return null;

  let out = '';
  let mode: 'B' | 'C' = start === 105 ? 'C' : 'B';
  for (let i = 1; i < codes.length - 1; i++) {
    const c = codes[i];
    if (c === 99) { mode = 'C'; continue; }
    if (c === 100) { mode = 'B'; continue; }
    if (mode === 'C') out += String(c).padStart(2, '0');
    else out += String.fromCharCode(c + 32);
  }
  return out || null;
}

function tryDecodeCode39(runs: number[]): string | null {
  if (runs.length < 29 || (runs.length + 1) % 10 !== 0) return null;
  const charsCount = (runs.length + 1) / 10;
  let out = '';
  for (let c = 0; c < charsCount; c++) {
    const seg = runs.slice(c * 10, c * 10 + 9);
    const sorted = [...seg].sort((a, b) => a - b);
    const thr = (sorted[5] + sorted[6]) / 2; // 6 narrow, 3 wide
    const pat = seg.map((r) => (r >= thr ? 'w' : 'n')).join('');
    const ch = CODE39_REV.get(pat);
    if (!ch) return null;
    out += ch;
  }
  if (!out.startsWith('*') || !out.endsWith('*') || out.length < 3) return null;
  return out.slice(1, -1);
}

/** Pure-TS 1D barcode scanline decoder (fallback when native BarcodeDetector is unavailable). */
export function decodeBarcode1DFromImageData(rgba: Uint8ClampedArray, width: number, height: number): DecodedExternalCode | null {
  const sampleYs = [0.5, 0.4, 0.6, 0.3, 0.7].map((f) => Math.max(0, Math.min(height - 1, Math.floor(height * f))));
  for (const y of sampleYs) {
    const runs = extractRuns(rgba, width, y);
    if (runs.length < 19) continue;
    const ean = tryDecodeEanOrUpc(runs);
    if (ean) return { mode: 'barcode', symbology: ean.symbology, rawValue: ean.value, source: 'scanline-1d', barcodeParams: { symbology: ean.symbology, data: ean.value } };
    const c128 = tryDecodeCode128(runs);
    if (c128) return { mode: 'barcode', symbology: 'code128', rawValue: c128, source: 'scanline-1d', barcodeParams: { symbology: 'code128', data: c128 } };
    const c39 = tryDecodeCode39(runs);
    if (c39) return { mode: 'barcode', symbology: 'code39', rawValue: c39, source: 'scanline-1d', barcodeParams: { symbology: 'code39', data: c39 } };
  }
  return null;
}

const DETECTOR_MAP: Record<string, BarcodeSymbology> = {
  code_128: 'code128',
  ean_13: 'ean13',
  upc_a: 'upca',
  code_39: 'code39',
  itf: 'itf14',
};

/**
 * Imports an external QR or Barcode file (.svg, .png, .jpg, .webp) and auto-detects its type,
 * symbology, payload, and parameters so it can be edited immediately inside QR & Barcode Studio.
 */
export async function importExternalCodeFile(file: File): Promise<DecodedExternalCode> {
  if (file.size > 10 * 1024 * 1024) throw new Error('File exceeds 10 MB limit.');

  // 1. Check OGS parametric SVG metadata first (100% lossless round-trip)
  if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') {
    const text = await file.text();
    const ogs = decodeOgsSvgCode(text);
    if (ogs) return ogs;
  }

  // 2. Rasterize image/SVG to canvas for detection
  const img = await blobToImage(file);
  const maxDim = 1400;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  // 3. Try native browser BarcodeDetector API (querying getSupportedFormats() per MDN spec)
  type DetectorCtor = {
    new (opts?: { formats?: string[] }): { detect(src: ImageBitmapSource): Promise<Array<{ format: string; rawValue: string }>> };
    getSupportedFormats?: () => Promise<string[]>;
  };
  const BarcodeDetectorCtor = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (typeof BarcodeDetectorCtor === 'function') {
    try {
      const wanted = ['qr_code', 'ean_13', 'upc_a', 'code_128', 'code_39', 'itf'];
      const supported = typeof BarcodeDetectorCtor.getSupportedFormats === 'function'
        ? await BarcodeDetectorCtor.getSupportedFormats()
        : wanted;
      const formats = wanted.filter((f) => supported.includes(f));
      if (formats.length > 0) {
        const detector = new BarcodeDetectorCtor({ formats });
        const hits = await detector.detect(canvas);
        const hit = hits[0];
        if (hit?.rawValue) {
          if (hit.format === 'qr_code') {
            const parsed = parseQrPayloadToFields(hit.rawValue);
            return {
              mode: 'qr',
              rawValue: hit.rawValue,
              source: 'barcode-detector',
              qrParams: { data: hit.rawValue },
              payloadKind: parsed.kind,
              payloadFields: { ...DEFAULT_QR_PAYLOAD_FIELDS, ...parsed.fields },
            };
          }
          const sym = DETECTOR_MAP[hit.format] ?? 'code128';
          return {
            mode: 'barcode',
            symbology: sym,
            rawValue: hit.rawValue,
            source: 'barcode-detector',
            barcodeParams: { symbology: sym, data: hit.rawValue },
          };
        }
      }
    } catch {
      // Fall through to pure-TS scanline decoder
    }
  }

  // 4. Pure-TS 1D scanline fallback (EAN-13, UPC-A, Code 128, Code 39)
  const imgData = ctx.getImageData(0, 0, w, h);
  const scanline = decodeBarcode1DFromImageData(imgData.data, w, h);
  if (scanline) return scanline;

  throw new Error('Could not detect a QR or 1D barcode in this file. Try a sharper image with clear contrast and quiet zone.');
}
