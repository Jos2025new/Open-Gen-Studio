import { uid } from '../lib/id';
import { setComposer, useStore } from '../store/store';
import { saveSubject } from './libraryActions';
import { isKit } from './libraryTypes';
import {
  formatColorsLine,
  formatFontsLine,
  isVisualStyle,
  normalizeVisualStyleSpec,
  styleColors,
  type StyleColor,
  type StyleFont,
} from './styleSpec';
import type { Subject } from './types';

/* Active visual style in Studio: independent from Brand kits, persistent in Library, and remembered by the agent. */

const get = () => useStore.getState();
const MAX_STYLE_REFS = 12;
const MAX_AGENT_VIEW_IMAGES = 4;

/** Only entries saved by saveVisualStyle (they carry styleSpec); older @Style references and capture styles keep their own behaviour. */
const isStyleSubject = (s: Subject | null | undefined): boolean => Boolean(s && !isKit(s) && isVisualStyle(s));

export const savedVisualStyles = (st = get()): Subject[] => st.library.filter(isStyleSubject);

export const activeStyle = (st = get()): Subject | undefined =>
  st.composer.styleId ? st.library.find((s) => s.id === st.composer.styleId && isStyleSubject(s)) : undefined;

export const activeStyleColors = (st = get()): string[] => styleColors(activeStyle(st));

/** Images of the active style shown to a vision-capable agent so it sees the style references directly. */
export function activeStyleImages(st = get()): string[] {
  const style = activeStyle(st);
  if (!style) return [];
  const all = [style.frontalAssetId, ...style.refAssetIds].filter((id): id is string => Boolean(id && st.assets[id]?.kind === 'image'));
  return [...new Set(all)].slice(0, MAX_AGENT_VIEW_IMAGES);
}

export interface SaveVisualStyleInput {
  id?: string;
  name: string;
  description?: string;
  mainAssetId?: string | null;
  refAssetIds?: string[];
  colors?: StyleColor[];
  fonts?: StyleFont[];
  /** Defaults to true: saving a style selects it in the Studio Style bar right away. */
  activate?: boolean;
  /** Allow updating an existing style with the same name when `id` is omitted. */
  replace?: boolean;
}

export function saveVisualStyle(input: SaveVisualStyleInput): Subject {
  const st = get();
  const cleanName = input.name.trim().replace(/^@/, '');
  if (!cleanName) throw new Error('Style name is required.');
  const byId = input.id ? st.library.find((s) => s.id === input.id) : undefined;
  if (byId && !isStyleSubject(byId)) throw new Error(`Entry "${byId.name}" is not a style.`);
  const sameName = st.library.find((s) => !isKit(s) && s.kind !== 'font' && s.name.toLowerCase() === cleanName.toLowerCase() && s.id !== byId?.id);
  if (sameName && !isStyleSubject(sameName)) {
    throw new Error(`@${sameName.name} already exists in Library as a ${sameName.capture ? 'capture style' : sameName.kind === 'style' ? 'style reference' : sameName.kind ?? 'character'}; pick a different style name.`);
  }
  if (sameName && !byId && !input.replace) {
    throw new Error(`Style "${sameName.name}" already exists; pass replace: true or its id (${sameName.id}) to update it.`);
  }
  const existing = byId ?? sameName;
  const frontal = input.mainAssetId === null ? undefined : (input.mainAssetId?.trim() || existing?.frontalAssetId);
  if (frontal && st.assets[frontal] && st.assets[frontal].kind !== 'image') {
    throw new Error(`Main style asset "${frontal}" is not an image.`);
  }
  const rawRefs = input.refAssetIds ?? existing?.refAssetIds ?? [];
  const refs = [...new Set(rawRefs.map((r) => r.trim()).filter((r) => Boolean(r) && r !== frontal && (!st.assets[r] || st.assets[r].kind === 'image')))].slice(0, MAX_STYLE_REFS);
  const styleSpec = normalizeVisualStyleSpec({
    colors: input.colors ?? existing?.styleSpec?.colors,
    fonts: input.fonts ?? existing?.styleSpec?.fonts,
  });
  const desc = input.description !== undefined ? input.description.trim() : existing?.description;
  const subject: Subject = {
    ...(existing ?? {}),
    id: existing?.id ?? uid('sty'),
    name: cleanName,
    kind: 'style',
    ...(desc ? { description: desc } : { description: undefined }),
    ...(frontal ? { frontalAssetId: frontal } : { frontalAssetId: undefined }),
    refAssetIds: refs,
    // Always present: it is what marks the entry as a visual style.
    styleSpec: styleSpec ?? {},
  };
  saveSubject(subject);
  if (input.activate !== false) setComposer({ styleId: subject.id });
  return subject;
}

export function selectVisualStyle(id: string | null): Subject | null {
  if (!id) {
    setComposer({ styleId: null });
    return null;
  }
  const found = get().library.find((s) => s.id === id && isStyleSubject(s));
  if (!found) throw new Error(`No saved style "${id}".`);
  setComposer({ styleId: found.id });
  return found;
}

export function listVisualStyles(st = get()) {
  const activeId = activeStyle(st)?.id ?? null;
  const list = savedVisualStyles(st).filter((s) => !s.userHidden || s.id === activeId);
  return {
    activeStyleId: activeId,
    total: list.length,
    styles: list.slice(0, 30).map((s) => ({
      id: s.id,
      name: s.name,
      active: s.id === activeId,
      ...(s.description ? { description: s.description.slice(0, 200) } : {}),
      ...(s.frontalAssetId ? { mainAssetId: s.frontalAssetId } : {}),
      refCount: s.refAssetIds.length,
      ...(s.styleSpec?.colors?.length ? { colors: formatColorsLine(s.styleSpec.colors) } : {}),
      ...(s.styleSpec?.fonts?.length ? { fonts: formatFontsLine(s.styleSpec.fonts) } : {}),
    })),
  };
}

/** Context lines reminding the agent of saved styles and the currently active visual style on every turn. */
export function activeStyleLines(st = get()): string[] {
  const out: string[] = [];
  const saved = savedVisualStyles(st).filter((s) => !s.userHidden);
  const picked = activeStyle(st);
  if (saved.length) {
    out.push(
      `saved visual styles in Library (activate with library.style.use, save/update with library.style.save): ${saved
        .slice(0, 20)
        .map((s) => `${s.id} ${JSON.stringify(s.name)}${s.id === picked?.id ? ' [active]' : ''}`)
        .join(', ')}`,
    );
  }
  if (!picked) return out;
  const detail: string[] = [`<active_style id=${JSON.stringify(picked.id)} name=${JSON.stringify(picked.name)}>`];
  detail.push('ACTIVE VISUAL STYLE (must be applied to every generated image, video and design unless the user explicitly asks not to; when a character or subject is present, prioritize and preserve character identity — this style contributes ONLY visual aesthetic, rendering, palette and typography; do NOT pass its images in step refs unless requested):');
  if (picked.description) detail.push(`description: ${picked.description}`);
  const colors = formatColorsLine(picked.styleSpec?.colors);
  if (colors) detail.push(`colors & combination %: ${colors}`);
  const fonts = formatFontsLine(picked.styleSpec?.fonts);
  if (fonts) detail.push(`fonts: ${fonts}`);
  const refs = [picked.frontalAssetId, ...picked.refAssetIds].filter((id): id is string => Boolean(id && st.assets[id]?.kind === 'image'));
  if (refs.length) {
    detail.push(`style reference images (shown to you for visual guidance; main first): ${refs.map((id, i) => `asset:${id}${i === 0 && picked.frontalAssetId ? ' (main)' : ''}`).join(', ')}`);
  }
  detail.push('</active_style>');
  out.push(detail.join('\n'));
  return out;
}
