import { useState } from 'react';
import { ClipboardCopy, CopyPlus, Ellipsis, Frame, LayoutGrid, LayoutTemplate, Maximize, Pencil, Plus, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { DOC_PRESETS } from '../../engine/design/doc';
import { MAX_SIDE } from '../../engine/design/canvasSize';
import { copyDocImage } from '../../engine/design/docPages';
import { DEFAULT_DPI, pxToUnit, unitToPx, type PageUnit } from '../../engine/design/pageUnits';
import {
  addPageAction, arrangePagesAction, deletePageAction, duplicatePageAction, fitPageAction,
  renamePageAction, resizePageAction, setPageBackgroundAction, type PageLayoutKind,
} from '../../engine/design/pageOps';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { applyTemplateToPage, templatesOf } from '../../engine/libraryTemplate';
import type { View } from '../../engine/design/viewCoordinates';
import { setUi, toast, useStore } from '../../store/store';
import { AspectGlyph } from '../composer/MediaControls';
import { TemplateMenuThumb } from '../gallery/EntryThumb';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, MenuItem } from '../ui/primitives';

type Sub = 'menu' | 'rename' | 'size' | 'arrange';
const ARRANGE_MODES: Array<{ kind: PageLayoutKind; label: string; detail: string }> = [
  { kind: 'row', label: 'Side by side', detail: '1 row' },
  { kind: 'spreads', label: 'Magazine spreads', detail: 'Cover + pairs' },
  { kind: 'grid', label: 'Grid', detail: 'Rows & cols' },
  { kind: 'column', label: 'Vertical stack', detail: '1 column' },
];
const BTN = 24, GAP = 4;

/**
 * Two icon buttons above the top-right corner of the active page (Figma/Inkscape frame chrome):
 * "+" adds a new page, "…" opens the Page menu (separate from the top-bar Document menu).
 * Deleting here deletes the active page (1 undo step), never the whole document.
 */
export function DocPageActions({ sessionId, doc, view, size }: { sessionId: string; doc: DesignDoc; view: View; size: { w: number; h: number } }) {
  const pop = usePopover();
  const library = useStore((s) => s.library);
  const templates = templatesOf(library);
  const [sub, setSub] = useState<Sub>('menu');
  const [moveContent, setMoveContent] = useState(true);
  const [name, setName] = useState('');
  const [wStr, setWStr] = useState('1080');
  const [hStr, setHStr] = useState('1080');
  const [unit, setUnit] = useState<PageUnit>('px');
  const [busy, setBusy] = useState(false);

  const pages = pagesOf(doc);
  const active = activePageOf(doc);
  const canDelete = pages.length > 1;
  const right = view.x + (active.x + active.width) * view.zoom;
  const topY = view.y + active.y * view.zoom;
  const left = Math.min(Math.max(4, right - (BTN * 2 + GAP)), Math.max(4, size.w - (BTN * 2 + GAP) - 4));
  const top = Math.max(2, topY - BTN - 4);
  if (right < 0 || topY > size.h) return null;
  const close = () => { pop.close(); setSub('menu'); };
  const run = (fn: () => void) => { fn(); close(); };
  const back = () => setSub('menu');

  const openSize = () => {
    setUnit('px');
    setWStr(String(active.width));
    setHStr(String(active.height));
    setSub('size');
  };

  const applyCustomSize = () => {
    const w = Math.min(MAX_SIDE, unitToPx(Number(wStr), unit, DEFAULT_DPI));
    const h = Math.min(MAX_SIDE, unitToPx(Number(hStr), unit, DEFAULT_DPI));
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      run(() => resizePageAction(sessionId, doc.id, active.id, w, h));
    }
  };

  const applyTemplate = async (subjectId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await applyTemplateToPage(sessionId, doc.id, active.id, subjectId);
      close();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="doc-page-actions" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn icon-btn-sm" aria-label="New page" data-tip="New page (20 px to the right)" onClick={() => addPageAction(sessionId, doc.id)}><Plus size={14} aria-hidden="true" /></button>
      <button ref={pop.ref} type="button" className="icon-btn icon-btn-sm" aria-label="Page actions" aria-haspopup="menu" aria-expanded={pop.open} data-tip={`Page actions (${active.name})`} onClick={() => { setSub('menu'); pop.toggle(); }}><Ellipsis size={14} aria-hidden="true" /></button>
      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={sub === 'size' ? 284 : 240} align="end" placement="bottom-start" label="Page actions">
        {sub === 'menu' && <div className="menu" role="menu">
          <MenuItem icon={Plus} label="New page" onClick={() => run(() => { addPageAction(sessionId, doc.id); })} />
          <MenuItem icon={Pencil} label="Rename page" onClick={() => { setName(active.name); setSub('rename'); }} />
          <MenuItem icon={LayoutTemplate} label="Size, preset & template…" detail={`${active.width}×${active.height}`} onClick={openSize} />
          <MenuItem icon={CopyPlus} label="Duplicate page" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, active.id, false); })} />
          <MenuItem icon={CopyPlus} label="Duplicate with objects" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, active.id, true); })} />
          <MenuItem icon={Maximize} label="Move / resize pages" onClick={() => run(() => { setUi({ editingPages: true }); })} />
          {pages.length > 1 && <MenuItem icon={LayoutGrid} label="Arrange all pages…" onClick={() => setSub('arrange')} />}
          <MenuItem icon={Maximize} label="Fit page to content" onClick={() => run(() => { fitPageAction(sessionId, doc.id, active.id, null); })} />
          <MenuItem
            icon={Frame}
            label={active.background ? 'Transparent background' : 'White background'}
            onClick={() => run(() => { setPageBackgroundAction(sessionId, doc.id, active.id, active.background ? null : '#ffffff'); })}
          />
          <MenuItem
            icon={ClipboardCopy}
            label="Copy page as PNG"
            onClick={() => run(() => { void copyDocImage(sessionId, doc.id).then(() => toast('Page copied as PNG.', 'success'), (e) => toast(e instanceof Error ? e.message : 'Could not copy image.', 'error')); })}
          />
          <MenuItem
            icon={Trash}
            label="Delete page"
            danger
            disabled={!canDelete}
            tip={canDelete ? 'Delete this page (Ctrl+Z to undo)' : 'Keep at least one page'}
            onClick={() => run(() => { deletePageAction(sessionId, doc.id, active.id); })}
          />
        </div>}
        {sub === 'rename' && <>
          <PopoverHeader title="Rename page" onBack={back} />
          <form className="subject-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => renamePageAction(sessionId, doc.id, active.id, name)); }}>
            <input autoFocus aria-label="Page name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>Rename</Button>
          </form>
        </>}
        {sub === 'arrange' && <>
          <PopoverHeader title="Arrange all pages" onBack={back} />
          <div className="menu" role="menu">
            <label className="check-row" style={{ padding: '0.35rem 0.6rem', fontSize: '0.75rem', borderBottom: '1px solid var(--border)' }}>
              <input type="checkbox" checked={moveContent} onChange={(e) => setMoveContent(e.target.checked)} />
              Move content with pages
            </label>
            {ARRANGE_MODES.map((m) => (
              <MenuItem key={m.kind} icon={LayoutGrid} label={m.label} detail={m.detail} onClick={() => run(() => arrangePagesAction(sessionId, doc.id, m.kind, 24, moveContent))} />
            ))}
          </div>
        </>}
        {sub === 'size' && <>
          <PopoverHeader title={`Customize ${active.name}`} sub={`${active.width} × ${active.height} px`} onBack={back} />
          <div className="doc-create-size" aria-label="Custom page size">
            <label>W <input aria-label="Page width" type="number" min="0.01" step="any" value={wStr} onChange={(e) => setWStr(e.target.value)} /></label>
            <label>H <input aria-label="Page height" type="number" min="0.01" step="any" value={hStr} onChange={(e) => setHStr(e.target.value)} /></label>
            <select aria-label="Page unit" value={unit} onChange={(e) => {
              const next = e.target.value as PageUnit;
              setWStr(String(pxToUnit(unitToPx(Number(wStr) || 1, unit, DEFAULT_DPI), next, DEFAULT_DPI)));
              setHStr(String(pxToUnit(unitToPx(Number(hStr) || 1, unit, DEFAULT_DPI), next, DEFAULT_DPI)));
              setUnit(next);
            }}>
              <option value="px">px</option>
              <option value="mm">mm</option>
              <option value="in">in</option>
            </select>
            <button type="button" disabled={!Number.isFinite(Number(wStr)) || !Number.isFinite(Number(hStr)) || Number(wStr) <= 0 || Number(hStr) <= 0} onClick={applyCustomSize}>Apply</button>
          </div>
          <div className="menu-sep-label">Presets</div>
          {DOC_PRESETS.map((p) => (
            <MenuItem
              key={p.id}
              label={<span className="preset-menu-label"><span className="preset-menu-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={16} /></span>{p.label}</span>}
              detail={`${p.width} × ${p.height}`}
              onClick={() => run(() => resizePageAction(sessionId, doc.id, active.id, p.width, p.height))}
            />
          ))}
          {templates.length > 0 && <>
            <div className="menu-sep-label">Library templates</div>
            {templates.map((t) => (
              <MenuItem
                key={t.id}
                icon={LayoutTemplate}
                label={t.name}
                right={<TemplateMenuThumb item={t} guides={false} />}
                disabled={busy}
                onClick={() => void applyTemplate(t.id)}
              />
            ))}
          </>}
        </>}
      </Popover>
    </div>
  );
}
