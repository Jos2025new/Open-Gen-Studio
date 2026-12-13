import { toast } from '../../store/store';
import { saveAssetEdit } from '../assetRevisions';
import { createCanvas, ctx2d } from '../../lib/media';
import { assetCanvas } from './actions';
import { extractPalette, remapPixels } from './palettes';

/* Palettes of Library images. Applying one never touches the original: the recolored image is added as a copy (assetRevisions 'copy'). */

/** The side the picture is looked at: the median cut keeps at most 6000 samples, so a 256 px side holds all it can use. */
export const EXTRACT_SIDE = 256;
/** `w`x`h` shrunk so its longer side is at most `max` (same size when already small). */
export function reducedSize(w: number, h: number, max = EXTRACT_SIDE): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** `count` colors of a Library image (looking at a downscaled sample of it: at most 256 px a side is read, never the full pixels). */
export async function extractFromAsset(assetId: string, count = 8): Promise<string[]> {
  const c = await assetCanvas(assetId), { w, h } = reducedSize(c.width, c.height);
  let small = c;
  if (w !== c.width || h !== c.height) {
    small = createCanvas(w, h);
    const sctx = ctx2d(small);
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(c, 0, 0, w, h);
  }
  return extractPalette(ctx2d(small).getImageData(0, 0, small.width, small.height).data, count);
}

/** A recolored COPY of the Library image, added to the Library; returns its id (null when it could not be made). */
export async function applyPaletteToAsset(assetId: string, palette: readonly string[]): Promise<string | null> {
  const c = await assetCanvas(assetId), ctx = ctx2d(c), img = ctx.getImageData(0, 0, c.width, c.height);
  if (!remapPixels(img.data, palette)) { toast('The image already uses only those colors.', 'info'); return null; }
  ctx.putImageData(img, 0, 0);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  if (!blob) { toast('Could not encode the recolored image.', 'error'); return null; }
  return (await saveAssetEdit(assetId, blob, 'copy', { width: c.width, height: c.height }, 'Palette'))?.id ?? null;
}
