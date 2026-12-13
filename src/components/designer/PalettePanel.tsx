import { useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import {
  activeId, activePalette, allPalettes, applyPaletteToDocument, extractFromDocument, extractFromLayer, removePalette, savePalette, setActivePalette, userPalettes,
} from '../../engine/design/palettes';
import { applyPaletteToAsset, extractFromAsset } from '../../engine/design/palettesAsset';
import { toast, useStore } from '../../store/store';
import { Button } from '../ui/primitives';
import { MenuConfirm } from '../ui/PanelControls';

/** The active palette's colors as swatches that apply to the color in use (Color module, color popovers). */
export function PaletteSwatches({ onPick }: { onPick: (hex: string) => void }) {
  const library = useStore((s) => s.library), active = useStore((s) => s.ui.palettes?.active);
  const p = allPalettes(library).find((x) => x.id === activeId(active));
  if (!p) return null;
  return <><span className="field-label">{p.name}</span><div className="swatch-grid">{p.colors.map((c) => (
    <button key={c} type="button" className="swatch" style={{ background: c }} aria-label={`${p.name} ${c}`} data-tip={c} onClick={() => onPick(c)} />
  ))}</div></>;
}

/** A palette just extracted: its swatches (clickable when `onPick` is given) and the name form that saves it. Used by the Color panel and the page «…» menu. */
export function PaletteDraft({ colors, initialName, onPick, onSaved }: { colors: string[]; initialName: string; onPick?: (hex: string) => void; onSaved: () => void }) {
  const [name, setName] = useState(initialName), [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try { if (await savePalette(name, colors)) onSaved(); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  return <>
    <div className="swatch-grid">{colors.map((c) => onPick
      ? <button key={c} type="button" className="swatch" style={{ background: c }} aria-label={c} data-tip={c} onClick={() => onPick(c)} />
      : <span key={c} className="swatch" style={{ background: c }} aria-label={c} data-tip={c} />)}</div>
    <form className="subject-new" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input aria-label="Palette name" placeholder="Palette name" value={name} onChange={(e) => setName(e.target.value)} />
      <Button size="sm" variant="primary" type="submit" loading={busy} disabled={busy || !name.trim()}>Save palette</Button>
    </form>
  </>;
}

/** Color module → Palettes: pick the active palette, make one from an image / Library asset / the document, apply one to those. */
export function PalettePanel({ sessionId, doc, onPick }: { sessionId: string; doc: DesignDoc; onPick: (hex: string) => void }) {
  const library = useStore((s) => s.library), active = useStore((s) => s.ui.palettes?.active);
  const all = allPalettes(library), [removing, setRemoving] = useState(false);
  const saved = userPalettes(library);
  const assets = useStore((s) => s.assets);
  const images = Object.values(assets).filter((a) => a.kind === 'image' && a.stored !== false).slice(-60).reverse();
  const [assetId, setAssetId] = useState(''), [draft, setDraft] = useState<string[]>([]), [label, setLabel] = useState(''), [busy, setBusy] = useState(false);
  const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
  const rasterId = layer?.type === 'raster' ? layer.id : undefined;
  const palette = activePalette();
  const guard = async (fn: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  const show = (colors: string[], label: string) => { if (!colors.length) toast('No colors found.', 'info'); else { setDraft(colors); setLabel(label); } };
  const apply = (n: number) => toast(n ? 'Palette applied.' : 'Nothing to recolor.', n ? 'success' : 'info');
  return <div className="palette-panel" aria-label="Palettes">
    <label>Palette <select aria-label="Active palette" value={all.some((p) => p.id === activeId(active)) ? activeId(active) : 'none'} onChange={(e) => setActivePalette(e.target.value)}>
      <option value="none">None</option>
      {all.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    <PaletteSwatches onPick={onPick} />
    {active && saved.some((p) => p.id === active) && (removing
      ? <MenuConfirm text={`Remove palette "${all.find((p) => p.id === active)?.name}" from the Library?`} action="Remove" onCancel={() => setRemoving(false)} onConfirm={() => { setRemoving(false); void removePalette(active).catch((err) => toast((err as Error).message, 'error')); }} />
      : <Button size="sm" variant="ghost" onClick={() => setRemoving(true)}>Delete palette</Button>)}
    <span className="field-label">Palette from…</span>
    <div className="confirm-pop-actions">
      <Button size="sm" variant="ghost" disabled={!rasterId || busy} title={rasterId ? undefined : 'Select an image layer'} onClick={() => show(extractFromLayer(sessionId, doc.id, rasterId!), layer?.name ?? 'Image')}>Image</Button>
      <Button size="sm" variant="ghost" disabled={!assetId || busy} title={assetId ? undefined : 'Choose an asset below'} onClick={() => void guard(async () => show(await extractFromAsset(assetId), assets[assetId]?.name ?? 'Asset'))}>Asset</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => show(extractFromDocument(sessionId, doc.id), doc.name)}>Document</Button>
    </div>
    <label>Library image <select aria-label="Library image" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
      <option value="">Choose…</option>
      {images.map((a) => <option key={a.id} value={a.id}>{a.name ?? a.id}</option>)}
    </select></label>
    {draft.length > 0 && <PaletteDraft key={draft.join()} colors={draft} initialName={label} onPick={onPick} onSaved={() => setDraft([])} />}
    <span className="field-label">Apply palette to…</span>
    <div className="confirm-pop-actions">
      <Button size="sm" variant="secondary" disabled={!palette || busy} title={palette ? undefined : 'Pick a palette first'} onClick={() => apply(applyPaletteToDocument(sessionId, doc.id, palette!.colors))}>Document</Button>
      <Button size="sm" variant="secondary" disabled={!palette || !rasterId || busy} title={rasterId ? undefined : 'Select an image layer'} onClick={() => apply(applyPaletteToDocument(sessionId, doc.id, palette!.colors, [rasterId!]))}>Image</Button>
      <Button size="sm" variant="secondary" disabled={!palette || !assetId || busy} title="Adds a recolored copy to the Library" onClick={() => void guard(async () => { const id = await applyPaletteToAsset(assetId, palette!.colors); if (id) toast('Recolored copy added to the Library.', 'success'); })}>Asset</Button>
    </div>
  </div>;
}
