import { useState } from 'react';
import { ChevronRight } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { clearGuides, guideCount, guidesAroundPage, placeGuide, useGuidesLockTip, type GuideAxis } from '../../engine/design/guides';
import { addLayoutGrid, applyGuideColor, DEFAULT_GUIDE_COLOR, removeLayoutGrid, setDocGrid } from '../../engine/design/layoutGrid';
import { mutateDoc } from '../../engine/design/docActions';
import { TemplateMenuThumb } from '../gallery/EntryThumb';
import { applyGuideSet, guideSetsOf, removeGuideSet, saveGuideSet } from '../../engine/design/guideTemplates';
import { clampGrid, GRID_MAX, GRID_MIN } from '../../engine/design/snap';
import { snapOptsFor } from '../../engine/design/snap';
import { paintModeOf } from '../../engine/design/paintMode';
import { hasCameraTransform } from '../../engine/design/viewCoordinates';
import { setUi, toast, useStore } from '../../store/store';
import { MenuConfirm } from '../ui/PanelControls';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { InlineChoice, InlineColor, InlineToggle } from './InlineControls';
import { requestInspectorFocus } from './inspectorBus';
import { DEFAULT_GRID } from './drawGuides';
import { useStageViewSelector } from './stageViewBus';

/** Focuses Transform & Page in the inspector and scrolls to/expands Guides & rulers (handles cold mounts too). */
export function focusGuidesInPanel() {
  requestInspectorFocus('transform', { mode: 'focus', section: 'guides' });
}

function GuidesToggleList({ doc }: { doc: DesignDoc }) {
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const show = useStore((s) => s.ui.showGuides ?? true);
  const lock = useStore((s) => s.ui.lockGuides ?? false);
  const byMode = useStore((s) => s.ui.snapByMode);
  const snap = snapOptsFor(doc, byMode);
  // Same per-mode snap setting as the Snap menu; turning guides on also turns general Snap on, since it does nothing otherwise.
  const setSnapGuides = (on: boolean) => setUi({ snapByMode: { ...byMode, [paintModeOf(doc)]: { ...snap, guides: on, ...(on ? { on: true } : {}) } } });
  const showGrid = useStore((s) => s.ui.showGrid ?? false);
  const gridSize = useStore((s) => s.ui.gridSize ?? DEFAULT_GRID);
  const mode = paintModeOf(doc);
  const patchSnap = (patch: Partial<typeof snap>) => setUi({ snapByMode: { ...byMode, [mode]: { ...snap, ...patch } } });
  // Turning grid snapping on also turns general Snap on; the spacing in force is saved with the switch.
  const savedGrid = useStore((s) => s.ui.snapGrid);
  const setSnapGrid = (on: boolean) => { patchSnap({ grid: on ? gridSize : 0, ...(on ? { on: true } : {}) }); setUi({ snapGrid: { ...savedGrid, [mode]: on } }); };
  const setGridSize = (v: number) => { const g = clampGrid(v); setUi({ gridSize: g }); if (snap.grid) patchSnap({ grid: g }); };
  return (
    <>
      <InlineToggle label="Show rulers" tip="Shift+R" checked={rulers} onChange={(v) => setUi({ rulers: v })} />
      <InlineToggle label="Show guides" checked={show} onChange={(v) => setUi({ showGuides: v })} />
      <InlineToggle label="Lock guides" tip="Edit cannot move or remove locked guides" checked={lock} onChange={(v) => setUi({ lockGuides: v })} />
      <InlineToggle label="Snap to guides" checked={snap.on && snap.guides !== false} onChange={setSnapGuides} />
      <InlineToggle label="Show grid" checked={showGrid} onChange={(v) => setUi({ showGrid: v })} />
      <div className="canvas-size-dims">
        <label>Grid spacing (px)<input type="number" min={GRID_MIN} max={GRID_MAX} aria-label="Grid spacing" value={gridSize} onChange={(e) => setGridSize(+e.target.value)} /></label>
      </div>
      <InlineToggle label="Snap to grid" checked={snap.on && Boolean(snap.grid)} onChange={setSnapGrid} />
    </>
  );
}

/** Dedicated TopBar trigger & popover for Guides & rulers view preferences and quick page-guide actions. */
export function GuidesMenuButton({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const pop = usePopover();
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const cameraActive = useStageViewSelector((snap) => snap.docId === doc.id && hasCameraTransform(snap.view));
  const count = guideCount(doc), lockTip = useGuidesLockTip();

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`topbar-guides-btn${pop.open ? ' is-open' : ''}${rulers && !cameraActive ? ' is-active' : ''}`}
        aria-label="Guides & rulers"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        title="Guides & rulers (Shift+R)"
        onClick={pop.toggle}
      >
        <svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
          <line x1="8" y1="3" x2="8" y2="21" />
          <line x1="16" y1="3" x2="16" y2="21" />
          <line x1="3" y1="8" x2="21" y2="8" />
          <line x1="3" y1="16" x2="21" y2="16" />
        </svg>
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="bottom-start"
        align="end"
        edge="slide"
        width={264}
        label="Guides & rulers"
      >
        <PopoverHeader
          title="Guides & rulers"
          sub={count ? `${count} ${count === 1 ? 'guide' : 'guides'}` : undefined}
        />
        <div className="guides-pop-body">
          <GuidesToggleList doc={doc} />
          {cameraActive && (
            <p className="field-hint">Rulers are hidden while the view is rotated or flipped.</p>
          )}
          <hr className="guides-pop-sep" />
          <div className="guides-pop-actions">
            <Button size="sm" variant="ghost" onClick={() => guidesAroundPage(sessionId, doc.id)}>
              Guides around page
            </Button>
            <Button size="sm" variant="ghost" disabled={!count || !!lockTip} data-tip={lockTip} onClick={() => clearGuides(sessionId, doc.id)}>
              Clear all
            </Button>
          </div>
          <hr className="guides-pop-sep" />
          <button
            type="button"
            className="guides-pop-more"
            onClick={() => {
              pop.close();
              focusGuidesInPanel();
            }}
          >
            <span>Place exact guides in panel…</span>
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>
      </Popover>
    </>
  );
}

/** The name field and Save button that store the document's guides as a template (the card and the ruler menu use it). */
export function GuideTemplateForm({ sessionId, doc, className, label, saveLabel, onSaved, onCancel }: { sessionId: string; doc: DesignDoc; className: string; label?: string; saveLabel: string; onSaved: () => void; onCancel?: () => void }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy || !guideCount(doc) || !name.trim()) return;
    setBusy(true);
    try { if (await saveGuideSet(sessionId, doc, name)) { setName(''); onSaved(); } } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  };
  const input = <input autoFocus={!!onCancel} aria-label="Guide template name" placeholder={label ? 'Name' : 'Template name'} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} />;
  const saveButton = (primary: boolean) => <Button size="sm" variant={primary ? 'primary' : 'ghost'} disabled={busy || !guideCount(doc) || !name.trim()} onClick={() => void save()}>{saveLabel}</Button>;
  return <div className={className}>
    {label ? <label>{label}{input}</label> : input}
    {onCancel ? <div className="confirm-pop-actions">{saveButton(true)}<Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div> : saveButton(false)}
  </div>;
}

/** Guide templates (Library entries, see the Library's Templates filter): save this document's guides under a name, and apply a saved one to it. */
function GuideTemplates({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const sets = guideSetsOf(useStore((s) => s.library)), [asking, setAsking] = useState<string | null>(null), lockTip = useGuidesLockTip();
  const fail = (err: unknown) => toast((err as Error).message, 'error');
  return <>
    <GuideTemplateForm sessionId={sessionId} doc={doc} className="canvas-size-dims" label="Template" saveLabel="Save guides as template" onSaved={() => undefined} />
    {sets.map((s) => asking === s.id
      ? <MenuConfirm key={s.id} text={`Remove guide template "${s.name}" from the Library?`} action="Remove" onCancel={() => setAsking(null)} onConfirm={() => { setAsking(null); void removeGuideSet(s.id).catch(fail); }} />
      : <div key={s.id} className="confirm-pop-actions">
        <Button size="sm" variant="secondary" disabled={!!lockTip} data-tip={lockTip ?? s.description} onClick={() => void applyGuideSet(sessionId, doc.id, s.id).catch(fail)}>{s.name}</Button>
        <TemplateMenuThumb item={s} guides />
        <Button size="sm" variant="ghost" aria-label={`Delete guide template ${s.name}`} onClick={() => setAsking(s.id)}>Delete</Button>
      </div>)}
  </>;
}

/** Layout → Guides: what shows (rulers, guides), whether Edit can move them, snapping, and exact guides by position. */
export function GuidesCard({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const [axis, setAxis] = useState<GuideAxis>('x');
  const [unit, setUnit] = useState<'px' | '%'>('px');
  const [pos, setPos] = useState(0);
  const count = guideCount(doc), lockTip = useGuidesLockTip();
  const add = () => {
    const span = axis === 'x' ? doc.width : doc.height;
    placeGuide(sessionId, doc.id, axis, unit === '%' ? (pos / 100) * span : pos);
  };
  return <div className="guides-card">
    <div className="guides-col">
      <GuidesToggleList doc={doc} />
    </div>
    <div className="guides-col">
      <InlineChoice<GuideAxis> label="Orientation" value={axis} options={[{ value: 'x', label: 'Vertical' }, { value: 'y', label: 'Horizontal' }]} onChange={setAxis} />
      <div className="canvas-size-dims">
        <label>Position<input type="number" aria-label="Guide position" value={pos} onChange={(e) => setPos(+e.target.value)} /></label>
        <InlineChoice<'px' | '%'> label="Unit" value={unit} options={[{ value: 'px', label: 'px' }, { value: '%', label: '%' }]} onChange={setUnit} />
      </div>
      <div className="confirm-pop-actions">
        <Button size="sm" variant="primary" onClick={add}>Add</Button>
        <Button size="sm" variant="ghost" onClick={() => guidesAroundPage(sessionId, doc.id)}>Guides around page</Button>
        <Button size="sm" variant="ghost" disabled={!count || !!lockTip} data-tip={lockTip} onClick={() => clearGuides(sessionId, doc.id)}>Clear all guides</Button>
      </div>
      <div className="canvas-size-dims">
        <InlineColor
          label="Guide color"
          value={doc.guides?.color || DEFAULT_GUIDE_COLOR}
          opaque
          onChange={(c) => { if (!applyGuideColor(sessionId, doc.id, c) && lockTip) toast(lockTip, 'info'); }}
        />
        <label>
          Doc grid (px)
          <input
            type="number"
            min={GRID_MIN}
            max={GRID_MAX}
            aria-label="Document grid size"
            value={doc.grid?.size ?? DEFAULT_GRID}
            onChange={(e) => mutateDoc(sessionId, doc.id, (d) => setDocGrid(d, { visible: true, size: clampGrid(+e.target.value) }))}
          />
        </label>
      </div>
      <div className="confirm-pop-actions">
        <Button size="sm" variant="ghost" onClick={() => mutateDoc(sessionId, doc.id, (d) => addLayoutGrid(d, { kind: 'columns', count: 12, gutter: 16, margin: 32 }).doc)}>+ Columns (12)</Button>
        <Button size="sm" variant="ghost" onClick={() => mutateDoc(sessionId, doc.id, (d) => addLayoutGrid(d, { kind: 'rows', count: 6, gutter: 16, margin: 32 }).doc)}>+ Rows (6)</Button>
        {doc.grid && <Button size="sm" variant="ghost" onClick={() => mutateDoc(sessionId, doc.id, (d) => ({ ...d, grid: undefined }))}>Reset doc grid</Button>}
      </div>
      {(doc.layoutGrids ?? []).map((g) => (
        <div key={g.id} className="confirm-pop-actions" style={{ fontSize: '0.75rem', alignItems: 'center' }}>
          <span>{`${g.kind === 'columns' ? 'Columns' : 'Rows'}: ${g.count} · gap ${g.gutter} · margin ${g.margin}`}</span>
          <Button size="sm" variant="ghost" aria-label={`Remove ${g.kind} grid`} onClick={() => mutateDoc(sessionId, doc.id, (d) => removeLayoutGrid(d, g.id))}>Remove</Button>
        </div>
      ))}
      <GuideTemplates sessionId={sessionId} doc={doc} />
    </div>
  </div>;
}
