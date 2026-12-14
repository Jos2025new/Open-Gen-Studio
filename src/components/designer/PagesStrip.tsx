import { useEffect, useRef, useState } from 'react';
import { CopyPlus, Ellipsis, Eye, EyeOff, Frame, LayoutGrid, Maximize, Pencil, Plus, Trash } from '../ui/icons';
import type { DesignDoc, Page } from '../../engine/types';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import {
  addPageAction, arrangePagesAction, deletePageAction, duplicatePageAction, fitPageAction,
  renamePageAction, selectPageAction, setPageBackgroundAction, type PageLayoutKind,
} from '../../engine/design/pageOps';
import { setUi, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, MenuItem } from '../ui/primitives';

interface PageRowProps {
  sessionId: string;
  doc: DesignDoc;
  page: Page;
  active: boolean;
  canDelete: boolean;
  onSelect: (pg: Page) => void;
}

function PageItemMenu({ sessionId, doc, page, canDelete, onClose }: { sessionId: string; doc: DesignDoc; page: Page; canDelete: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<'menu' | 'rename'>('menu');
  const [name, setName] = useState(page.name);
  const run = (fn: () => void) => { fn(); onClose(); };

  if (mode === 'rename') {
    return (
      <>
        <PopoverHeader title="Rename page" onBack={() => setMode('menu')} />
        <form className="subject-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => renamePageAction(sessionId, doc.id, page.id, name)); }}>
          <input autoFocus aria-label="Page name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>Save</Button>
        </form>
      </>
    );
  }
  return (
    <div className="menu" role="menu">
      <MenuItem icon={Pencil} label="Rename" onClick={() => { setName(page.name); setMode('rename'); }} />
      <MenuItem icon={CopyPlus} label="Duplicate page" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, page.id, false); })} />
      <MenuItem icon={CopyPlus} label="Duplicate with objects" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, page.id, true); })} />
      <MenuItem icon={Maximize} label="Fit to content" onClick={() => run(() => { fitPageAction(sessionId, doc.id, page.id, null); })} />
      <MenuItem
        icon={Frame}
        label={page.background ? 'Transparent background' : 'White background'}
        onClick={() => run(() => { setPageBackgroundAction(sessionId, doc.id, page.id, page.background ? null : '#ffffff'); })}
      />
      {canDelete && <MenuItem icon={Trash} label="Delete page" danger onClick={() => run(() => { deletePageAction(sessionId, doc.id, page.id); })} />}
    </div>
  );
}

function PageChip({ sessionId, doc, page, active, canDelete, onSelect }: PageRowProps) {
  const pop = usePopover();
  const chipRef = useRef<HTMLDivElement>(null);
  const aspect = Math.max(0.4, Math.min(2.2, page.width / Math.max(1, page.height)));
  const thumbH = 16;
  const thumbW = Math.max(10, Math.round(thumbH * aspect));

  useEffect(() => {
    if (active) chipRef.current?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [active]);

  return (
    <div
      ref={chipRef}
      role="option"
      aria-selected={active}
      tabIndex={0}
      className={`page-chip${active ? ' is-active' : ''}`}
      onClick={() => onSelect(page)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(page); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && canDelete) { e.preventDefault(); deletePageAction(sessionId, doc.id, page.id); }
      }}
      style={{
        display: 'inline-flex', alignItems: 'center', flexShrink: 0, gap: '0.35rem', padding: '0.2rem 0.4rem',
        borderRadius: '0.375rem', cursor: 'pointer', fontSize: '0.75rem',
        background: active ? 'var(--surface-3, rgba(255,255,255,0.1))' : 'var(--surface-2, rgba(255,255,255,0.03))',
        border: `1px solid ${active ? 'var(--border-strong, rgba(255,255,255,0.28))' : 'var(--border, rgba(255,255,255,0.08))'}`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: `${thumbW}px`, height: `${thumbH}px`, borderRadius: '2px', flexShrink: 0,
          background: page.background ?? 'repeating-conic-gradient(#777 0% 25%, #aaa 0% 50%) 50% / 6px 6px',
          border: '1px solid rgba(128,128,128,0.45)',
        }}
      />
      <span style={{ maxWidth: '7rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{page.name}</span>
      <button
        ref={pop.ref}
        type="button"
        className="icon-btn icon-btn-sm"
        aria-label={`Page actions for ${page.name}`}
        aria-haspopup="menu"
        aria-expanded={pop.open}
        onClick={(e) => { e.stopPropagation(); pop.toggle(); }}
      >
        <Ellipsis size={12} aria-hidden="true" />
      </button>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={210} align="end" placement="bottom-start" label={`${page.name} actions`}>
        <PageItemMenu sessionId={sessionId} doc={doc} page={page} canDelete={canDelete} onClose={pop.close} />
      </Popover>
    </div>
  );
}

/**
 * Compact pages strip with proportional thumbnails, "+", per-page "…" menu, keyboard navigation,
 * and "Clip view to pages" / "Hide pages" toggles.
 */
export function PagesStrip({ sessionId, doc, onFocusPage, onClose }: { sessionId: string; doc: DesignDoc; onFocusPage?: (pg: Page) => void; onClose?: () => void }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const arrangePop = usePopover();
  const [moveContent, setMoveContent] = useState(true);
  const pages = pagesOf(doc);
  const active = activePageOf(doc);
  const clipViewToPages = useStore((s) => Boolean(s.ui.clipViewToPages));
  const hidePages = useStore((s) => Boolean(s.ui.hidePages));
  const editingPages = useStore((s) => Boolean(s.ui.editingPages));

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      if (el.scrollWidth <= el.clientWidth) return;
      e.stopPropagation();
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const select = (pg: Page) => {
    selectPageAction(sessionId, doc.id, pg.id);
    onFocusPage?.(pg);
  };

  return (
    <div
      ref={stripRef}
      className="pages-strip"
      role="listbox"
      aria-label="Pages"
      style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.35rem', overflowX: 'auto', touchAction: 'pan-x' }}
    >
      {pages.map((pg) => (
        <PageChip
          key={pg.id}
          sessionId={sessionId}
          doc={doc}
          page={pg}
          active={pg.id === active.id}
          canDelete={pages.length > 1}
          onSelect={select}
        />
      ))}
      <button
        type="button"
        className="icon-btn icon-btn-sm"
        aria-label="Add page"
        data-tip="Add page (20 px to the right)"
        onClick={() => addPageAction(sessionId, doc.id)}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`icon-btn icon-btn-sm${editingPages ? ' is-active' : ''}`}
        aria-label="Edit pages on canvas"
        aria-pressed={editingPages}
        data-tip={editingPages ? 'Finish moving/resizing pages' : 'Move / resize pages on canvas'}
        onClick={() => {
          const next = !editingPages;
          setUi({ editingPages: next });
          if (next) onClose?.();
        }}
      >
        <Maximize size={14} aria-hidden="true" />
      </button>
      {pages.length > 1 && <>
        <button
          ref={arrangePop.ref}
          type="button"
          className="icon-btn icon-btn-sm"
          aria-label="Arrange pages"
          aria-haspopup="menu"
          aria-expanded={arrangePop.open}
          data-tip="Arrange all pages (row, spreads, grid, column)"
          onClick={arrangePop.toggle}
        >
          <LayoutGrid size={14} aria-hidden="true" />
        </button>
        <Popover open={arrangePop.open} anchor={arrangePop.ref} onClose={arrangePop.close} width={220} align="end" placement="bottom-start" label="Arrange pages">
          <div className="menu" role="menu">
            <label className="check-row" style={{ padding: '0.35rem 0.6rem', fontSize: '0.75rem', borderBottom: '1px solid var(--border)' }}>
              <input type="checkbox" checked={moveContent} onChange={(e) => setMoveContent(e.target.checked)} />
              Move content with pages
            </label>
            {([['row', 'Side by side'], ['spreads', 'Magazine spreads'], ['grid', 'Grid'], ['column', 'Vertical stack']] as Array<[PageLayoutKind, string]>).map(([kind, label]) => (
              <MenuItem key={kind} icon={LayoutGrid} label={label} onClick={() => { arrangePagesAction(sessionId, doc.id, kind, kind === 'row' ? 24 : 64, moveContent); arrangePop.close(); }} />
            ))}
          </div>
        </Popover>
      </>}
      <button
        type="button"
        className={`icon-btn icon-btn-sm${clipViewToPages ? ' is-active' : ''}`}
        aria-label="Clip view to pages"
        aria-pressed={clipViewToPages}
        data-tip={clipViewToPages ? 'Clip view to pages: on' : 'Clip view to pages: off'}
        onClick={() => setUi({ clipViewToPages: !clipViewToPages })}
      >
        <Frame size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`icon-btn icon-btn-sm${hidePages ? ' is-active' : ''}`}
        aria-label="Hide pages"
        aria-pressed={hidePages}
        data-tip={hidePages ? 'Pages hidden' : 'Hide pages'}
        onClick={() => setUi({ hidePages: !hidePages })}
      >
        {hidePages ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
      </button>
    </div>
  );
}
