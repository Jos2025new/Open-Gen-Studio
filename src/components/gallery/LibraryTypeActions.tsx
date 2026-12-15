import { useState } from 'react';
import type { DesignDoc, Subject } from '../../engine/types';
import { setUi, toast } from '../../store/store';
import { applyPaletteToDocument, userPalettes } from '../../engine/design/palettes';
import { applyGuideSet } from '../../engine/design/guideTemplates';
import { newDocFromTemplate } from '../../engine/libraryTemplate';
import { PaletteDraft } from '../designer/PalettePanel';
import { MenuItem } from '../ui/PanelControls';
import { FilePlus2, Grid3x3, Palette, Pencil } from '../ui/icons';

/*
 * The Library card menu's actions of a palette or a template (KitMenuBody in GalleryPanel.tsx shows them first): the same
 * engine calls as the Designer's Color panel, «New ▸ From template» and the Guides card. Delete stays the card's «Remove».
 */
export function LibraryTypeActions({ item, sessionId, doc, close, run }: { item: Subject; sessionId: string; /** The design on screen in the Designer, if any. */ doc?: DesignDoc; close: () => void; run: (fn: () => Promise<unknown>, ok?: string) => void }) {
  const [editing, setEditing] = useState(false);
  const noDoc = doc ? undefined : 'Open a design in the Designer';
  if (item.palette) {
    const p = userPalettes().find((x) => x.id === item.id);
    if (!p) return null;
    if (editing) return <div className="confirm-pop"><PaletteDraft colors={p.colors} initialName={p.name} editId={p.id} onSaved={() => { toast('Palette saved.', 'success'); close(); }} /></div>;
    return <>
      <MenuItem icon={Palette} disabled={!doc} onClick={() => { const n = applyPaletteToDocument(sessionId, doc!.id, p.colors); toast(n ? 'Palette applied.' : 'Nothing to recolor.', n ? 'success' : 'info'); close(); }}>{noDoc ? `Apply to document · ${noDoc}` : 'Apply to document'}</MenuItem>
      <MenuItem icon={Pencil} onClick={() => setEditing(true)}>Edit</MenuItem>
    </>;
  }
  if (item.template === 'guides') return <MenuItem icon={Grid3x3} disabled={!doc} onClick={() => run(async () => { if (!(await applyGuideSet(sessionId, doc!.id, item.id))) throw new Error('Guides are locked or the template is empty.'); }, 'Guides applied.')}>{noDoc ? `Apply to document · ${noDoc}` : 'Apply to document'}</MenuItem>;
  if (item.template) return <MenuItem icon={FilePlus2} onClick={() => run(async () => { await newDocFromTemplate(sessionId, item.id); setUi({ workspace: 'designer', home: false, space: undefined, omni: false, panel: null }); })}>New from template</MenuItem>;
  return null;
}
