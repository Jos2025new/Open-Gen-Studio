import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { GalleryVerticalEnd } from '../ui/icons';
import { announceSidePopup, ToolDock, useSidePopup } from './ToolDock';
import { ToolSettings } from './ToolSettings';
import { DocumentChoices } from './DocumentPicker';
import { setComposer, toast, useStore } from '../../store/store';
import { IconButton } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ComposerOptions } from '../composer/ComposerOptions';
import { CornerButtons, DesignerCorner } from '../node/NodeSide';
import { PHOTO_TOOLS } from './DesignerPersonaBar';

/**
 * The prompt dock leaves two slots: the bar takes the toolbox (Designs, Create and Conversation, the tools, the canvas view)
 * and `options` sits directly above it, where ToolDock puts the active tool's options. ToolPalette and ToolDock fill them through portals.
 */
const useDockSlot = create<{ bar: HTMLElement | null; options: HTMLElement | null }>(() => ({ bar: null, options: null }));
const setBarSlot = (el: HTMLElement | null) => useDockSlot.setState({ bar: el });
const setOptionsSlot = (el: HTMLElement | null) => useDockSlot.setState({ options: el });
export function DockSlot({ at }: { at: 'bar' | 'options' }) {
  return at === 'bar' ? <div className="designer-dock-bar" ref={setBarSlot} /> : <div className="designer-dock-options tool-dock" ref={setOptionsSlot} />;
}

/** First button of the toolbox: the session's designs as a popup beside it (right of the side toolbox, left when docked on the right, above the bar); the picker in the corner is hidden then. */
function DesignsButton({ sessionId, active, up = false, side = 'left' }: { sessionId: string; active: ComponentProps<typeof ToolSettings>['doc']; up?: boolean; side?: 'left' | 'right' }) {
  const pop = usePopover();
  useSidePopup('designs', pop.close);
  const docs = useStore((s) => s.sessions[sessionId]?.docs) ?? [active];
  return <>
    <IconButton ref={pop.ref} icon={GalleryVerticalEnd} label={`Designs · ${active.name}`} size="md" aria-haspopup="listbox" aria-expanded={pop.open} active={pop.open} onClick={() => { if (!pop.open) announceSidePopup('designs'); pop.toggle(); }} />
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} placement={up ? 'top-start' : side === 'right' ? 'left-start' : 'right-start'} align="start" width={212} label="Designs" className={up ? 'designs-pop is-up' : 'designs-pop'}>
      <DocumentChoices sessionId={sessionId} docs={docs} active={active} />
    </Popover>
  </>;
}

/**
 * The toolbox: one row in the bar of the prompt dock, with the designs, Create and Conversation before the tools (as in Nodes)
 * and the canvas view (zoom, fit) after them; the popups open above the bar and the active tool's options sit directly above it.
 * Where the prompt box takes the bar (Conversation, a kind in Create), the same pieces stand upright at the side, so choosing a tool
 * there brings the bar back.
 */
export type ToolbarPlace = 'bottom' | 'left' | 'right';
const TOOLBAR_PLACE_KEY = 'ogs:designer-toolbar-place';
const TOOLBAR_PLACE_EVENT = 'ogs:designer-toolbar-place-change';

export function readDesignerToolbarPlace(): ToolbarPlace {
  try {
    const raw = localStorage.getItem(TOOLBAR_PLACE_KEY);
    if (raw === 'left' || raw === 'right' || raw === 'bottom') return raw;
  } catch { /* ignore */ }
  return 'bottom';
}

export function setDesignerToolbarPlace(next: ToolbarPlace) {
  try { localStorage.setItem(TOOLBAR_PLACE_KEY, next); } catch { /* ignore */ }
  window.dispatchEvent(new Event(TOOLBAR_PLACE_EVENT));
}

export function cycleDesignerToolbarPlace(): ToolbarPlace {
  const cur = readDesignerToolbarPlace();
  const next: ToolbarPlace = cur === 'bottom' ? 'left' : cur === 'left' ? 'right' : 'bottom';
  setDesignerToolbarPlace(next);
  return next;
}

export function useDesignerToolbarPlace(): ToolbarPlace {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(TOOLBAR_PLACE_EVENT, cb);
      window.addEventListener('storage', cb);
      return () => {
        window.removeEventListener(TOOLBAR_PLACE_EVENT, cb);
        window.removeEventListener('storage', cb);
      };
    },
    readDesignerToolbarPlace,
    () => 'bottom',
  );
}

export function toolbarPlaceLabel(place: ToolbarPlace): string {
  return place === 'bottom' ? 'Bottom' : place === 'left' ? 'Left' : 'Right';
}

export function ToolPalette({ history, view, ...settings }: ComponentProps<typeof ToolSettings> & { history?: ReactNode; view: ReactNode }) {
  const toolbarPlace = useDesignerToolbarPlace();
  const dockMode = useStore((s) => s.ui.designerDock) ?? 'tools';
  const persona = useStore((s) => s.ui.designerPersona ?? 'design');
  const personaTools = persona === 'photo' ? PHOTO_TOOLS : undefined;
  const docked = toolbarPlace === 'bottom' && dockMode === 'tools';
  const slot = useDockSlot();
  const viewBar = <div className="designer-view" role="toolbar" aria-label="Canvas view" aria-orientation={docked ? 'horizontal' : 'vertical'}>
    {history ? <div className="view-history">{history}</div> : null}
    {view}
  </div>;
  if (docked) return slot.bar && slot.options ? createPortal(<>
    <div className="designer-dock-start">
      <DesignsButton sessionId={settings.sessionId} active={settings.doc} up />
      <CornerButtons sessionId={settings.sessionId} space="designer" />
      <span className="tool-dock-separator" aria-hidden="true" />
      <DesignerCorner sessionId={settings.sessionId} />
    </div>
    <div className="designer-palette is-docked">
      <ToolDock sessionId={settings.sessionId} doc={settings.doc} selectedCurve={settings.selectedCurve} tools={personaTools} designer optionsSlot={slot.options} />
    </div>
    <div className="designer-dock-end"><span className="tool-dock-separator" aria-hidden="true" />{viewBar}</div>
  </>, slot.bar) : null;
  const side = toolbarPlace === 'right' ? 'right' : 'left';
  const sideClass = `designer-side${side === 'right' ? ' is-side-right' : ''}${toolbarPlace !== 'bottom' ? ' is-pinned-side' : ''}`;
  const attachAsset = (id: string) => {
    const st = useStore.getState();
    const kind = st.assets[id]?.kind;
    const mode = st.composer.mode;
    const slots = mode === 'agent' ? undefined : st.catalog.schemas[st.composer[mode].modelRef]?.slots;
    const takesAudio = mode === 'agent' || Boolean(slots?.audio || slots?.refAudios);
    if (mode !== 'agent' && kind === 'video' && !slots?.clips) {
      toast('This model takes no reference videos. Extract a frame to use one as an image.', 'error');
      return;
    }
    if (!takesAudio && kind === 'audio') {
      toast('This model takes no audio.', 'error');
      return;
    }
    setComposer((c) => ({ attachments: c.attachments.includes(id) ? c.attachments : [...c.attachments, id] }));
  };
  return <div className={sideClass}>
    <DesignsButton sessionId={settings.sessionId} active={settings.doc} side={side} />
    <CornerButtons sessionId={settings.sessionId} space="designer" />
    <span className="tool-dock-separator" aria-hidden="true" />
    <div className="designer-palette is-side">
      <ToolDock sessionId={settings.sessionId} doc={settings.doc} selectedCurve={settings.selectedCurve} tools={personaTools} vertical side={side} />
    </div>
    {viewBar}
    <DesignerCorner sessionId={settings.sessionId} toolbarPlace={toolbarPlace} />
    <ComposerOptions
      label="Attach images"
      disabled={false}
      placement={side === 'right' ? 'left-start' : 'right-start'}
      onAdd={() => window.dispatchEvent(new Event('ogs:attach'))}
      onAsset={attachAsset}
    />
  </div>;
}
