import { useState } from 'react';
import { ClipboardCopy, CopyPlus, Ellipsis, Frame, Maximize, Pencil, Plus, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { copyDocImage } from '../../engine/design/docPages';
import {
  addPageAction, deletePageAction, duplicatePageAction, fitPageAction,
  renamePageAction, setPageBackgroundAction,
} from '../../engine/design/pageOps';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import type { View } from '../../engine/design/viewCoordinates';
import { setUi, toast } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, MenuItem } from '../ui/primitives';

type Sub = 'menu' | 'rename';
const BTN = 24, GAP = 4;

/**
 * Two icon buttons above the top-right corner of the active page (Figma/Inkscape frame chrome):
 * "+" adds a new page, "…" opens the Page menu (separate from the top-bar Document menu).
 * Deleting here deletes the active page (1 undo step), never the whole document.
 */
export function DocPageActions({ sessionId, doc, view, size }: { sessionId: string; doc: DesignDoc; view: View; size: { w: number; h: number } }) {
  const pop = usePopover();
  const [sub, setSub] = useState<Sub>('menu');
  const [name, setName] = useState('');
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

  return (
    <div className="doc-page-actions" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn icon-btn-sm" aria-label="New page" data-tip="New page (20 px to the right)" onClick={() => addPageAction(sessionId, doc.id)}><Plus size={14} aria-hidden="true" /></button>
      <button ref={pop.ref} type="button" className="icon-btn icon-btn-sm" aria-label="Page actions" aria-haspopup="menu" aria-expanded={pop.open} data-tip={`Page actions (${active.name})`} onClick={() => { setSub('menu'); pop.toggle(); }}><Ellipsis size={14} aria-hidden="true" /></button>
      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={240} align="end" placement="bottom-start" label="Page actions">
        {sub === 'menu' && <div className="menu" role="menu">
          <MenuItem icon={Plus} label="New page" onClick={() => run(() => { addPageAction(sessionId, doc.id); })} />
          <MenuItem icon={Pencil} label="Rename page" onClick={() => { setName(active.name); setSub('rename'); }} />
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
      </Popover>
    </div>
  );
}
