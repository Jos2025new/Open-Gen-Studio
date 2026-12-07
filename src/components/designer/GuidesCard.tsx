import { useState } from 'react';
import { ChevronRight, Ruler } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { clearGuides, guidesAroundPage, placeGuide, type GuideAxis } from '../../engine/design/guides';
import { snapOptsFor } from '../../engine/design/snap';
import { paintModeOf } from '../../engine/design/paintMode';
import { hasCameraTransform } from '../../engine/design/viewCoordinates';
import { setUi, useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { InlineChoice, InlineToggle } from './InlineControls';
import { useStageView } from './stageViewBus';

let pendingGuidesFocus = false;

/** Focuses Transform & Page in the inspector and scrolls to/expands Guides & rulers (handles cold mounts too). */
export function focusGuidesInPanel() {
  pendingGuidesFocus = true;
  window.dispatchEvent(new CustomEvent('ogs:panel-focus-module', { detail: 'transform' }));
  window.dispatchEvent(new Event('ogs:designer-focus-guides'));
}

export function consumePendingGuidesFocus(): boolean {
  if (!pendingGuidesFocus) return false;
  pendingGuidesFocus = false;
  return true;
}

function GuidesToggleList({ doc }: { doc: DesignDoc }) {
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const show = useStore((s) => s.ui.showGuides ?? true);
  const lock = useStore((s) => s.ui.lockGuides ?? false);
  const byMode = useStore((s) => s.ui.snapByMode);
  const snap = snapOptsFor(doc, byMode);
  // Same per-mode snap setting as the Snap menu; turning guides on also turns general Snap on, since it does nothing otherwise.
  const setSnapGuides = (on: boolean) => setUi({ snapByMode: { ...byMode, [paintModeOf(doc)]: { ...snap, guides: on, ...(on ? { on: true } : {}) } } });
  return (
    <>
      <InlineToggle label="Show rulers" tip="Shift+R" checked={rulers} onChange={(v) => setUi({ rulers: v })} />
      <InlineToggle label="Show guides" checked={show} onChange={(v) => setUi({ showGuides: v })} />
      <InlineToggle label="Lock guides" tip="Edit cannot move or remove locked guides" checked={lock} onChange={(v) => setUi({ lockGuides: v })} />
      <InlineToggle label="Snap to guides" checked={snap.on && snap.guides !== false} onChange={setSnapGuides} />
    </>
  );
}

/** Dedicated TopBar trigger & popover for Guides & rulers view preferences and quick page-guide actions. */
export function GuidesMenuButton({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const pop = usePopover();
  const snap = useStageView();
  const rulers = useStore((s) => s.ui.rulers ?? false);
  const view = snap.docId === doc.id ? snap.view : { zoom: 1, x: 0, y: 0 };
  const cameraActive = hasCameraTransform(view);
  const count = (doc.guides?.x.length ?? 0) + (doc.guides?.y.length ?? 0);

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

/** Layout → Guides: what shows (rulers, guides), whether Edit can move them, snapping, and exact guides by position. */
export function GuidesCard({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const [axis, setAxis] = useState<GuideAxis>('x');
  const [unit, setUnit] = useState<'px' | '%'>('px');
  const [pos, setPos] = useState(0);
  const count = (doc.guides?.x.length ?? 0) + (doc.guides?.y.length ?? 0);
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
    </div>
  </div>;
}
