import { useState } from 'react';
import { ChevronRight, Ruler } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { applyGuideSet, clearGuides, guideCount, guidesAroundPage, placeGuide, removeGuideSet, saveGuideSet, type GuideAxis } from '../../engine/design/guides';
import { clampGrid, GRID_MAX, GRID_MIN } from '../../engine/design/snap';
import { snapOptsFor } from '../../engine/design/snap';
import { paintModeOf } from '../../engine/design/paintMode';
import { hasCameraTransform } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { InlineChoice, InlineToggle } from './InlineControls';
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
  const setSnapGrid = (on: boolean) => patchSnap({ grid: on ? gridSize : 0, ...(on ? { on: true } : {}) });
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
  const count = guideCount(doc);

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
        <Ruler size={15} aria-hidden="true" />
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
            <Button size="sm" variant="ghost" disabled={!count} onClick={() => clearGuides(sessionId, doc.id)}>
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
export function GuideTemplateForm({ doc, className, label, saveLabel, onSaved, onCancel }: { doc: DesignDoc; className: string; label?: string; saveLabel: string; onSaved: () => void; onCancel?: () => void }) {
  const [name, setName] = useState('');
  const save = () => { if (guideCount(doc) && saveGuideSet(doc, name)) { setName(''); onSaved(); } };
  const input = <input autoFocus={!!onCancel} aria-label="Guide template name" placeholder={label ? 'Name' : 'Template name'} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />;
  const saveButton = (primary: boolean) => <Button size="sm" variant={primary ? 'primary' : 'ghost'} disabled={!guideCount(doc) || !name.trim()} onClick={save}>{saveLabel}</Button>;
  return <div className={className}>
    {label ? <label>{label}{input}</label> : input}
    {onCancel ? <div className="confirm-pop-actions">{saveButton(true)}<Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div> : saveButton(false)}
  </div>;
}

/** Guide templates: save this document's guides under a name, and apply a saved set to it. */
function GuideTemplates({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const sets = useStore((s) => s.ui.guideSets) ?? [];
  return <>
    <GuideTemplateForm doc={doc} className="canvas-size-dims" label="Template" saveLabel="Save guides as template" onSaved={() => undefined} />
    {sets.map((s) => <div key={s.name} className="confirm-pop-actions">
      <Button size="sm" variant="secondary" onClick={() => applyGuideSet(sessionId, doc.id, s.name)}>{`${s.name} (${s.x.length + s.y.length})`}</Button>
      <Button size="sm" variant="ghost" aria-label={`Delete guide template ${s.name}`} onClick={() => removeGuideSet(s.name)}>Delete</Button>
    </div>)}
  </>;
}

/** Layout → Guides: what shows (rulers, guides), whether Edit can move them, snapping, and exact guides by position. */
export function GuidesCard({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const [axis, setAxis] = useState<GuideAxis>('x');
  const [unit, setUnit] = useState<'px' | '%'>('px');
  const [pos, setPos] = useState(0);
  const count = guideCount(doc);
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
        <Button size="sm" variant="ghost" disabled={!count} onClick={() => clearGuides(sessionId, doc.id)}>Clear all guides</Button>
      </div>
      <GuideTemplates sessionId={sessionId} doc={doc} />
    </div>
  </div>;
}
