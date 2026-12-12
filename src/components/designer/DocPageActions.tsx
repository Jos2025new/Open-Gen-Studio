import { useState } from 'react';
import { Copy, CopyPlus, Ellipsis, Frame, LayoutTemplate, Palette, Pencil, Plus, Settings, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { deleteDoc, renameDoc } from '../../engine/design/docActions';
import { copyDocImage, duplicateDoc, newArtboardLike } from '../../engine/design/docPages';
import { extractFromDocument, savePalette } from '../../engine/design/palettes';
import type { View } from '../../engine/design/viewCoordinates';
import { toast } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, MenuItem } from '../ui/primitives';
import { CanvasSize } from './CanvasSize';
import { SaveTemplateForm } from './DocTemplates';
import { requestInspectorFocus } from './inspectorBus';

type Sub = 'menu' | 'transform' | 'rename' | 'template' | 'palette' | 'delete';
const BTN = 24, GAP = 4;

/**
 * Two icon buttons above the top-right corner of the page on the stage (Figma's frame label area): "+" makes a new
 * artboard like this one, "…" opens the document menu. Extends DocumentMenu's actions with Popover + MenuItem.
 */
export function DocPageActions({ sessionId, doc, view, size }: { sessionId: string; doc: DesignDoc; view: View; size: { w: number; h: number } }) {
  const pop = usePopover();
  const [sub, setSub] = useState<Sub>('menu');
  const [name, setName] = useState('');
  const [colors, setColors] = useState<string[]>([]);
  const [pname, setPname] = useState('');
  const right = view.x + doc.width * view.zoom;
  const left = Math.min(Math.max(4, right - (BTN * 2 + GAP)), Math.max(4, size.w - (BTN * 2 + GAP) - 4));
  const top = Math.max(2, view.y - BTN - 4);
  if (right < 0 || view.y > size.h) return null;
  const close = () => { pop.close(); setSub('menu'); };
  const run = (fn: () => void) => { fn(); close(); };
  const open = (next: Sub) => { setSub(next); };
  const guard = (p: Promise<unknown>, ok: string) => p.then(() => toast(ok, 'success')).catch((err: Error) => toast(err.message || 'Could not copy.', 'error'));
  const back = () => setSub('menu');
  return (
    <div className="doc-page-actions" style={{ left, top }} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn icon-btn-sm" aria-label="New artboard" data-tip="New artboard (same size and background)" onClick={() => newArtboardLike(sessionId, doc.id)}><Plus size={14} aria-hidden="true" /></button>
      <button ref={pop.ref} type="button" className="icon-btn icon-btn-sm" aria-label="Document actions" aria-haspopup="menu" aria-expanded={pop.open} data-tip="Document actions" onClick={() => { setSub('menu'); pop.toggle(); }}><Ellipsis size={14} aria-hidden="true" /></button>
      <Popover open={pop.open} anchor={pop.ref} onClose={close} width={sub === 'transform' ? 320 : 260} align="end" placement="bottom-start" label="Document actions">
        {sub === 'menu' && <div className="menu" role="menu">
          <MenuItem icon={Plus} label="New" onClick={() => run(() => { newArtboardLike(sessionId, doc.id); })} />
          <MenuItem icon={Frame} label="Transform" onClick={() => open('transform')} />
          <MenuItem icon={Pencil} label="Rename" onClick={() => { setName(doc.name); open('rename'); }} />
          <MenuItem icon={LayoutTemplate} label="Save as Template" onClick={() => open('template')} />
          <MenuItem icon={Palette} label="Extract color palette" onClick={() => { const c = extractFromDocument(sessionId, doc.id); if (!c.length) { toast('No colors found.', 'info'); return; } setColors(c); setPname(doc.name); open('palette'); }} />
          <MenuItem icon={Copy} label="Copy" onClick={() => run(() => void guard(copyDocImage(sessionId, doc.id), 'Document image copied.'))} />
          <MenuItem icon={CopyPlus} label="Duplicate" onClick={() => run(() => { void duplicateDoc(sessionId, doc.id); })} />
          <MenuItem icon={Settings} label="Properties" onClick={() => run(() => requestInspectorFocus('transform', { mode: 'focus' }))} />
          <MenuItem icon={Trash} label="Delete" danger onClick={() => open('delete')} />
        </div>}
        {sub === 'transform' && <>
          <PopoverHeader title="Transform" sub={`${doc.width} × ${doc.height} px`} onBack={back} />
          <div className="doc-subpanel-body"><CanvasSize key={doc.id} sessionId={sessionId} doc={doc} inline /></div>
        </>}
        {sub === 'rename' && <>
          <PopoverHeader title="Rename" onBack={back} />
          <form className="subject-new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => renameDoc(sessionId, doc.id, name)); }}>
            <input autoFocus aria-label="Document name" value={name} onChange={(e) => setName(e.target.value)} />
            <Button size="sm" variant="primary" type="submit" disabled={!name.trim()}>Rename</Button>
          </form>
        </>}
        {sub === 'template' && <>
          <PopoverHeader title="Save as Template" onBack={back} />
          <div className="confirm-pop"><SaveTemplateForm key={doc.id} sessionId={sessionId} doc={doc} onDone={close} /></div>
        </>}
        {sub === 'palette' && <>
          <PopoverHeader title="Color palette" onBack={back} />
          <div className="confirm-pop">
            <div className="swatch-grid">{colors.map((c) => <span key={c} className="swatch" style={{ background: c }} aria-label={c} data-tip={c} />)}</div>
            <form className="subject-new" onSubmit={(e) => { e.preventDefault(); if (savePalette(pname, colors)) { toast('Palette saved.', 'success'); close(); } }}>
              <input aria-label="Palette name" placeholder="Palette name" value={pname} onChange={(e) => setPname(e.target.value)} />
              <Button size="sm" variant="primary" type="submit" disabled={!pname.trim()}>Save palette</Button>
            </form>
          </div>
        </>}
        {sub === 'delete' && <div className="confirm-pop">
          <p>{`Delete "${doc.name}"? Its layers and pixels are removed.`}</p>
          <div className="confirm-pop-actions">
            <Button size="sm" variant="ghost" onClick={back}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={() => run(() => deleteDoc(sessionId, doc.id))}>Delete</Button>
          </div>
        </div>}
      </Popover>
    </div>
  );
}
