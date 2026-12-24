const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isUint8Bytes(bytes) {
  return bytes instanceof Uint8Array || (ArrayBuffer.isView(bytes) && Object.prototype.toString.call(bytes) === '[object Uint8Array]');
}

function isPngWithIhdr(bytes) {
  if (!isUint8Bytes(bytes) || bytes.byteLength < 33) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrLen = view.getUint32(8, false);
  return ihdrLen === 13 && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
}

function isPhysChunk(bytes, pos) {
  return bytes[pos + 4] === 0x70 && bytes[pos + 5] === 0x48 && bytes[pos + 6] === 0x59 && bytes[pos + 7] === 0x73;
}

function makePhysChunk(ppm) {
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false);
  chunk[4] = 0x70; chunk[5] = 0x48; chunk[6] = 0x59; chunk[7] = 0x73;
  view.setUint32(8, ppm, false);
  view.setUint32(12, ppm, false);
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.subarray(4, 17)), false);
  return chunk;
}

/** Inserts or replaces a PNG `pHYs` chunk (unit=meter) immediately after `IHDR`. */
export function injectPngPhys(pngBytes, dpi) {
  if (typeof dpi !== 'number' || !Number.isFinite(dpi) || dpi <= 0 || !isPngWithIhdr(pngBytes)) return pngBytes;
  const ppm = Math.round(dpi / 0.0254);
  if (!Number.isFinite(ppm) || ppm <= 0 || ppm > 0xffffffff) return pngBytes;
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  const endOfIhdr = 33;
  const chunks = [];
  let pos = endOfIhdr;
  while (pos < pngBytes.byteLength) {
    if (pos + 12 > pngBytes.byteLength) return pngBytes;
    const total = 12 + view.getUint32(pos, false);
    if (total < 12 || pos + total > pngBytes.byteLength) return pngBytes;
    if (!isPhysChunk(pngBytes, pos)) chunks.push(pngBytes.subarray(pos, pos + total));
    pos += total;
  }
  const phys = makePhysChunk(ppm);
  const outLen = endOfIhdr + phys.byteLength + chunks.reduce((n, c) => n + c.byteLength, 0);
  const out = new Uint8Array(outLen);
  out.set(pngBytes.subarray(0, endOfIhdr), 0);
  out.set(phys, endOfIhdr);
  let cursor = endOfIhdr + phys.byteLength;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.byteLength;
  }
  return out;
}

/** Reads the physical DPI from a PNG `pHYs` chunk when unit is meters, or `null`. */
export function readPngPhysDpi(pngBytes) {
  if (!isPngWithIhdr(pngBytes)) return null;
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let pos = 33;
  while (pos + 12 <= pngBytes.byteLength) {
    const len = view.getUint32(pos, false);
    const total = 12 + len;
    if (total < 12 || pos + total > pngBytes.byteLength) return null;
    if (isPhysChunk(pngBytes, pos) && len === 9 && pngBytes[pos + 16] === 1) {
      const ppm = view.getUint32(pos + 8, false);
      return ppm > 0 ? ppm * 0.0254 : null;
    }
    pos += total;
  }
  return null;
}
