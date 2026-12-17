import { createContext, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Library, X } from '../ui/icons';
import { usePref } from '../ui/hooks';
import { IconButton } from '../ui/primitives';
import { setUi, useStore } from '../../store/store';
import { useViewportTier } from '../../lib/breakpoints';
import { PanelCompact } from '../shell/panelEmbed';
import { TopbarActions } from '../shell/TopBar';
import { GalleryPanel } from '../gallery/GalleryPanel';
import { CREATE, TOOLS_MAIN, openCreate, openLibrary } from '../shell/navModel';

// The panel can go from narrow to most of the window; the board always keeps BOARD_MIN px.
const MIN = 260, BOARD_MIN = 320;
const maxFor = (frame: number) => Math.max(MIN, frame - BOARD_MIN);

type SpaceSheet = 'generations' | 'library' | null;
const SpaceSheetContext = createContext<{ sheet: SpaceSheet; setSheet: (s: SpaceSheet) => void }>({
  sheet: null,
  setSheet: () => {},
});

/** The Space layout shared by Create and Tools: panel | draggable divider | board. The width is one UI preference. */
export function SpaceFrame({ label, panel, board }: { label: string; panel: ReactNode; board: ReactNode }) {
  const [saved, save] = usePref('ogs:space-panel-w', 400);
  const [drag, setDrag] = useState<number | null>(null);
  const [sheet, setSheet] = useState<SpaceSheet>(null);
  const space = useStore((s) => s.ui.space);
  const narrow = useViewportTier() === 'mobile';
  const root = useRef<HTMLDivElement>(null);
  const MAX = maxFor(root.current?.getBoundingClientRect().width ?? window.innerWidth);
  const clamp = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n)));
  const width = clamp(drag ?? saved);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag == null) return;
    setDrag(clamp(e.clientX - (root.current?.getBoundingClientRect().left ?? 0)));
  };
  const end = () => { if (drag != null) { save(drag); setDrag(null); } };

  useEffect(() => { setSheet(null); }, [space]);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  return (
    <SpaceSheetContext.Provider value={{ sheet, setSheet }}>
      <div ref={root} className="space" role="region" aria-label={label} style={{ ['--space-w' as string]: `${width}px` }}>
        {panel}
        <div className={`space-divider ${drag != null ? 'is-dragging' : ''}`} role="separator" aria-orientation="vertical" aria-label="Resize panel" aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={MAX} tabIndex={0}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(width); }} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); save(clamp(width + (e.key === 'ArrowRight' ? 16 : -16))); } }} />
        {board}
        {narrow && sheet !== null ? createPortal(
          <div className="space-mobile-sheet-backdrop" onClick={() => setSheet(null)}>
            <div className="space-mobile-sheet" role="dialog" aria-label={sheet === 'generations' ? 'Generations' : 'Library'} onClick={(e) => e.stopPropagation()}>
              <div className="space-mobile-sheet-handle" aria-hidden="true" />
              <div className="space-mobile-sheet-head">
                {sheet === 'generations' ? <span className="space-mobile-sheet-title">Generations</span> : null}
                {sheet === 'library' ? (
                  <button type="button" className="space-mobile-sheet-open" onClick={() => { setSheet(null); openLibrary(); }}>Open full</button>
                ) : null}
                <IconButton icon={X} label="Close" size="sm" onClick={() => setSheet(null)} />
              </div>
              <div className="space-mobile-sheet-body">
                {sheet === 'generations' ? board : <PanelCompact.Provider value><GalleryPanel /></PanelCompact.Provider>}
              </div>
            </div>
          </div>,
          document.body,
        ) : null}
      </div>
    </SpaceSheetContext.Provider>
  );
}

/** Space name, mobile Create/Tools switcher, mobile Generations pill + Library sheet trigger. */
export function SpaceHead({ title }: { title: string }) {
  const space = useStore((s) => s.ui.space);
  const mode = useStore((s) => s.composer.mode);
  const toolOp = useStore((s) => s.ui.toolOp);
  const running = useStore((s) => Object.values(s.generations).filter((g) => g.status === 'running' || g.status === 'queued').length);
  const narrow = useViewportTier() === 'mobile';
  const { sheet, setSheet } = useContext(SpaceSheetContext);
  const toCreate = () => {
    if (space === 'create') return;
    if (mode === 'agent') openCreate(CREATE[0]);
    else setUi({ workspace: 'chat', home: false, space: 'create', panel: null });
  };
  const toTools = () => {
    if (space === 'tools') return;
    setUi({ workspace: 'chat', home: false, space: 'tools', toolOp: toolOp ?? TOOLS_MAIN[0].id, panel: null });
  };
  if (narrow) {
    return (
      <>
        <TopbarActions side="start">
          <div className="space-mode-switch" role="group" aria-label="Create or Tools">
            <button type="button" aria-pressed={space === 'create'} className={`space-mode-btn ${space === 'create' ? 'is-active' : ''}`} data-space-mode="create" onClick={toCreate}>Create</button>
            <button type="button" aria-pressed={space === 'tools'} className={`space-mode-btn ${space === 'tools' ? 'is-active' : ''}`} data-space-mode="tools" onClick={toTools}>Tools</button>
          </div>
        </TopbarActions>
        <TopbarActions side="right">
          <div className="space-head-actions">
            <button
              type="button"
              className={`space-gen-pill ${sheet === 'generations' ? 'is-active' : ''}`}
              data-space-gen-pill
              onClick={(e) => { e.currentTarget.blur(); setSheet(sheet === 'generations' ? null : 'generations'); }}
            >
              <span>Generations</span>
              {running > 0 ? <span className="space-gen-badge num" aria-label={`${running} running`}>{running}</span> : null}
            </button>
            <button
              type="button"
              className={`space-lib-btn ${sheet === 'library' ? 'is-active' : ''}`}
              aria-label="Library"
              onClick={(e) => { e.currentTarget.blur(); setSheet(sheet === 'library' ? null : 'library'); }}
            >
              <Library size={16} strokeWidth={1.7} />
            </button>
          </div>
        </TopbarActions>
      </>
    );
  }
  return <header className="space-panel-head">
    <h2 className="space-panel-title">{title}</h2>
    <IconButton icon={Library} label="Library" size="sm" onClick={openLibrary} />
  </header>;
}
