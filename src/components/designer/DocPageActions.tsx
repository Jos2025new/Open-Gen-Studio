import { useState } from 'react';
import { ClipboardCopy, CopyPlus, Ellipsis, Frame, LayoutTemplate, Maximize, Pencil, Plus, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { DOC_PRESETS, presetSizeIn } from '../../engine/design/doc';
import { MAX_SIDE, resizeCanvas } from '../../engine/design/canvasSize';
import { copyDocImage } from '../../engine/design/docPages';
import { DEFAULT_DPI, pxToUnit, unitToPx, type PageUnit } from '../../engine/design/pageUnits';
import {
  addPageAction, countPageObjects, deletePageAction, duplicatePageAction, fitPageAction,
  renamePageAction, resizePageAction, selectPageAction, setPageBackgroundAction,
} from '../../engine/design/pageOps';
import { activePageOf, hasMultiplePages, pagesOf } from '../../engine/design/pages';
import { applyTemplateToPage, inspectTemplatePages, templatesOf, type ApplyTemplateOptions } from '../../engine/libraryTemplate';
import type { View } from '../../engine/design/viewCoordinates';
import { setUi, toast, useStore } from '../../store/store';
import { AspectGlyph } from '../composer/MediaControls';
import { TemplateMenuThumb } from '../gallery/EntryThumb';
import { MenuConfirm } from '../ui/PanelControls';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, MenuItem } from '../ui/primitives';

type Sub = 'menu' | 'rename' | 'size' | 'tpl-confirm';
const BTN = 24, GAP = 4;

/**
 * Canva-style discrete page headers above pages on the canvas:
 * page label ("Page 1") on the left, quick "+", Duplicate and "…" Page menu on the active page.
 * Deleting here deletes the active page (1 undo step), never the whole document.
 */
export function DocPageActions({ sessionId, doc, view, size }: { sessionId: string; doc: DesignDoc; view: View; size: { w: number; h: number } }) {
  const pop = usePopover();
  const [sub, setSub] = useState<Sub>('menu');
  const [name, setName] = useState('');
  const [wStr, setWStr] = useState('1080');
  const [hStr, setHStr] = useState('1080');
  const [unit, setUnit] = useState<PageUnit>('px');
  const [busy, setBusy] = useState(false);
  const [pendingTpl, setPendingTpl] = useState<{ id: string; name: string; count: number; tplPages: number } | null>(null);
  const hidePages = useStore((s) => Boolean(s.ui.hidePages));

  const pages = pagesOf(doc);
  const active = activePageOf(doc);
  const canDelete = pages.length > 1;
  if (hidePages) return null;

  const boxOf = (pg: typeof active, isActive: boolean) => {
    const rawLeft = view.x + pg.x * view.zoom;
    const rawRight = view.x + (pg.x + pg.width) * view.zoom;
    const topY = view.y + pg.y * view.zoom;
    const bottomY = view.y + (pg.y + pg.height) * view.zoom;
    if (rawRight < 0 || rawLeft > size.w || topY > size.h || bottomY < 0) return null;
    const btnsW = isActive ? BTN * 3 + GAP * 2 : 0;
    const minW = Math.max(88, btnsW + 44);
    const visLeft = Math.max(4, rawLeft);
    const visRight = Math.min(size.w - 4, rawRight);
    const visWidth = Math.max(0, visRight - visLeft);
    if (pages.length > 1) {
      if (visWidth < 24) return null;
      return { left: visLeft, top: Math.max(2, topY - BTN - 4), width: visWidth };
    }
    const left = Math.min(visLeft, Math.max(4, size.w - minW - 4));
    const width = Math.max(minW, Math.min(visRight - left, size.w - left - 4));
    const top = Math.max(2, topY - BTN - 4);
    return { left, top, width };
  };
  const activeBox = boxOf(active, true);
  if (!activeBox && pages.length <= 1) return null;
  const close = () => { pop.close(); setSub('menu'); setPendingTpl(null); };
  const run = (fn: () => void) => { fn(); close(); };
  const back = () => setSub('menu');

  const resizeActive = (w: number, h: number) => {
    if (!hasMultiplePages(doc)) {
      const err = resizeCanvas(sessionId, doc.id, w, h, 'top-left');
      if (err) toast(err, 'error');
      else close();
    } else {
      run(() => resizePageAction(sessionId, doc.id, active.id, w, h));
    }
  };

  const openSize = () => {
    setUnit('px');
    setWStr(String(active.width));
    setHStr(String(active.height));
    setSub('size');
  };

  const applyCustomSize = () => {
    const w = Math.min(MAX_SIDE, unitToPx(Number(wStr), unit, DEFAULT_DPI));
    const h = Math.min(MAX_SIDE, unitToPx(Number(hStr), unit, DEFAULT_DPI));
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) resizeActive(w, h);
  };

  const applyTemplate = async (subjectId: string, opts?: ApplyTemplateOptions) => {
    if (busy) return;
    setBusy(true);
    try {
      await applyTemplateToPage(sessionId, doc.id, active.id, subjectId, opts);
      close();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const requestTemplate = async (subjectId: string, tplName: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const count = countPageObjects(doc, active.id);
      const tplPages = await inspectTemplatePages(subjectId);
      if (count > 0 || tplPages > 1) {
        setPendingTpl({ id: subjectId, name: tplName, count, tplPages });
        setSub('tpl-confirm');
        return;
      }
      await applyTemplateToPage(sessionId, doc.id, active.id, subjectId, { addExtraPages: false });
      close();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const templates = pop.open && sub === 'size' ? templatesOf(useStore.getState().library) : [];

  return (
    <>
      {pages.map((pg) => {
        const isActive = pg.id === active.id;
        const box = isActive ? activeBox : boxOf(pg, false);
        if (!box) return null;
        return (
          <div
            key={pg.id}
            className={`doc-page-actions${isActive ? ' is-active' : ''}`}
            style={{ left: box.left, top: box.top, width: box.width }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="doc-page-title"
              aria-label={isActive ? `Rename ${pg.name}` : `Select ${pg.name}`}
              onClick={() => {
                if (isActive) { setName(active.name); setSub('rename'); pop.setOpen(true); }
                else selectPageAction(sessionId, doc.id, pg.id);
              }}
            >
              {pg.name}
            </button>
            {isActive && (
              <span className="doc-page-btns">
                <button type="button" className="icon-btn icon-btn-sm" aria-label="New page" data-tip="New page (20 px to the right)" onClick={() => addPageAction(sessionId, doc.id)}><Plus size={14} aria-hidden="true" /></button>
                <button type="button" className="icon-btn icon-btn-sm" aria-label="Duplicate page" data-tip="Duplicate active page with objects" onClick={() => duplicatePageAction(sessionId, doc.id, active.id, true)}><CopyPlus size={14} aria-hidden="true" /></button>
                <button ref={pop.ref} type="button" className="icon-btn icon-btn-sm" aria-label="Page actions" aria-haspopup="menu" aria-expanded={pop.open} data-tip={`Page actions (${active.name})`} onClick={() => { setSub('menu'); pop.toggle(); }}><Ellipsis size={14} aria-hidden="true" /></button>
              </span>
            )}
          </div>
        );
      })}
      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={sub === 'size' ? 284 : 240} align="end" placement="bottom-start" label="Page actions">
        {sub === 'menu' && <div className="menu" role="menu">
          <MenuItem icon={Pencil} label="Rename page" onClick={() => { setName(active.name); setSub('rename'); }} />
          <MenuItem icon={LayoutTemplate} label="Size, preset & template…" detail={`${active.width}×${active.height}`} onClick={openSize} />
          <MenuItem icon={CopyPlus} label="Duplicate page" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, active.id, false); })} />
          <MenuItem icon={CopyPlus} label="Duplicate with objects" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, active.id, true); })} />
          <MenuItem icon={Maximize} label="Move / resize pages" onClick={() => run(() => { setUi({ editingPages: true }); })} />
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
        {sub === 'size' && <>
          <PopoverHeader title={`Customize ${active.name}`} sub={`${active.width} × ${active.height} px`} onBack={back} />
          <form className="doc-create-size" aria-label="Custom page size" onSubmit={(e) => { e.preventDefault(); applyCustomSize(); }}>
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
            <button type="submit" disabled={!Number.isFinite(Number(wStr)) || !Number.isFinite(Number(hStr)) || Number(wStr) <= 0 || Number(hStr) <= 0}>Apply</button>
          </form>
          <div className="menu-sep-label">Presets</div>
          {DOC_PRESETS.map((p) => ({ ...p, ...presetSizeIn(doc, p) })).map((p) => (
            <MenuItem
              key={p.id}
              label={<span className="preset-menu-label"><span className="preset-menu-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={16} /></span>{p.label}</span>}
              detail={`${p.width} × ${p.height}`}
              onClick={() => resizeActive(p.width, p.height)}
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
                onClick={() => void requestTemplate(t.id, t.name)}
              />
            ))}
          </>}
        </>}
        {sub === 'tpl-confirm' && pendingTpl && <>
          <PopoverHeader title="Apply template" onBack={() => { setPendingTpl(null); setSub('size'); }} />
          {pendingTpl.tplPages > 1 ? (
            <div className="confirm">
              <p>
                {pendingTpl.count > 0
                  ? `Replace ${pendingTpl.count} ${pendingTpl.count === 1 ? 'object' : 'objects'} on ${active.name} with “${pendingTpl.name}”? This template has ${pendingTpl.tplPages} pages (you can undo with Ctrl+Z).`
                  : `“${pendingTpl.name}” has ${pendingTpl.tplPages} pages. Apply only page 1 to ${active.name}, or add the extra pages as new pages?`}
              </p>
              <div className="spend-actions">
                <Button variant="ghost" onClick={() => { setPendingTpl(null); setSub('size'); }}>Cancel</Button>
                <Button variant="ghost" onClick={() => { const id = pendingTpl.id; setPendingTpl(null); void applyTemplate(id, { addExtraPages: false }); }}>Page 1 only</Button>
                <Button variant="primary" onClick={() => { const id = pendingTpl.id; setPendingTpl(null); void applyTemplate(id, { addExtraPages: true }); }}>Add as new pages</Button>
              </div>
            </div>
          ) : (
            <MenuConfirm
              text={`Replace ${pendingTpl.count} ${pendingTpl.count === 1 ? 'object' : 'objects'} on ${active.name} with “${pendingTpl.name}”? You can undo with Ctrl+Z.`}
              action="Replace"
              onCancel={() => { setPendingTpl(null); setSub('size'); }}
              onConfirm={() => { const id = pendingTpl.id; setPendingTpl(null); void applyTemplate(id, { addExtraPages: false }); }}
            />
          )}
        </>}
      </Popover>
    </>
  );
}
