import { kitColors } from './activeKit';
import { readKitVersion } from './librarySnapshot';
import type { DesignDoc, Subject } from './types';

/* What a Library tile shows as its image, per kind. Extends the tile's cover choice (GalleryPanel coverOf) and the
   existing colour reader kitColors; documents are drawn by design/docThumb.ts (the Designer canvas picker's path). */

export type EntryThumb =
  | { kind: 'swatches'; colors: string[] }
  | { kind: 'guides' }
  | { kind: 'page' }
  | { kind: 'cover' };

/** A palette shows its colours, a guide template its guide lines, a document template its own page; the rest keeps its cover. */
export function thumbChoice(item: Pick<Subject, 'palette' | 'template' | 'tokens'>): EntryThumb {
  if (item.palette) { const colors = kitColors(item as Subject); if (colors.length) return { kind: 'swatches', colors }; }
  if (item.template === 'guides') return { kind: 'guides' };
  if (item.template === true) return { kind: 'page' };
  return { kind: 'cover' };
}

/** Equal bands for a short palette (Coolors); two rows up to 12 colours; then a square-ish grid that fills the thumbnail. */
export function swatchGrid(n: number): { cols: number; rows: number } {
  const rows = n <= 6 ? 1 : n <= 12 ? 2 : Math.ceil(Math.sqrt(n));
  return { cols: Math.max(1, Math.ceil(n / rows)), rows };
}

const docs = new Map<string, Promise<DesignDoc | null>>();
/** The saved page of a template's current version (read once per version; the saved version never changes). */
export function templateDoc(item: Pick<Subject, 'versionId'>): Promise<DesignDoc | null> {
  const id = item.versionId;
  if (!id) return Promise.resolve(null);
  let hit = docs.get(id);
  if (!hit) {
    hit = readKitVersion(id).then((s) => s?.doc ?? null, () => null);
    docs.set(id, hit);
    if (docs.size > 64) docs.delete(docs.keys().next().value as string);
  }
  return hit;
}
