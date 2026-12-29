import { blobToImage } from '../../../lib/media';
import { computeGs1CheckDigit, type BarcodeSymbology } from './barcodeEncoder';
import type { BarcodeRenderParams, QrRenderParams } from './codeRender';
import { DEFAULT_QR_PAYLOAD_FIELDS, type QrPayloadFields, type QrPayloadKind } from './payloads';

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

/** Auto-classifies a decoded QR string into the right novice/pro template + fields. */
export function parseQrPayloadToFields(raw: string): { kind: QrPayloadKind; fields: Partial<QrPayloadFields> } {
  const s = raw.trim();
  if (/^WIFI:/i.test(s)) {
    const get = (tag: string) => {
      const m = s.match(new RegExp(`${tag}:((?:\\\\.|[^;])*)`, 'i'));
      return m ? m[1].replace(/\\([\\;,:"])/g, '$1') : '';
    };
    const authRaw = get('T').toUpperCase();
    const wifiAuth: QrPayloadFields['wifiAuth'] = authRaw === 'WEP' ? 'WEP' : authRaw === 'NOPASS' ? 'nopass' : 'WPA';
    return {
      kind: 'wifi',
      fields: {
        wifiSsid: get('S'),
        wifiPassword: get('P'),
        wifiAuth,
        wifiHidden: /^true$/i.test(get('H')),
      },
    };
  }
  if (/^BEGIN:VCARD/i.test(s)) {
    const line = (k: string) => {
      const m = s.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim().replace(/\\([\\;,n])/g, (_, c) => (c === 'n' ? '\n' : c)) : '';
    };
    return {
      kind: 'vcard',
      fields: {
        vcardName: line('FN'),
        vcardOrg: line('ORG'),
        vcardPhone: line('TEL'),
        vcardEmail: line('EMAIL'),
        vcardUrl: line('URL'),
      },
    };
  }
  if (/^mailto:/i.test(s)) {
    const [addrPart, queryPart = ''] = s.slice(7).split('?');
    const params = new URLSearchParams(queryPart);
    return {
      kind: 'email',
      fields: {
        emailTo: decodeURIComponent(addrPart),
        emailSubject: params.get('subject') ?? '',
        emailBody: params.get('body') ?? '',
      },
    };
  }
  const gs1Match = s.match(/^(https?:\/\/[^/]+)\/01\/(\d{14})(?:\/10\/([^/?]+))?(?:\/21\/([^/?]+))?(?:\?(.*))?$/i);
  if (gs1Match) {
    const qs = new URLSearchParams(gs1Match[5] ?? '');
    return {
      kind: 'gs1',
      fields: {
        gs1Domain: gs1Match[1],
        gs1Gtin: gs1Match[2],
        gs1Lot: gs1Match[3] ? decodeURIComponent(gs1Match[3]) : '',
        gs1Serial: gs1Match[4] ? decodeURIComponent(gs1Match[4]) : '',
        gs1Expiry: qs.get('17') ?? '',
      },
    };
  }
  if (/^https?:\/\//i.test(s)) {
    return { kind: 'url', fields: { url: s } };
  }
  return { kind: 'raw', fields: { raw } };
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
      qr?: Partial<QrRenderParams>;
      barcode?: Partial<BarcodeRenderParams>;
    };
    // Also pick up external fill edits on <rect> (background) and <path> (foreground), plus embedded logo <image>
    const rectFill = svgText.match(/<rect\b[^>]*\bfill="(#[0-9a-fA-F]{3,6})"/i)?.[1];
    const pathFill = svgText.match(/<path\b[^>]*\bfill="(#[0-9a-fA-F]{3,6})"/i)?.[1];
    const logoHref = svgText.match(/<image\b[^>]*\bhref="(data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+)"/i)?.[1];

    if (meta.mode === 'qr' && meta.qr?.data) {
      const parsed = parseQrPayloadToFields(meta.qr.data);
      return {
        mode: 'qr',
        rawValue: meta.qr.data,
        source: 'ogs-svg',
        qrParams: {
          ...meta.qr,
          ...(pathFill ? { fgColor: pathFill } : {}),
          ...(rectFill ? { bgColor: rectFill } : {}),
          ...(logoHref ? { logoDataUrl: logoHref } : {}),
        },
        payloadKind: parsed.kind,
        payloadFields: { ...DEFAULT_QR_PAYLOAD_FIELDS, ...parsed.fields },
      };
    }
    if (meta.mode === 'barcode' && meta.barcode?.data && meta.barcode?.symbology) {
      return {
        mode: 'barcode',
        symbology: meta.barcode.symbology,
        rawValue: meta.barcode.data,
        source: 'ogs-svg',
        barcodeParams: {
          ...meta.barcode,
          ...(pathFill ? { fgColor: pathFill } : {}),
          ...(rectFill ? { bgColor: rectFill } : {}),
        },
      };
    }
  } catch {
    return null;
  }
  return null;
}

// --- Pure-TS 1D Barcode Scanline Decoder (EAN-13, UPC-A, Code 128, Code 39) ---
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const CODE128_BY_PAT = new Map<string, number>(CODE128_PATTERNS.map((p, i) => [p, i]));

const CODE39_REV = new Map<string, string>([
  ['nnnwwnwnn', '0'], ['wnnwnnnnw', '1'], ['nnwwnnnnw', '2'], ['wnwwnnnnn', '3'], ['nnnwwnnnw', '4'],
  ['wnnwwnnnn', '5'], ['nnwwwnnnn', '6'], ['nnnwnnwnw', '7'], ['wnnwnnwnn', '8'], ['nnwwnnwnn', '9'],
  ['wnnnnwnnw', 'A'], ['nnwnnwnnw', 'B'], ['wnwnnwnnn', 'C'], ['nnnnwwnnw', 'D'], ['wnnnwwnnn', 'E'],
  ['nnwnwwnnn', 'F'], ['nnnnnwwnw', 'G'], ['wnnnnwwnn', 'H'], ['nnwnnwwnn', 'I'], ['nnnnwwwnn', 'J'],
  ['wnnnnnnww', 'K'], ['nnwnnnnww', 'L'], ['wnwnnnnwn', 'M'], ['nnnnwnnww', 'N'], ['wnnnwnnwn', 'O'],
  ['nnwnwnnwn', 'P'], ['nnnnnnwww', 'Q'], ['wnnnnnwwn', 'R'], ['nnwnnnwwn', 'S'], ['nnnnwnwwn', 'T'],
  ['wwnnnnnnw', 'U'], ['nwwnnnnnw', 'V'], ['wwwnnnnnn', 'W'], ['nwnnwnnnw', 'X'], ['wwnnwnnnn', 'Y'],
  ['nwwnwnnnn', 'Z'], ['nwnnnnwnw', '-'], ['wwnnnnwnn', '.'], ['nwwnnnwnn', ' '], ['nwnwnwnnn', '$'],
  ['nwnwnnnwn', '/'], ['nwnnnwnwn', '+'], ['nnnwnwnwn', '%'], ['nwnnwnwnn', '*'],
]);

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
