import { setUi, useStore } from '../../store/store';
import { isTraceKey } from './TraceControl';
import { isPaletteKey } from './commandPaletteModel';

/**
 * While Home or a Space covers the workspace, the workspace stays mounted (drafts survive) but must not
 * react to the keyboard. Registered once at startup, before any component, so as the first
 * window capture listener it can stop the workspace's own window listeners.
 * Keys aimed at Home itself, a popover, the lightbox or the sketch editor still pass.
 */
export function installHomeKeyGuard(): void {
  const covered = () => { const ui = useStore.getState().ui; return (ui.home || ui.space) && !ui.lightbox && !ui.textView && !ui.sketch; };
  const OWN = '.popover, .lightbox, .sketch-editor, .side-panel, [role="dialog"]';
  const target = (e: Event) => (e.target instanceof Element ? e.target : null);
  window.addEventListener('keydown', (e) => {
    if (!covered() || isPaletteKey(e) || target(e)?.closest(`.home, .space, ${OWN}`)) return;
    e.stopImmediatePropagation();
  }, true);
  // Keys aimed at Home or a Space still bubble on, where the hidden canvas listens: ReactFlow on document (Delete would
  // remove selected nodes), the others on window (Ctrl+Z after clicking "More" would undo in the Designer). Registered
  // first on document, this one cuts both, even inside Home's embedded Sessions and Library. Only the trace key and
  // Escape while a side panel is open go on: their window listeners are meant to work from here too.
  const bubble = (e: KeyboardEvent) => {
    if (!covered() || isPaletteKey(e) || !target(e)?.closest('.home, .space')) return;
    if (isTraceKey(e) || (e.key === 'Escape' && (useStore.getState().ui.panel || document.querySelector('.popover')))) return;
    e.stopImmediatePropagation();
  };
  document.addEventListener('keydown', bubble);
  document.addEventListener('keyup', bubble);
}

/** Reaching a workspace or a session by any route, or anything asking for the composer, leaves Home. */
export function installHomeAutoClose(): () => void {
  const navKey = (s: ReturnType<typeof useStore.getState>) => `${s.ui.workspace}|${s.activeSessionId}`;
  let lastNav = navKey(useStore.getState());
  let lastFocus = useStore.getState().ui.focusComposer;
  let spaceWas = useStore.getState().ui.space;
  let hydrated = false;
  return useStore.subscribe((s) => {
    const nav = navKey(s);
    const focus = s.ui.focusComposer;
    // Hydration replaces the session and would close what was restored: take the restored state as the reference.
    if (!s.hydrated || !hydrated) {
      hydrated = s.hydrated;
      lastNav = nav;
      lastFocus = focus;
      spaceWas = s.ui.space;
      return;
    }
    const spaceBefore = spaceWas;
    spaceWas = s.ui.space;
    const navChanged = nav !== lastNav;
    const focusChanged = focus !== lastFocus;
    if (!navChanged && !focusChanged) return;
    lastNav = nav;
    lastFocus = focus;
    if (s.ui.home) setUi({ home: false });
    // Create owns its own prompt + references bound to `composer`, so focusComposer keeps Create open.
    if (s.ui.space && spaceBefore === s.ui.space && (navChanged || s.ui.space !== 'create')) {
      setUi({ space: undefined });
    }
  });
}
