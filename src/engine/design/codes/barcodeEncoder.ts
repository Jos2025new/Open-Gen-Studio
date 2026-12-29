/**
 * Standards-compliant 1D Barcode encoders:
 * - Code 128 (ISO/IEC 15417, printable ASCII 32–126, Code B/C + mod-103 check digit)
 * - EAN-13 (ISO/IEC 15420, auto check digit + L/G/R parity)
 * - UPC-A (ISO/IEC 15420, 11/12 digits + check digit + 5X extended guard/edge digits)
 * - Code 39 (ISO/IEC 16388, uppercase alphanumeric)
 * - ITF-14 (GS1 Interleaved 2 of 5, 13/14 digits + bearer bars)
 */

export type BarcodeSymbology = 'code128' | 'ean13' | 'upca' | 'code39' | 'itf14';

export interface BarcodeBar {
  x: number;
  w: number;
  /** Guard bars in EAN-13 / UPC-A extend slightly lower. */
  tall?: boolean;
}

export interface BarcodeResult {
  symbology: BarcodeSymbology;
  bars: BarcodeBar[];
  totalModules: number;
  displayText: string;
  checkDigit?: string;
  bearerBox?: boolean;
}

// --- Code 128 (ISO/IEC 15417) ---
export const CODE128_PATTERNS: readonly string[] = [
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

function encodeCode128(raw: string): BarcodeResult {
  if (!raw.length) throw new Error('Code 128 requires at least 1 character.');
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c < 32 || c > 126) throw new Error(`Code 128 supports printable ASCII (32–126); invalid char "${raw[i]}".`);
  }
  const codes: number[] = [];
  const allDigitsEven = /^\d+$/.test(raw) && raw.length >= 4 && raw.length % 2 === 0;
  if (allDigitsEven) {
    codes.push(105); // Start C
    for (let i = 0; i < raw.length; i += 2) codes.push(Number(raw.slice(i, i + 2)));
  } else {
    codes.push(104); // Start B
    for (let i = 0; i < raw.length; i++) codes.push(raw.charCodeAt(i) - 32);
  }
  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) checksum += codes[i] * i;
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const bars: BarcodeBar[] = [];
  let x = 0;
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code];
    for (let i = 0; i < pat.length; i++) {
      const w = Number(pat[i]);
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
  }
  return { symbology: 'code128', bars, totalModules: x, displayText: raw };
}

// --- EAN-13 & UPC-A (ISO/IEC 15420) ---
export const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
export const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
export const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
export const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function computeGs1CheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function bitsToBars(bits: string, tallRanges: Array<[number, number]>): BarcodeBar[] {
  const bars: BarcodeBar[] = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') i++;
      const tall = tallRanges.some(([a, b]) => start >= a && i <= b);
      bars.push({ x: start, w: i - start, ...(tall ? { tall: true } : {}) });
    } else {
      i++;
    }
  }
  return bars;
}

function encodeEan13(raw: string): BarcodeResult {
  const clean = raw.replace(/\s+/g, '');
  if (!/^\d{12,13}$/.test(clean)) throw new Error('EAN-13 requires 12 digits (check digit auto) or 13 digits.');
  const base12 = clean.slice(0, 12);
  const check = computeGs1CheckDigit(base12);
  if (clean.length === 13 && Number(clean[12]) !== check) {
    throw new Error(`Invalid EAN-13 check digit: expected ${check}, got ${clean[12]}.`);
  }
  const full = base12 + String(check);
  const parity = EAN_PARITY[Number(full[0])];
  let bits = '101'; // Left guard (0..3)
  for (let i = 1; i <= 6; i++) {
    const d = Number(full[i]);
    bits += parity[i - 1] === 'L' ? EAN_L[d] : EAN_G[d];
  }
  bits += '01010'; // Center guard (45..50)
  for (let i = 7; i <= 12; i++) bits += EAN_R[Number(full[i])];
  bits += '101'; // Right guard (92..95)
  const bars = bitsToBars(bits, [[0, 3], [45, 50], [92, 95]]);
  return {
    symbology: 'ean13',
    bars,
    totalModules: bits.length,
    displayText: `${full[0]} ${full.slice(1, 7)} ${full.slice(7)}`,
    checkDigit: String(check),
  };
}

function encodeUpcA(raw: string): BarcodeResult {
  const clean = raw.replace(/\s+/g, '');
  if (!/^\d{11,12}$/.test(clean)) throw new Error('UPC-A requires 11 digits (check digit auto) or 12 digits.');
  const base11 = clean.slice(0, 11);
  const check = computeGs1CheckDigit(base11);
  if (clean.length === 12 && Number(clean[11]) !== check) {
    throw new Error(`Invalid UPC-A check digit: expected ${check}, got ${clean[11]}.`);
  }
  const full = base11 + String(check);
  let bits = '101';
  for (let i = 0; i < 6; i++) bits += EAN_L[Number(full[i])];
  bits += '01010';
  for (let i = 6; i < 12; i++) bits += EAN_R[Number(full[i])];
  bits += '101';
  const bars = bitsToBars(bits, [[0, 10], [45, 50], [85, 95]]);
  return {
    symbology: 'upca',
    bars,
    totalModules: bits.length,
    displayText: `${full[0]} ${full.slice(1, 6)} ${full.slice(6, 11)} ${full[11]}`,
    checkDigit: String(check),
  };
}

// --- Code 39 (ISO/IEC 16388) ---
export const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
};

function encodeCode39(raw: string): BarcodeResult {
  const upper = raw.toUpperCase();
  if (!upper.length) throw new Error('Code 39 requires at least 1 character.');
  for (const ch of upper) {
    if (!CODE39_MAP[ch] || ch === '*') throw new Error(`Code 39 does not support "${ch}".`);
  }
  const seq = `*${upper}*`;
  const bars: BarcodeBar[] = [];
  let x = 0;
  for (let c = 0; c < seq.length; c++) {
    const pat = CODE39_MAP[seq[c]];
    for (let i = 0; i < pat.length; i++) {
      const w = pat[i] === 'w' ? 3 : 1;
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
    if (c < seq.length - 1) x += 1; // inter-character narrow space
  }
  return { symbology: 'code39', bars, totalModules: x, displayText: `*${upper}*` };
}

// --- ITF-14 (GS1 Interleaved 2 of 5) ---
const ITF_PATTERNS = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];

function encodeItf14(raw: string): BarcodeResult {
  const clean = raw.replace(/\s+/g, '');
  if (!/^\d{13,14}$/.test(clean)) throw new Error('ITF-14 requires 13 digits (check digit auto) or 14 digits.');
  const base13 = clean.slice(0, 13);
  const check = computeGs1CheckDigit(base13);
  if (clean.length === 14 && Number(clean[13]) !== check) {
    throw new Error(`Invalid ITF-14 check digit: expected ${check}, got ${clean[13]}.`);
  }
  const full = base13 + String(check);
  const bars: BarcodeBar[] = [];
  let x = 0;
  const push = (isBar: boolean, wide: boolean) => {
    const w = wide ? 3 : 1;
    if (isBar) bars.push({ x, w });
    x += w;
  };
  // Start: nnnn
  push(true, false); push(false, false); push(true, false); push(false, false);
  for (let i = 0; i < full.length; i += 2) {
    const p1 = ITF_PATTERNS[Number(full[i])];
    const p2 = ITF_PATTERNS[Number(full[i + 1])];
    for (let j = 0; j < 5; j++) {
      push(true, p1[j] === 'w');
      push(false, p2[j] === 'w');
    }
  }
  // Stop: wnn
  push(true, true); push(false, false); push(true, false);
  return {
    symbology: 'itf14',
    bars,
    totalModules: x,
    displayText: `${full.slice(0, 1)} ${full.slice(1, 3)} ${full.slice(3, 8)} ${full.slice(8, 13)} ${full[13]}`,
    checkDigit: String(check),
    bearerBox: true,
  };
}

export function encodeBarcode(symbology: BarcodeSymbology, data: string): BarcodeResult {
  switch (symbology) {
    case 'code128': return encodeCode128(data);
    case 'ean13': return encodeEan13(data);
    case 'upca': return encodeUpcA(data);
    case 'code39': return encodeCode39(data);
    case 'itf14': return encodeItf14(data);
  }
}

export const BARCODE_SYMBOLOGIES: ReadonlyArray<{ id: BarcodeSymbology; label: string; sample: string; hint: string }> = [
  { id: 'code128', label: 'Code 128', sample: 'OGS-2026-001', hint: 'ISO 15417 · Printable ASCII (32–126), Code B/C' },
  { id: 'ean13', label: 'EAN-13', sample: '590123412345', hint: 'ISO 15420 · 12–13 digits retail (auto check digit)' },
  { id: 'upca', label: 'UPC-A', sample: '03600029145', hint: 'ISO 15420 · 11–12 digits North America retail' },
  { id: 'code39', label: 'Code 39', sample: 'STUDIO-42', hint: 'ISO 16388 · Uppercase alphanumeric + symbols' },
  { id: 'itf14', label: 'ITF-14', sample: '0001234560001', hint: 'GS1 · 13–14 digits shipping cartons' },
];
