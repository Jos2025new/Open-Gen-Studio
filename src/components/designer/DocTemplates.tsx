import { useState } from 'react';
import { newDocFromTemplate, saveDocAsTemplate, templatesOf } from '../../engine/libraryTemplate';
import type { DesignDoc } from '../../engine/types';
import { toast, useStore } from '../../store/store';
import { LayoutTemplate } from '../ui/icons';
import { TemplateMenuThumb } from '../gallery/EntryThumb';
import { Button, MenuItem } from '../ui/primitives';

/** Document ▾ → Save as Template…: a name, then the Library save path (engine/libraryTemplate.ts). */
export function SaveTemplateForm({ sessionId, doc, onDone }: { sessionId: string; doc: DesignDoc; onDone: () => void }) {
  const [name, setName] = useState(doc.name);
  const [busy, setBusy] = useState(false);
  const clean = name.trim();
  const run = async () => {
    if (busy || !clean) return;
    setBusy(true);
    try { await saveDocAsTemplate(sessionId, doc.id, clean); toast(`Saved template "${clean}".`, 'success'); onDone(); }
    catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  return <form className="subject-new" onSubmit={(e) => { e.preventDefault(); void run(); }}>
    <input autoFocus aria-label="Template name" placeholder="Template name" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
    <Button size="sm" variant="primary" type="submit" loading={busy} disabled={busy || !clean}>Save template</Button>
  </form>;
}

/** New ▸ From template: a new document copied from each saved template. */
export function TemplateItems({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const templates = templatesOf(useStore((s) => s.library));
  const [busy, setBusy] = useState(false);
  if (!templates.length) return null;
  const open = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try { await newDocFromTemplate(sessionId, id); onDone(); }
    catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  return <>
    <div className="menu-sep-label">From template</div>
    {templates.map((t) => <MenuItem key={t.id} icon={LayoutTemplate} label={t.name} right={<TemplateMenuThumb item={t} guides={false} />} disabled={busy} onClick={() => void open(t.id)} />)}
  </>;
}
