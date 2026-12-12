import { toast } from '../../store/store';
import { saveAssetEdit } from '../assetRevisions';
import { ctx2d } from '../../lib/media';
import { assetCanvas } from './actions';
import { extractPalette, remapPixels } from './palettes';

/* Palettes of Library images. Applying one never touches the original: the recolored image is added as a copy (assetRevisions 'copy'). */

/** `count` colors of a Library image (looking at a downscaled sample of it). */
export async function extractFromAsset(assetId: string, count = 8): Promise<string[]> {
  const c = await assetCanvas(assetId);
  return extractPalette(ctx2d(c).getImageData(0, 0, c.width, c.height).data, count);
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
