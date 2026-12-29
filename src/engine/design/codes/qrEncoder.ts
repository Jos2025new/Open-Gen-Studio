/**
 * ISO/IEC 18004:2024 QR Code encoder (Versions 1-40, Byte/UTF-8 mode, ECC L/M/Q/H,
 * Reed-Solomon GF(256) with primitive polynomial 0x11d, 8 mask patterns + ISO penalty).
 */

export type QrEccLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrixResult {
  version: number;
  size: number;
  ecc: QrEccLevel;
  mask: number;
  /** True = dark module, false = light module. */
  modules: boolean[][];
  /** True = function pattern (finder, timing, alignment, format, version). */
  isFunction: boolean[][];
  byteLength: number;
}

const ECC_INDEX: Record<QrEccLevel, number> = { L: 0, M: 1, Q: 2, H: 3 };
const ECC_FORMAT_BITS: Record<QrEccLevel, number> = { L: 1, M: 0, Q: 3, H: 2 };

// Total codewords per version (1..40): [eccCodewordsPerBlock, numBlocks] indexed by [eccIdx][version]
const ECC_CODEWORDS_PER_BLOCK: readonly (readonly number[])[] = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

const NUM_ERROR_CORRECTION_BLOCKS: readonly (readonly number[])[] = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

function getNumRawDataModules(ver: number): number {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function getNumDataCodewords(ver: number, ecc: QrEccLevel): number {
  const idx = ECC_INDEX[ecc];
  return (
    Math.floor(getNumRawDataModules(ver) / 8) -
    ECC_CODEWORDS_PER_BLOCK[idx][ver] * NUM_ERROR_CORRECTION_BLOCKS[idx][ver]
  );
}

function getAlignmentPatternPositions(ver: number): number[] {
  if (ver === 1) return [];
  const numAlign = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos);
  }
  return result;
}

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsComputeDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsComputeRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i++) {
      result[i] ^= gfMul(divisor[i], factor);
    }
  }
  return result;
}

function appendBits(val: number, len: number, bb: number[]): void {
  for (let i = len - 1; i >= 0; i--) {
    bb.push((val >>> i) & 1);
  }
}

function addEccAndInterleave(data: Uint8Array, ver: number, ecc: QrEccLevel): Uint8Array {
  const idx = ECC_INDEX[ecc];
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[idx][ver];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[idx][ver];
  const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const blocks: Uint8Array[] = [];
  const rsDiv = rsComputeDivisor(blockEccLen);
  let k = 0;
  for (let i = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
    const dat = data.subarray(k, k + datLen);
    k += datLen;
    const eccBytes = rsComputeRemainder(dat, rsDiv);
    const block = new Uint8Array(shortBlockLen + 1);
    block.set(dat, 0);
    if (i < numShortBlocks) block[datLen] = 0;
    block.set(eccBytes, shortBlockLen - blockEccLen + 1);
    blocks.push(block);
  }

  const out = new Uint8Array(rawCodewords);
  let p = 0;
  for (let i = 0; i < blocks[0].length; i++) {
    for (let j = 0; j < blocks.length; j++) {
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) {
        out[p++] = blocks[j][i];
      }
    }
  }
  return out;
}

function setFunctionModule(modules: boolean[][], isFunc: boolean[][], x: number, y: number, isDark: boolean): void {
  modules[y][x] = isDark;
  isFunc[y][x] = true;
}

function drawFinderPattern(modules: boolean[][], isFunc: boolean[][], cx: number, cy: number): void {
  const size = modules.length;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const xx = cx + dx;
      const yy = cy + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
        setFunctionModule(modules, isFunc, xx, yy, dist !== 2 && dist !== 4);
      }
    }
  }
}

function drawAlignmentPattern(modules: boolean[][], isFunc: boolean[][], cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      setFunctionModule(modules, isFunc, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
}

function drawFormatBits(modules: boolean[][], isFunc: boolean[][], ecc: QrEccLevel, mask: number): void {
  const size = modules.length;
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i++) setFunctionModule(modules, isFunc, 8, i, ((bits >>> i) & 1) !== 0);
  setFunctionModule(modules, isFunc, 8, 7, ((bits >>> 6) & 1) !== 0);
  setFunctionModule(modules, isFunc, 8, 8, ((bits >>> 7) & 1) !== 0);
  setFunctionModule(modules, isFunc, 7, 8, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i++) setFunctionModule(modules, isFunc, 14 - i, 8, ((bits >>> i) & 1) !== 0);

  for (let i = 0; i < 8; i++) setFunctionModule(modules, isFunc, size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
  for (let i = 8; i < 15; i++) setFunctionModule(modules, isFunc, 8, size - 15 + i, ((bits >>> i) & 1) !== 0);
  setFunctionModule(modules, isFunc, 8, size - 8, true);
}

function drawVersionBits(modules: boolean[][], isFunc: boolean[][], ver: number): void {
  if (ver < 7) return;
  const size = modules.length;
  let rem = ver;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (ver << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const bit = ((bits >>> i) & 1) !== 0;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(modules, isFunc, a, b, bit);
    setFunctionModule(modules, isFunc, b, a, bit);
  }
}

function applyMask(modules: boolean[][], isFunc: boolean[][], mask: number): void {
  const size = modules.length;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isFunc[y][x]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (x + y) % 2 === 0; break;
        case 1: invert = y % 2 === 0; break;
        case 2: invert = x % 3 === 0; break;
        case 3: invert = (x + y) % 3 === 0; break;
        case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
      }
      if (invert) modules[y][x] = !modules[y][x];
    }
  }
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let result = 0;
  // Rule 1: runs of 5+ same-color modules
  for (let y = 0; y < size; y++) {
    let runColor = false;
    let runX = 0;
    for (let x = 0; x < size; x++) {
      if (modules[y][x] === runColor) {
        runX++;
        if (runX === 5) result += 3;
        else if (runX > 5) result += 1;
      } else {
        runColor = modules[y][x];
        runX = 1;
      }
    }
  }
  for (let x = 0; x < size; x++) {
    let runColor = false;
    let runY = 0;
    for (let y = 0; y < size; y++) {
      if (modules[y][x] === runColor) {
        runY++;
        if (runY === 5) result += 3;
        else if (runY > 5) result += 1;
      } else {
        runColor = modules[y][x];
        runY = 1;
      }
    }
  }
  // Rule 2: 2x2 blocks
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
        result += 3;
      }
    }
  }
  // Rule 3: finder-like 1:1:3:1:1 patterns preceded or followed by 4 light modules
  const matchFinderLike = (line: boolean[]): number => {
    let hits = 0;
    for (let i = 0; i <= line.length - 11; i++) {
      const a = line[i] && !line[i + 1] && line[i + 2] && line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6] && !line[i + 7] && !line[i + 8] && !line[i + 9] && !line[i + 10];
      const b = !line[i] && !line[i + 1] && !line[i + 2] && !line[i + 3] && line[i + 4] && !line[i + 5] && line[i + 6] && line[i + 7] && line[i + 8] && !line[i + 9] && line[i + 10];
      if (a || b) hits++;
    }
    return hits * 40;
  };
  for (let y = 0; y < size; y++) result += matchFinderLike(modules[y]);
  for (let x = 0; x < size; x++) {
    const col: boolean[] = [];
    for (let y = 0; y < size; y++) col.push(modules[y][x]);
    result += matchFinderLike(col);
  }
  // Rule 4: dark/light balance
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (modules[y][x]) dark++;
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  result += Math.max(0, k) * 10;
  return result;
}

/** Encodes a UTF-8 string into a standard ISO/IEC 18004 QR matrix. */
export function encodeQr(text: string, ecc: QrEccLevel = 'M'): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  let ver = -1;
  for (let v = 1; v <= 40; v++) {
    const ccBits = v <= 9 ? 8 : 16;
    const totalBits = 4 + ccBits + bytes.length * 8;
    const capBits = getNumDataCodewords(v, ecc) * 8;
    if (totalBits <= capBits) {
      ver = v;
      break;
    }
  }
  if (ver === -1) {
    throw new Error(`QR payload (${bytes.length} bytes) exceeds maximum capacity for ECC ${ecc}.`);
  }

  const bb: number[] = [];
  appendBits(0b0100, 4, bb); // Byte mode
  appendBits(bytes.length, ver <= 9 ? 8 : 16, bb);
  for (const b of bytes) appendBits(b, 8, bb);

  const dataCapBits = getNumDataCodewords(ver, ecc) * 8;
  appendBits(0, Math.min(4, dataCapBits - bb.length), bb);
  appendBits(0, (8 - (bb.length % 8)) % 8, bb);
  for (let padByte = 0xec; bb.length < dataCapBits; padByte ^= 0xec ^ 0x11) {
    appendBits(padByte, 8, bb);
  }

  const dataCodewords = new Uint8Array(bb.length / 8);
  for (let i = 0; i < bb.length; i++) {
    dataCodewords[i >>> 3] |= bb[i] << (7 - (i & 7));
  }
  const allCodewords = addEccAndInterleave(dataCodewords, ver, ecc);

  const size = ver * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFunctionModule(modules, isFunc, 6, i, i % 2 === 0);
    setFunctionModule(modules, isFunc, i, 6, i % 2 === 0);
  }
  // Finder patterns
  drawFinderPattern(modules, isFunc, 3, 3);
  drawFinderPattern(modules, isFunc, size - 4, 3);
  drawFinderPattern(modules, isFunc, 3, size - 4);
  // Alignment patterns
  const alignPos = getAlignmentPatternPositions(ver);
  for (let i = 0; i < alignPos.length; i++) {
    for (let j = 0; j < alignPos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === alignPos.length - 1) || (i === alignPos.length - 1 && j === 0)) {
        continue;
      }
      drawAlignmentPattern(modules, isFunc, alignPos[i], alignPos[j]);
    }
  }
  drawFormatBits(modules, isFunc, ecc, 0);
  drawVersionBits(modules, isFunc, ver);

  // Place data bits in zigzag columns
  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunc[y][x] && bitIdx < allCodewords.length * 8) {
          modules[y][x] = ((allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
          bitIdx++;
        }
      }
    }
  }

  // Pick best mask
  let bestMask = 0;
  let bestPenalty = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(modules, isFunc, m);
    drawFormatBits(modules, isFunc, ecc, m);
    const p = penaltyScore(modules);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = m;
    }
    applyMask(modules, isFunc, m);
  }
  applyMask(modules, isFunc, bestMask);
  drawFormatBits(modules, isFunc, ecc, bestMask);

  return { version: ver, size, ecc, mask: bestMask, modules, isFunction: isFunc, byteLength: bytes.length };
}
