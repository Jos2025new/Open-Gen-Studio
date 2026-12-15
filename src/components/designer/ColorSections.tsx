import { useState, type ReactNode } from 'react';
import { setUi, useStore } from '../../store/store';
import { allPalettes, documentColors } from '../../engine/design/palettes';

/*
 * The color popover's swatch sections (Canva / Figma model, no «active palette»): the document's own colors, the brand
 * kit's tokens and one section per palette (built-in and saved), each folded or open as the user left it
 * (ui.colorSections, a UI preference). Extends the `layer-details` disclosure already used by the panel modules.
 */

const isOpen = (open: readonly string[] | undefined, id: string, byDefault: boolean) => (open ? open.includes(id) : byDefault);

/** Opens or folds one section, remembering it with the others. */
export function toggleColorSection(id: string, open: boolean, byDefault: string[]): void {
  setUi((u) => {
    const cur = u.colorSections ?? byDefault, next = cur.filter((x) => x !== id);
    return { colorSections: open ? [...next, id] : next };
  });
}

/** Document colors shown before «More…» (a busy document can use hundreds). */
export const DOC_COLORS_SHOWN = 48;

/** Sections open until the user folds them: the document's colors and the brand. */
const DEFAULT_OPEN = ['document', 'brand'];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const open = useStore((s) => isOpen(s.ui.colorSections, id, DEFAULT_OPEN.includes(id)));
  return <details className="layer-details color-section" open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) toggleColorSection(id, o, DEFAULT_OPEN); }}>
    <summary className="field-label">{title}</summary>
    {open && children}
  </details>;
}

const Swatches = ({ colors, name, onPick }: { colors: readonly string[]; name: string; onPick: (hex: string) => void }) => (
  <div className="swatch-grid">{colors.map((c, i) => (
    <button key={i} type="button" className="swatch" style={{ background: c }} aria-label={`${name} ${c}`} data-tip={c} onClick={() => onPick(c)} />
  ))}</div>
);

/** Document colors, Brand (the caller's kit swatches, which bind tokens) and every palette, as foldable sections. */
export function ColorSections({ onPick, brand, brandName }: { onPick: (hex: string) => void; /** The kit's swatches, drawn by the caller (they bind tokens). */ brand?: ReactNode; brandName?: string }) {
  // Read once when the popover opens, not on every render: dragging in the color plane changes the document on each
  // pointer move, and a busy document has thousands of shapes. The list is fresh the next time the popover opens.
  const [docColors] = useState(() => { const s = useStore.getState(), x = s.sessions[s.activeSessionId]; return documentColors(x?.docs.find((d) => d.id === x.activeDocId)); });
  const [allDoc, setAllDoc] = useState(false);
  const library = useStore((s) => s.library);
  const shown = allDoc ? docColors : docColors.slice(0, DOC_COLORS_SHOWN);
  return <>
    {docColors.length > 0 && <Section id="document" title="Document colors"><Swatches colors={shown} name="Document" onPick={onPick} />
      {shown.length < docColors.length && <button type="button" className="sb-link" onClick={() => setAllDoc(true)}>{`More… (${docColors.length - shown.length})`}</button>}</Section>}
    {brand && <Section id="brand" title={brandName ? `Brand · ${brandName}` : 'Brand'}>{brand}</Section>}
    {allPalettes(library).map((p) => <Section key={p.id} id={p.id} title={p.name}><Swatches colors={p.colors} name={p.name} onPick={onPick} /></Section>)}
  </>;
}
