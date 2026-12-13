import { useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import {
  allPalettes, applyPaletteToDocument, BUILTIN_PALETTES, extractFromDocument, extractFromLayer, moveColor, paletteToGpl, removePalette, savePalette, updatePalette, type Palette,
} from '../../engine/design/palettes';
import { applyColorMapToDocument, parsePaletteText, previewRecolorMap, type RecolorMapping } from '../../engine/design/paletteRecolor';
import { addGlobalColor, bindSelectionGlobalColor, deleteGlobalColor, editGlobalColor, type GlobalBindPart } from '../../engine/design/globalColors';
import { mutateDoc } from '../../engine/design/docActions';
import { applyPaletteToAsset, extractFromAsset } from '../../engine/design/palettesAsset';
import { objectPicks } from '../../engine/design/objectSelection';
import { newestImages } from '../../engine/design/newestImages';
import { downloadBlob } from '../../lib/media';
import { toast, useStore } from '../../store/store';
import { Button, MenuItem } from '../ui/primitives';
import { CardMenu, MenuConfirm } from '../ui/PanelControls';
import { Popover, usePopover } from '../ui/Popover';
import { Pipette, Plus } from '../ui/icons';
import { InlineColor } from './InlineControls';

/** Images offered in the «Library image» list before «More…». */
const IMAGE_LIST = 60;

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | undefined => (globalThis as { EyeDropper?: EyeDropperCtor }).EyeDropper;

/**
 * A palette being made or edited: its swatches (drag to reorder, right-click to remove, click to use when `onPick` is
 * given), «Add current color», the eyedropper where the browser has one, and the name form. A new one is saved to the
 * Library; with `editId` it overwrites that saved palette (tokens c1..cn). Used by the Color panel and the page «…» menu.
 */
export function PaletteDraft({ colors, initialName, editId, current, onPick, onSaved }: { colors: string[]; initialName: string; /** The saved palette being edited. */ editId?: string; /** The color in use, for «Add current color». */ current?: string; onPick?: (hex: string) => void; onSaved: () => void }) {
  const [name, setName] = useState(initialName), [busy, setBusy] = useState(false), [list, setList] = useState(colors), [drag, setDrag] = useState<number | null>(null);
  const add = (c: string | undefined) => { const h = c?.toLowerCase(); if (h && /^#[0-9a-f]{6}$/.test(h) && !list.includes(h)) setList([...list, h]); };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try { if (await (editId ? updatePalette(editId, name, list) : savePalette(name, list))) onSaved(); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  const Eye = eyeDropper();
  return <>
    <div className="swatch-grid">{list.map((c, i) => (
      <button key={i} type="button" className="swatch" style={{ background: c }} aria-label={c} data-tip={`${c} · drag to reorder, right-click to remove`} draggable
        onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null) setList(moveColor(list, drag, i)); setDrag(null); }}
        onClick={onPick ? () => onPick(c) : undefined} onContextMenu={(e) => { e.preventDefault(); setList(list.filter((_, j) => j !== i)); }} />
    ))}</div>
    <div className="confirm-pop-actions">
      <Button size="sm" variant="ghost" icon={Plus} disabled={!current} onClick={() => add(current)}>Add current color</Button>
      {Eye && <Button size="sm" variant="ghost" icon={Pipette} onClick={() => void new Eye().open().then((r) => add(r.sRGBHex)).catch(() => undefined)}>Eyedropper</Button>}
    </div>
    <form className="subject-new" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input aria-label="Palette name" placeholder="Palette name" value={name} onChange={(e) => setName(e.target.value)} />
      <Button size="sm" variant="primary" type="submit" loading={busy} disabled={busy || !name.trim() || !list.length}>{editId ? 'Save changes' : 'Save palette'}</Button>
    </form>
  </>;
}

/** A button that opens a menu of every palette; the one chosen is applied (Color panel «Apply palette to…»). */
function ApplyWith({ label, disabled, title, onApply }: { label: string; disabled?: boolean; title?: string; onApply: (p: Palette) => void }) {
  const pop = usePopover(), library = useStore((s) => s.library);
  return <>
    <Button ref={pop.ref} size="sm" variant="secondary" disabled={disabled} title={title} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>{label}</Button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} placement="bottom-start" width={200} label={`Apply palette to ${label}`}>
      <div className="menu" role="menu">{allPalettes(library).map((p) => <MenuItem key={p.id} label={p.name} onClick={() => { pop.close(); onApply(p); }} />)}</div>
    </Popover>
  </>;
}

export const exportPalette = (p: Palette) => downloadBlob(new Blob([paletteToGpl(p)], { type: 'text/plain' }), `${p.name.replace(/[^\w.-]+/g, '_') || 'palette'}.gpl`);

/** The «…» menu of a palette: its own state, so it starts at the menu every time it opens (the popover unmounts it on close). */
function PaletteMenuBody({ p, saved, sessionId, doc, close, onEdit, onApplied }: { p: Palette; saved: boolean; sessionId: string; doc: DesignDoc; close: () => void; onEdit: () => void; onApplied: (n: number) => void }) {
  const [mode, setMode] = useState<'menu' | 'delete' | 'rename'>('menu'), [name, setName] = useState(p.name);
  const picks = objectPicks(doc.id), layerId = doc.activeLayerId;
  if (mode === 'delete') return <MenuConfirm text={`Remove palette "${p.name}" from the Library?`} action="Remove" onCancel={() => setMode('menu')} onConfirm={() => { close(); void removePalette(p.id).catch((err) => toast((err as Error).message, 'error')); }} />;
  if (mode === 'rename') return <form className="subject-new" onSubmit={(e) => { e.preventDefault(); close(); void updatePalette(p.id, name, p.colors).catch((err) => toast((err as Error).message, 'error')); }}>
    <input aria-label="Palette name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
    <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>Rename</Button>
  </form>;
  return <>
    <MenuItem label="Apply to document" onClick={() => { close(); onApplied(applyPaletteToDocument(sessionId, doc.id, p.colors)); }} />
    <MenuItem label="Apply to layer" disabled={!layerId} onClick={() => { close(); onApplied(applyPaletteToDocument(sessionId, doc.id, p.colors, [layerId!])); }} />
    <MenuItem label="Apply to selection" disabled={!picks.length} tip={picks.length ? undefined : 'Pick shapes with the Edit tool'} onClick={() => { close(); onApplied(applyPaletteToDocument(sessionId, doc.id, p.colors, undefined, picks)); }} />
    {saved && <MenuItem label="Edit" onClick={() => { close(); onEdit(); }} />}
    {saved && <MenuItem label="Rename" onClick={() => setMode('rename')} />}
    <MenuItem label="Export" detail=".gpl" onClick={() => { close(); exportPalette(p); }} />
    {saved && <MenuItem label="Delete" danger onClick={() => setMode('delete')} />}
  </>;
}

/** One palette in the Color panel: its swatches and its «…» menu (apply, edit, rename, delete, export). */
function PaletteRow({ p, sessionId, doc, onPick, onEdit, onApplied }: { p: Palette; sessionId: string; doc: DesignDoc; onPick: (hex: string) => void; onEdit: () => void; onApplied: (n: number) => void }) {
  const saved = !BUILTIN_PALETTES.some((b) => b.id === p.id);
  return <div className="palette-row" aria-label={`Palette ${p.name}`}>
    <span className="field-label">{p.name}
      <CardMenu label={`${p.name} options`}>{(close) => <PaletteMenuBody p={p} saved={saved} sessionId={sessionId} doc={doc} close={close} onEdit={onEdit} onApplied={onApplied} />}</CardMenu>
    </span>
    <div className="swatch-grid">{p.colors.map((c, i) => <button key={i} type="button" className="swatch" style={{ background: c }} aria-label={`${p.name} ${c}`} data-tip={c} onClick={() => onPick(c)} />)}</div>
  </div>;
}

/** Color module → Palettes: every palette with its menu, make one from an image / Library asset / the document, apply one to those. */
export function PalettePanel({ sessionId, doc, current, onPick }: { sessionId: string; doc: DesignDoc; current?: string; onPick: (hex: string) => void }) {
  const library = useStore((s) => s.library), all = allPalettes(library);
  const assets = useStore((s) => s.assets);
  const [more, setMore] = useState(false);
  const images = newestImages(assets, more ? Infinity : IMAGE_LIST);
  const [assetId, setAssetId] = useState(''), [draft, setDraft] = useState<{ colors: string[]; label: string; editId?: string } | null>(null), [busy, setBusy] = useState(false);
  const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
  const rasterId = layer?.type === 'raster' ? layer.id : undefined;
  const guard = async (fn: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  const show = (colors: string[], label: string) => { if (!colors.length) toast('No colors found.', 'info'); else setDraft({ colors, label }); };
  const apply = (n: number) => toast(n ? 'Palette applied.' : 'Nothing to recolor.', n ? 'success' : 'info');
  const fileRef = useRef<HTMLInputElement>(null);
  const [recolorRows, setRecolorRows] = useState<RecolorMapping[] | null>(null);
  const importFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = parsePaletteText(text, file.name);
    if (!parsed.colors.length) { toast('No colors found in that file.', 'info'); return; }
    setDraft({ label: parsed.name, colors: parsed.colors });
  };
  return <div className="palette-panel" aria-label="Palettes">
    <input ref={fileRef} type="file" accept=".gpl,.json,.txt,.css,.hex" hidden onChange={(e) => void importFile(e)} />
    {all.map((p) => <PaletteRow key={p.id} p={p} sessionId={sessionId} doc={doc} onPick={onPick} onApplied={apply} onEdit={() => setDraft({ colors: p.colors, label: p.name, editId: p.id })} />)}
    <span className="field-label">Palette from…</span>
    <div className="confirm-pop-actions">
      <Button size="sm" variant="ghost" disabled={!rasterId || busy} title={rasterId ? undefined : 'Select an image layer'} onClick={() => show(extractFromLayer(sessionId, doc.id, rasterId!), layer?.name ?? 'Image')}>Image</Button>
      <Button size="sm" variant="ghost" disabled={!assetId || busy} title={assetId ? undefined : 'Choose an asset below'} onClick={() => void guard(async () => show(await extractFromAsset(assetId), assets[assetId]?.name ?? 'Asset'))}>Asset</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => show(extractFromDocument(sessionId, doc.id), doc.name)}>Document</Button>
    </div>
    <label>Library image <select aria-label="Library image" value={assetId} onChange={(e) => { if (e.target.value === '__more') setMore(true); else setAssetId(e.target.value); }}>
      <option value="">Choose…</option>
      {images.list.map((a) => <option key={a.id} value={a.id}>{a.name ?? a.id}</option>)}
      {images.more > 0 && <option value="__more">More… ({images.more})</option>}
    </select></label>
    {draft && <PaletteDraft key={`${draft.editId ?? ''}${draft.colors.join()}`} colors={draft.colors} initialName={draft.label} editId={draft.editId} current={current} onPick={onPick} onSaved={() => { if (draft.editId) toast('Palette saved.', 'success'); setDraft(null); }} />}
    <span className="field-label">Apply palette to…</span>
    <div className="confirm-pop-actions">
      <ApplyWith label="Document" disabled={busy} onApply={(p) => apply(applyPaletteToDocument(sessionId, doc.id, p.colors))} />
      <ApplyWith label="Image" disabled={!rasterId || busy} title={rasterId ? undefined : 'Select an image layer'} onApply={(p) => apply(applyPaletteToDocument(sessionId, doc.id, p.colors, [rasterId!]))} />
      <ApplyWith label="Asset" disabled={!assetId || busy} title="Adds a recolored copy to the Library" onApply={(p) => void guard(async () => { const id = await applyPaletteToAsset(assetId, p.colors); if (id) toast('Recolored copy added to the Library.', 'success'); })} />
    </div>
    <div className="confirm-pop-actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-start' }}>
      <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>Import…</Button>
      <ApplyWith label="Recolor…" disabled={busy} onApply={(p) => {
        const rows = previewRecolorMap(doc, p.colors);
        if (!rows.length) { toast('No vector/text colors found to recolor.', 'info'); return; }
        setRecolorRows(rows);
      }} />
    </div>
    <div className="global-colors-section" style={{ borderTop: '1px solid var(--border, rgba(255,255,255,0.1))', paddingTop: '0.45rem', marginTop: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span className="field-label">Global colors ({doc.globalColors?.length ?? 0})</span>
        <Button size="sm" variant="ghost" onClick={() => mutateDoc(sessionId, doc.id, (d) => addGlobalColor(d, `Global ${(d.globalColors?.length ?? 0) + 1}`, current || '#3b82f6').doc)}>+ Add global</Button>
      </div>
      {(doc.globalColors ?? []).map((gc) => (
        <div key={gc.id} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem' }}>
          <InlineColor
            label={gc.name}
            value={gc.value}
            iconOnly
            opaque
            onChange={(c) => editGlobalColor(sessionId, doc.id, gc.id, c)}
          />
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{gc.name}</span>
          <CardMenu label={`${gc.name} options`}>{(close) => <GlobalColorMenu gc={gc} sessionId={sessionId} doc={doc} close={close} onPick={onPick} />}</CardMenu>
        </div>
      ))}
    </div>
    {recolorRows && (
      <div className="recolor-preview" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.4rem', borderRadius: '0.375rem', background: 'var(--surface-2, rgba(255,255,255,0.04))' }}>
        <span className="field-label">Recolor preview ({recolorRows.length} colors)</span>
        {recolorRows.map((row, idx) => (
          <div key={row.from} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem' }}>
            <span style={{ width: '1rem', height: '1rem', borderRadius: '0.2rem', background: row.from, border: '1px solid rgba(128,128,128,0.4)' }} />
            <span>→</span>
            <InlineColor
              label={`Target color for ${row.from}`}
              value={row.to}
              iconOnly
              opaque
              onChange={(c) => setRecolorRows((prev) => prev ? prev.map((r, i) => (i === idx ? { ...r, to: c } : r)) : null)}
            />
            <span style={{ opacity: 0.7 }}>{row.from} ({row.count})</span>
          </div>
        ))}
        <div className="confirm-pop-actions">
          <Button size="sm" variant="ghost" onClick={() => setRecolorRows(null)}>Cancel</Button>
          <Button size="sm" variant="primary" onClick={() => {
            const n = applyColorMapToDocument(sessionId, doc.id, recolorRows);
            toast(n ? `Recolored ${n} color${n === 1 ? '' : 's'}.` : 'No colors changed.', n ? 'success' : 'info');
            setRecolorRows(null);
          }}>Apply recolor</Button>
        </div>
      </div>
    )}
  </div>;
}

const BIND_PARTS: Array<{ part: GlobalBindPart; label: string }> = [
  { part: 'fill', label: 'Bind fill of picked shapes' },
  { part: 'stroke', label: 'Bind stroke of picked shapes' },
  { part: 'text', label: 'Bind text color' },
];

/** A global colour's card menu (CardMenu, as the palettes'): bind the selection's fill, stroke or text; delete asks inline. */
function GlobalColorMenu({ gc, sessionId, doc, close, onPick }: { gc: { id: string; name: string; value: string }; sessionId: string; doc: DesignDoc; close: () => void; onPick?: (c: string) => void }) {
  const [asking, setAsking] = useState(false);
  if (asking) return <MenuConfirm text={`Delete global color "${gc.name}"? Bound objects keep their current color.`} action="Delete" onCancel={() => setAsking(false)} onConfirm={() => { close(); mutateDoc(sessionId, doc.id, (d) => deleteGlobalColor(d, gc.id)); }} />;
  return <>
    {BIND_PARTS.map((b) => <MenuItem key={b.part} label={b.label} onClick={() => { close(); mutateDoc(sessionId, doc.id, (d) => bindSelectionGlobalColor(d, objectPicks(doc.id), gc.id, b.part)); onPick?.(gc.value); }} />)}
    <MenuItem label="Delete…" onClick={() => setAsking(true)} />
  </>;
}
