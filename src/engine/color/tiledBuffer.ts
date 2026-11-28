import type { CacheBudget } from '../design/cacheBudget';

/* Sparse 256x256 high-precision tiled raster buffers (16-bit Uint16 & 32-bit Float32) + bounded LRU tile cache (T4). */

export const TILE_SIZE = 256;
export type HighPrecisionKind = '16-bit' | '32-bit-float';
export type TileData = Uint16Array | Float32Array;

const U16_MAX = 65535;
const tileKey = (tx: number, ty: number) => `${tx},${ty}`;

export class TiledBuffer {
  readonly width: number;
  readonly height: number;
  readonly precision: HighPrecisionKind;
  readonly tilesX: number;
  readonly tilesY: number;
  private readonly tiles = new Map<string, TileData>();

  constructor(width: number, height: number, precision: HighPrecisionKind) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.precision = precision;
    this.tilesX = Math.ceil(this.width / TILE_SIZE);
    this.tilesY = Math.ceil(this.height / TILE_SIZE);
  }

  get tileCount(): number {
    return this.tiles.size;
  }

  get bytesPerTile(): number {
    return TILE_SIZE * TILE_SIZE * 4 * (this.precision === '32-bit-float' ? 4 : 2);
  }

  get byteLength(): number {
    return this.tiles.size * this.bytesPerTile;
  }

  tileDims(tx: number, ty: number): { x: number; y: number; w: number; h: number } {
    const x = tx * TILE_SIZE;
    const y = ty * TILE_SIZE;
    return {
      x,
      y,
      w: Math.min(TILE_SIZE, this.width - x),
      h: Math.min(TILE_SIZE, this.height - y),
    };
  }

  hasTile(tx: number, ty: number): boolean {
    return this.tiles.has(tileKey(tx, ty));
  }

  getTile(tx: number, ty: number): TileData | undefined {
    return this.tiles.get(tileKey(tx, ty));
  }

  ensureTile(tx: number, ty: number): TileData {
    const key = tileKey(tx, ty);
    let data = this.tiles.get(key);
    if (!data) {
      const len = TILE_SIZE * TILE_SIZE * 4;
      data = this.precision === '32-bit-float' ? new Float32Array(len) : new Uint16Array(len);
      this.tiles.set(key, data);
    }
    return data;
  }

  setTile(tx: number, ty: number, data: TileData): void {
    this.tiles.set(tileKey(tx, ty), data);
  }

  /** Sets a premultiplied linear RGBA pixel (float 0..1 for 16-bit, unbounded float for 32-bit-float). */
  setPixel(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    const lx = x - tx * TILE_SIZE;
    const ly = y - ty * TILE_SIZE;
    const off = (ly * TILE_SIZE + lx) * 4;
    const tile = this.ensureTile(tx, ty);
    if (tile instanceof Float32Array) {
      tile[off] = r;
      tile[off + 1] = g;
      tile[off + 2] = b;
      tile[off + 3] = a;
    } else {
      tile[off] = Math.max(0, Math.min(U16_MAX, Math.round(r * U16_MAX)));
      tile[off + 1] = Math.max(0, Math.min(U16_MAX, Math.round(g * U16_MAX)));
      tile[off + 2] = Math.max(0, Math.min(U16_MAX, Math.round(b * U16_MAX)));
      tile[off + 3] = Math.max(0, Math.min(U16_MAX, Math.round(a * U16_MAX)));
    }
  }

  /** Reads a premultiplied linear RGBA pixel as 4 floats. Empty/sparse tiles return [0, 0, 0, 0]. */
  getPixel(x: number, y: number): [number, number, number, number] {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return [0, 0, 0, 0];
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    const tile = this.tiles.get(tileKey(tx, ty));
    if (!tile) return [0, 0, 0, 0];
    const lx = x - tx * TILE_SIZE;
    const ly = y - ty * TILE_SIZE;
    const off = (ly * TILE_SIZE + lx) * 4;
    if (tile instanceof Float32Array) {
      return [tile[off], tile[off + 1], tile[off + 2], tile[off + 3]];
    }
    return [tile[off] / U16_MAX, tile[off + 1] / U16_MAX, tile[off + 2] / U16_MAX, tile[off + 3] / U16_MAX];
  }

  /** Reads one tile (tx, ty) into a Float32Array of length TILE_SIZE*TILE_SIZE*4. */
  readTileFloat(tx: number, ty: number, dst: Float32Array): boolean {
    const tile = this.tiles.get(tileKey(tx, ty));
    if (!tile) {
      dst.fill(0);
      return false;
    }
    if (tile instanceof Float32Array) {
      dst.set(tile);
    } else {
      for (let i = 0; i < tile.length; i++) dst[i] = tile[i] / U16_MAX;
    }
    return true;
  }

  /** Writes a Float32Array tile into (tx, ty), quantizing to Uint16 if precision is 16-bit. */
  writeTileFloat(tx: number, ty: number, src: Float32Array): void {
    let anyNonZero = false;
    for (let i = 3; i < src.length; i += 4) {
      if (src[i] !== 0 || src[i - 3] !== 0 || src[i - 2] !== 0 || src[i - 1] !== 0) {
        anyNonZero = true;
        break;
      }
    }
    if (!anyNonZero) {
      this.tiles.delete(tileKey(tx, ty));
      return;
    }
    const tile = this.ensureTile(tx, ty);
    if (tile instanceof Float32Array) {
      tile.set(src);
    } else {
      for (let i = 0; i < src.length; i++) {
        tile[i] = Math.max(0, Math.min(U16_MAX, Math.round(src[i] * U16_MAX)));
      }
    }
  }
}

/** Bounded LRU cache for derived/composited tiles backed by a shared CacheBudget (never holds user source layers). */
export class BoundedTileCache {
  private readonly store = new Map<string, Float32Array>();
  private readonly prefix: string;
  private readonly budget: CacheBudget;

  constructor(budget: CacheBudget, prefix = 'gpu-tile:') {
    this.budget = budget;
    this.prefix = prefix;
  }

  get(key: string): Float32Array | undefined {
    const v = this.store.get(key);
    if (v) this.budget.touch(`${this.prefix}${key}`);
    return v;
  }

  put(key: string, data: Float32Array): void {
    this.store.set(key, data);
    this.budget.put(`${this.prefix}${key}`, data.byteLength, () => {
      this.store.delete(key);
    });
  }

  get size(): number {
    return this.store.size;
  }

  clear(): void {
    for (const key of [...this.store.keys()]) {
      this.budget.remove(`${this.prefix}${key}`);
      this.store.delete(key);
    }
  }
}
