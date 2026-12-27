import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Columns2,
  CopyPlus,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  Frame,
  LayoutGrid,
  Maximize,
  Pencil,
  Plus,
  Settings,
  Trash,
} from '../ui/icons';
import type { DesignDoc, Page } from '../../engine/types';
import { activePageOf, PAGE_ROLE_LABELS, pageNumbersOf, pagesOf } from '../../engine/design/pages';
import {
  addPageAction,
  arrangePagesAction,
  deletePageAction,
  duplicatePageAction,
  fitPageAction,
  renamePageAction,
  reorderPageAction,
  selectPageAction,
  setPageBackgroundAction,
  type PageLayoutKind,
} from '../../engine/design/pageOps';
import { ensureBuffers, rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { exportDocToSearchablePdf } from '../../engine/pdf/pdfSelectableExport';
import { downloadBlob } from '../../lib/media';
import { setUi, toast, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { IconButton, MenuItem } from '../ui/primitives';
import { cancelRedraw, redrawWhenReleased } from './pointerGesture';
import { paintDocPreview, type SlicedPaint } from './thumbSlices';
import { dispatchStageCommand } from './stageViewBus';
import { PagePropsForm } from './PagePropsForm';
import './PagesModule.css';

export function PageThumb({ doc, page }: { doc: DesignDoc; page: Page }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useSyncExternalStore(subscribeRaster, rasterVersion);
  const paintRef = useRef<SlicedPaint | null>(null);
  const maxSide = 128;
  const ratio = Math.min(maxSide / Math.max(1, page.width), maxSide / Math.max(1, page.height), 1);
  const cw = Math.max(16, Math.round(page.width * ratio));
  const ch = Math.max(16, Math.round(page.height * ratio));

  useEffect(() => { void ensureBuffers(doc.layers); }, [doc.layers]);
  useEffect(() => () => { cancelRedraw(ref); paintRef.current?.cancel(); }, []);
  useEffect(() => redrawWhenReleased(ref, () => {
    const el = ref.current;
    if (!el) return;
    paintRef.current?.cancel();
    paintRef.current = paintDocPreview(
      el,
      doc,
      () => undefined,
      { x: page.x, y: page.y, w: page.width, h: page.height },
    );
  }), [doc, page.x, page.y, page.width, page.height, cw, ch, version]);

  return (
    <div
      className="pages-mod-thumb-frame"
      style={{
        aspectRatio: `${page.width} / ${page.height}`,
        ...(page.background ? { background: page.background } : {}),
      }}
    >
      <canvas ref={ref} width={cw} height={ch} className="pages-mod-canvas" aria-hidden="true" />
    </div>
  );
}

function PageTileMenu({
  sessionId,
  doc,
  page,
  index,
  total,
  onStartRename,
  onOpenProps,
  onClose,
}: {
  sessionId: string;
  doc: DesignDoc;
  page: Page;
  index: number;
  total: number;
  onStartRename: () => void;
  onOpenProps: () => void;
  onClose: () => void;
}) {
  const run = (fn: () => void) => { fn(); onClose(); };
  return (
    <div className="menu" role="menu">
      <MenuItem icon={Pencil} label="Rename" onClick={() => { onClose(); onStartRename(); }} />
      <MenuItem
        icon={Settings}
        label="Properties…"
        detail={page.role ? PAGE_ROLE_LABELS[page.role] : undefined}
        onClick={onOpenProps}
      />
      {total > 1 && (
        <>
          <MenuItem icon={ArrowLeft} label="Move earlier" disabled={index === 0} onClick={() => run(() => reorderPageAction(sessionId, doc.id, page.id, index - 1))} />
          <MenuItem icon={ArrowRight} label="Move later" disabled={index === total - 1} onClick={() => run(() => reorderPageAction(sessionId, doc.id, page.id, index + 1))} />
        </>
      )}
      <MenuItem icon={CopyPlus} label="Duplicate page" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, page.id, false); })} />
      <MenuItem icon={CopyPlus} label="Duplicate with objects" onClick={() => run(() => { duplicatePageAction(sessionId, doc.id, page.id, true); })} />
      <MenuItem icon={Maximize} label="Fit to content" onClick={() => run(() => { fitPageAction(sessionId, doc.id, page.id, null); })} />
      <MenuItem
        icon={Frame}
        label={page.background ? 'Transparent background' : 'White background'}
        onClick={() => run(() => { setPageBackgroundAction(sessionId, doc.id, page.id, page.background ? null : '#ffffff'); })}
      />
      {total > 1 && (
        <MenuItem icon={Trash} label="Delete page" danger onClick={() => run(() => { deletePageAction(sessionId, doc.id, page.id); })} />
      )}
    </div>
  );
}

function PageTile({
  sessionId,
  doc,
  page,
  index,
  pageNumber,
  total,
  active,
  dragState,
  tileRef,
  onSelect,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  sessionId: string;
  doc: DesignDoc;
  page: Page;
  index: number;
  pageNumber: number | null;
  total: number;
  active: boolean;
  dragState: { id: string; active: boolean; slot: number } | null;
  tileRef: (el: HTMLDivElement | null) => void;
  onSelect: (pg: Page) => void;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}) {
  const pop = usePopover();
  const [menuView, setMenuView] = useState<'menu' | 'props'>('menu');
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(page.name);
  const closePop = () => { pop.close(); setMenuView('menu'); };

  const commitRename = () => {
    const clean = draft.trim();
    if (clean && clean !== page.name) renamePageAction(sessionId, doc.id, page.id, clean);
    setRenaming(false);
  };

  const isDragging = Boolean(dragState?.active && dragState.id === page.id);
  const dropBefore = Boolean(dragState?.active && dragState.slot === index && dragState.id !== page.id);
  const dropAfter = Boolean(dragState?.active && dragState.slot === total && index === total - 1 && dragState.id !== page.id);

  return (
    <div
      ref={tileRef}
      role="option"
      aria-selected={active}
      tabIndex={0}
      className={`pages-mod-tile${active ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}${dropBefore ? ' drop-before' : ''}${dropAfter ? ' drop-after' : ''}`}
      onClick={() => { if (!dragState?.active && !renaming) onSelect(page); }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(page); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && total > 1) { e.preventDefault(); deletePageAction(sessionId, doc.id, page.id); }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <div className="pages-mod-thumb-box">
        <PageThumb doc={doc} page={page} />
        <button
          ref={pop.ref}
          type="button"
          className="icon-btn icon-btn-sm pages-mod-more"
          aria-label={`Page actions for ${page.name}`}
          aria-haspopup="menu"
          aria-expanded={pop.open}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); setMenuView('menu'); pop.toggle(); }}
        >
          <Ellipsis size={12} aria-hidden="true" />
        </button>
        <Popover open={pop.open} anchor={pop.ref} onClose={closePop} width={menuView === 'props' ? 240 : 210} align="end" placement="bottom-start" label={`${page.name} actions`}>
          <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            {menuView === 'props' ? (
              <>
                <PopoverHeader title="Page properties" sub={page.name} onBack={() => setMenuView('menu')} />
                <PagePropsForm sessionId={sessionId} doc={doc} page={page} />
              </>
            ) : (
              <>
                <PopoverHeader title={page.name} />
                <PageTileMenu
                  sessionId={sessionId}
                  doc={doc}
                  page={page}
                  index={index}
                  total={total}
                  onStartRename={() => { setDraft(page.name); setRenaming(true); }}
                  onOpenProps={() => setMenuView('props')}
                  onClose={closePop}
                />
              </>
            )}
          </div>
        </Popover>
      </div>
      {renaming ? (
        <input
          autoFocus
          className="pages-mod-rename"
          aria-label="Page name"
          value={draft}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setRenaming(false);
            e.stopPropagation();
          }}
        />
      ) : (
        <span
          className="pages-mod-label"
          title="Click to focus · Double-click to rename"
          onDoubleClick={(e) => { e.stopPropagation(); setDraft(page.name); setRenaming(true); }}
        >
          <span className="pages-mod-num num">{pageNumber ?? '—'}</span>
          <span className="pages-mod-name">{page.name}</span>
          {page.role && <span className="pages-mod-role">{PAGE_ROLE_LABELS[page.role]}</span>}
        </span>
      )}
    </div>
  );
}

/**
 * InDesign-style Pages inspector module: proportional live page thumbnails, active page badge,
 * drag-to-reorder, and a compact footer with page count + Arrange, Edit, Clip, Hide, Duplicate, Add, Delete.
 */
export function PagesModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const pages = pagesOf(doc);
  const pageNumbers = pageNumbersOf(pages);
  const active = activePageOf(doc);
  const arrangePop = usePopover();
  const [moveContent, setMoveContent] = useState(true);
  const clipViewToPages = useStore((s) => Boolean(s.ui.clipViewToPages));
  const hidePages = useStore((s) => Boolean(s.ui.hidePages));
  const editingPages = useStore((s) => Boolean(s.ui.editingPages));
  const tiles = useRef<Array<HTMLDivElement | null>>([]);
  const justDraggedRef = useRef(false);
  const dragRef = useRef<{ id: string; from: number; x: number; y: number; active: boolean; slot: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; x: number; y: number; active: boolean; slot: number } | null>(null);

  const updateDrag = (next: { id: string; from: number; x: number; y: number; active: boolean; slot: number } | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const selectAndFocus = (pg: Page) => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    selectPageAction(sessionId, doc.id, pg.id);
    dispatchStageCommand({ kind: 'fitBox', box: { x: pg.x, y: pg.y, w: pg.width, h: pg.height } });
  };

  const slotAt = (x: number, y: number) => {
    const els = tiles.current.slice(0, pages.length);
    for (let i = 0; i < els.length; i++) {
      const r = els[i]?.getBoundingClientRect();
      if (!r) continue;
      if (y >= r.top && y <= r.bottom && x <= r.left + r.width / 2) return i;
      if (y < r.top) return i;
    }
    return pages.length;
  };

  const endDrag = () => {
    const cur = dragRef.current;
    if (cur?.active) {
      justDraggedRef.current = true;
      requestAnimationFrame(() => { justDraggedRef.current = false; });
      const target = cur.slot > cur.from ? cur.slot - 1 : cur.slot;
      if (target !== cur.from) reorderPageAction(sessionId, doc.id, cur.id, target);
    }
    updateDrag(null);
  };

  return (
    <div className="pages-module-wrap">
      <div className="pages-mod-grid" role="listbox" aria-label="Pages">
        {pages.map((pg, i) => (
          <PageTile
            key={pg.id}
            sessionId={sessionId}
            doc={doc}
            page={pg}
            index={i}
            pageNumber={pageNumbers.get(pg.id) ?? null}
            total={pages.length}
            active={pg.id === active.id}
            dragState={drag}
            tileRef={(el) => { tiles.current[i] = el; }}
            onSelect={selectAndFocus}
            onPointerDown={(e) => {
              justDraggedRef.current = false;
              if (e.pointerType === 'touch' || e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
              updateDrag({ id: pg.id, from: i, x: e.clientX, y: e.clientY, active: false, slot: i });
            }}
            onPointerMove={(e) => {
              const cur = dragRef.current;
              if (!cur || cur.id !== pg.id) return;
              if (!(e.buttons & 1)) { updateDrag(null); return; }
              if (!cur.active && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) < 6) return;
              if (!cur.active) e.currentTarget.setPointerCapture?.(e.pointerId);
              updateDrag({ ...cur, active: true, slot: slotAt(e.clientX, e.clientY) });
            }}
            onPointerUp={endDrag}
            onPointerCancel={() => updateDrag(null)}
          />
        ))}
      </div>
      <div className="pages-mod-foot" role="toolbar" aria-label="Page actions">
        <span className="pages-mod-count num">{pages.length} {pages.length === 1 ? 'Page' : 'Pages'}</span>
        <div className="pages-mod-actions">
          <IconButton
            ref={arrangePop.ref}
            icon={LayoutGrid}
            label="Arrange pages"
            size="sm"
            disabled={pages.length <= 1}
            aria-haspopup="menu"
            aria-expanded={arrangePop.open}
            data-tip="Arrange all pages (row, spreads, grid, column)"
            onClick={arrangePop.toggle}
          />
          <Popover open={arrangePop.open} anchor={arrangePop.ref} onClose={arrangePop.close} width={220} align="end" placement="top-start" label="Arrange pages">
            <div className="menu" role="menu">
              <label className="check-row pages-mod-arrange-check">
                <input type="checkbox" checked={moveContent} onChange={(e) => setMoveContent(e.target.checked)} />
                Move content with pages
              </label>
              {([
                ['pairs', 'Side by side', 'Pairs of 2 pages side by side', Columns2],
                ['row', 'Horizontal stack', 'All pages in a single row', AlignHorizontalDistributeCenter],
                ['spreads', 'Magazine spreads', 'Cover alone, then facing pairs', BookOpen],
                ['grid', 'Grid', 'Balanced multi-row grid', LayoutGrid],
                ['column', 'Vertical stack', 'All pages in a single column', AlignVerticalDistributeCenter],
              ] as Array<[PageLayoutKind, string, string, typeof LayoutGrid]>).map(([kind, label, detail, Icon]) => (
                <MenuItem
                  key={kind}
                  icon={Icon}
                  label={label}
                  detail={detail}
                  onClick={() => { arrangePagesAction(sessionId, doc.id, kind, undefined, moveContent); arrangePop.close(); }}
                />
              ))}
            </div>
          </Popover>
          <IconButton
            icon={Maximize}
            label="Edit pages on canvas"
            size="sm"
            active={editingPages}
            aria-pressed={editingPages}
            data-tip={editingPages ? 'Finish moving/resizing pages' : 'Move / resize pages on canvas'}
            onClick={() => setUi({ editingPages: !editingPages })}
          />
          <IconButton
            icon={Frame}
            label="Clip view to pages"
            size="sm"
            active={clipViewToPages}
            aria-pressed={clipViewToPages}
            data-tip={clipViewToPages ? 'Clip view to pages: on' : 'Clip view to pages: off'}
            onClick={() => setUi({ clipViewToPages: !clipViewToPages })}
          />
          <IconButton
            icon={hidePages ? EyeOff : Eye}
            label="Hide pages"
            size="sm"
            active={hidePages}
            aria-pressed={hidePages}
            data-tip={hidePages ? 'Pages hidden' : 'Hide pages'}
            onClick={() => setUi({ hidePages: !hidePages })}
          />
          <IconButton
            icon={CopyPlus}
            label="Duplicate active page"
            size="sm"
            data-tip="Duplicate active page with objects"
            onClick={() => duplicatePageAction(sessionId, doc.id, active.id, true)}
          />
          <IconButton
            icon={Plus}
            label="Add page"
            size="sm"
            data-tip="Add page"
            onClick={() => addPageAction(sessionId, doc.id)}
          />
          <IconButton
            icon={Download}
            label="Export searchable PDF"
            size="sm"
            data-tip="Export all pages as searchable PDF (selectable text)"
            onClick={() => {
              void exportDocToSearchablePdf(doc, { allPages: true })
                .then((res) => {
                  const copy = new Uint8Array(res.bytes.byteLength);
                  copy.set(res.bytes);
                  downloadBlob(new Blob([copy], { type: 'application/pdf' }), res.filename);
                  toast(`Exported searchable PDF “${res.filename}” (${res.pageCount} ${res.pageCount === 1 ? 'page' : 'pages'}).`, 'success');
                })
                .catch((e) => toast((e as Error).message || 'Could not export PDF.', 'error'));
            }}
          />
          <IconButton
            icon={Trash}
            label="Delete active page"
            size="sm"
            tone="danger"
            disabled={pages.length <= 1}
            data-tip={pages.length > 1 ? 'Delete active page' : 'Keep at least one page'}
            onClick={() => deletePageAction(sessionId, doc.id, active.id)}
          />
        </div>
      </div>
    </div>
  );
}
