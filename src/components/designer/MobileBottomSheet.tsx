import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Layers, Plus, X } from '../ui/icons';
import { useViewportTier } from '../../lib/breakpoints';
import { IconButton, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ALL_MODULE_IDS, MODULE_BY_ID, type PanelModuleId } from './panelModules';
import { ModuleIcon } from './PanelRail';

export type SheetDetent = 'peek' | 'half' | 'full';

export const MOBILE_SHEET_MODULES: readonly PanelModuleId[] = ['layers', 'frames', 'adjust', 'fx', 'ai', 'uploads'] as const;
const MOBILE_EXTRA_MODULES: readonly PanelModuleId[] = ALL_MODULE_IDS.filter(
  (id) => !MOBILE_SHEET_MODULES.includes(id),
);

const DETENT_ORDER: readonly SheetDetent[] = ['peek', 'half', 'full'] as const;

/** Cycles peek -> half -> full -> peek with a single tap (WCAG 2.5.7 compliant, no drag required). */
export function nextSheetDetent(current: SheetDetent): SheetDetent {
  const idx = DETENT_ORDER.indexOf(current);
  return DETENT_ORDER[(idx + 1) % DETENT_ORDER.length];
}

export interface MobileBottomSheetProps {
  renderModule: (id: PanelModuleId) => ReactNode;
  activeModule?: PanelModuleId;
  onActiveModuleChange?: (id: PanelModuleId) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  detent?: SheetDetent;
  onDetentChange?: (detent: SheetDetent) => void;
  initialOpen?: boolean;
  initialDetent?: SheetDetent;
  initialModule?: PanelModuleId;
}

/**
 * Mobile Designer inspector bottom sheet (<= 768px).
 * Keeps the Stage at 100% height (>= 75% free when closed or at peek) and exposes
 * the essential modules in a 1-tap bottom quick bar plus a subtle '+' for extra panels.
 */
export function MobileBottomSheet({
  renderModule,
  activeModule: controlledModule,
  onActiveModuleChange,
  open: controlledOpen,
  onOpenChange,
  detent: controlledDetent,
  onDetentChange,
  initialOpen = false,
  initialDetent = 'half',
  initialModule = 'layers',
}: MobileBottomSheetProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(initialOpen);
  const [folded, setFolded] = useState(false);
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [draggingSheet, setDraggingSheet] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    dragCleanupRef.current?.();
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
  }, []);
  const [uncontrolledDetent, setUncontrolledDetent] = useState<SheetDetent>(initialDetent);
  const [uncontrolledModule, setUncontrolledModule] = useState<PanelModuleId>(initialModule);
  const morePop = usePopover();

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const cardOpen = isOpen && !folded;
  const detent = controlledDetent ?? uncontrolledDetent;
  const rawModule = controlledModule ?? uncontrolledModule;
  const activeModule: PanelModuleId = ALL_MODULE_IDS.includes(rawModule) ? rawModule : 'layers';
  const extraActive = cardOpen && MOBILE_EXTRA_MODULES.includes(activeModule);

  // Auto-unfold when a different module is requested OR when an explicit inspector deep-link targets a module (even the same folded one).
  const prevControlledModule = useRef(controlledModule);
  useEffect(() => {
    if (controlledModule !== prevControlledModule.current) {
      prevControlledModule.current = controlledModule;
      if (isOpen) setFolded(false);
    }
  }, [controlledModule, isOpen]);

  useEffect(() => {
    const onDeepLink = () => setFolded(false);
    window.addEventListener('ogs:designer-panel', onDeepLink);
    window.addEventListener('ogs:panel-focus-module', onDeepLink);
    return () => {
      window.removeEventListener('ogs:designer-panel', onDeepLink);
      window.removeEventListener('ogs:panel-focus-module', onDeepLink);
    };
  }, []);

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  const setDetent = (next: SheetDetent) => {
    if (controlledDetent === undefined) setUncontrolledDetent(next);
    onDetentChange?.(next);
  };
  const setModule = (next: PanelModuleId) => {
    if (controlledModule === undefined) setUncontrolledModule(next);
    onActiveModuleChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); setOpenRef.current(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const handleTabClick = (id: PanelModuleId) => {
    if (cardOpen && activeModule === id) {
      setFolded(true);
      return;
    }
    setModule(id);
    setFolded(false);
    if (!isOpen) {
      setOpen(true);
    }
  };

  const cycleDetent = () => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    setCustomHeight(null);
    setDetent(nextSheetDetent(detent));
  };

  const startHandleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;
    e.preventDefault();
    e.stopPropagation();
    const pointerId = e.pointerId;
    const startY = e.clientY;
    const startH = sheetEl.getBoundingClientRect().height;
    const prevCustomH = customHeight;
    const vh = window.innerHeight || 800;
    const maxH = Math.max(200, vh - 96);
    let moved = false;
    let latestH = startH;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dy = startY - ev.clientY;
      if (!moved && Math.abs(dy) < 5) return;
      if (!moved) { moved = true; setDraggingSheet(true); }
      latestH = Math.max(72, Math.min(maxH, startH + dy));
      setCustomHeight(latestH);
    };
    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancelDrag);
      dragCleanupRef.current = null;
    };
    const cancelDrag = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== pointerId) return;
      detach();
      setDraggingSheet(false);
      setCustomHeight(prevCustomH);
    };
    const finish = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== pointerId) return;
      detach();
      setDraggingSheet(false);
      if (!moved) return;
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => { suppressClickRef.current = false; suppressTimerRef.current = null; }, 50);
      if (latestH < 105) {
        setCustomHeight(null);
        setFolded(true);
      } else {
        setCustomHeight(Math.round(latestH));
        const ratio = latestH / vh;
        setDetent(ratio < 0.30 ? 'peek' : ratio < 0.58 ? 'half' : 'full');
      }
    };
    dragCleanupRef.current?.();
    dragCleanupRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancelDrag);
  };

  const activeMeta = MODULE_BY_ID[activeModule];
  const nextStop = nextSheetDetent(detent);

  return (
    <div className="mbs-root" data-open={isOpen ? 'true' : 'false'} data-card-open={cardOpen ? 'true' : 'false'} data-detent={cardOpen ? detent : 'closed'}>
      {cardOpen && (
        <section
          ref={sheetRef}
          className={`mbs-sheet is-${detent}${draggingSheet ? ' is-dragging' : ''}`}
          style={customHeight !== null ? { height: `${Math.round(customHeight)}px`, minHeight: 0, maxHeight: 'calc(100dvh - 5rem)', ...(draggingSheet ? { transition: 'none' } : {}) } : undefined}
          role="dialog"
          aria-label={`${activeMeta.label} sheet`}
          data-detent={detent}
          data-module={activeModule}
        >
          <header className="mbs-header">
            <button
              type="button"
              className="mbs-handle"
              aria-label={`Drag or tap to resize sheet (${detent} to ${nextStop})`}
              data-detent-next={nextStop}
              onPointerDown={startHandleDrag}
              onClick={cycleDetent}
            >
              <span className="mbs-handle-pill" aria-hidden="true" />
            </button>
            <div className="mbs-title-row">
              <span className="mbs-title">
                <ModuleIcon id={activeModule} size={15} />
                <span>{activeMeta.label}</span>
              </span>
              <span className="mbs-detent-tag" aria-hidden="true">{detent}</span>
              <IconButton
                icon={X}
                label="Fold inspector sheet"
                size="sm"
                className="mbs-close"
                onClick={() => setFolded(true)}
              />
            </div>
          </header>
          <div className="mbs-body">
            {renderModule(activeModule)}
          </div>
        </section>
      )}

      {isOpen && folded && (
        <button
          type="button"
          className="mbs-floating-exit"
          aria-label="Close panels"
          onClick={() => setOpen(false)}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}

      <nav className="mbs-quickbar" aria-label="Mobile inspector quick bar">
        {MOBILE_SHEET_MODULES.map((id) => {
          const meta = MODULE_BY_ID[id];
          const selected = cardOpen && activeModule === id;
          return (
            <button
              key={id}
              type="button"
              className={`mbs-quick-btn${selected ? ' is-active' : ''}`}
              aria-label={meta.label}
              aria-pressed={selected}
              data-mbs-tab={id}
              onClick={() => handleTabClick(id)}
            >
              <ModuleIcon id={id} size={16} />
              <span>{meta.shortLabel}</span>
            </button>
          );
        })}
        <button
          ref={morePop.ref}
          type="button"
          className={`mbs-quick-btn mbs-quick-add${extraActive || morePop.open ? ' is-active' : ''}`}
          aria-label="More panels"
          aria-haspopup="menu"
          aria-expanded={morePop.open}
          data-mbs-tab="more"
          onClick={morePop.toggle}
        >
          <Plus size={16} />
          <span>More</span>
        </button>
        <Popover
          open={morePop.open}
          anchor={morePop.ref}
          onClose={morePop.close}
          placement="top-start"
          align="end"
          width={210}
          label="More panels"
        >
          <div className="menu" role="menu">
            <div className="pc-menu-label" role="presentation">More panels</div>
            {MOBILE_EXTRA_MODULES.map((id) => {
              const meta = MODULE_BY_ID[id];
              return (
                <MenuItem
                  key={id}
                  label={meta.label}
                  onClick={() => { morePop.close(); handleTabClick(id); }}
                />
              );
            })}
          </div>
        </Popover>
      </nav>
    </div>
  );
}

/** Circular glass button beside the mobile floating tool dock that toggles MobileBottomSheet. */
export function MobilePanelsButton() {
  const narrow = useViewportTier() === 'mobile';
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onState = (e: Event) => setOpen(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener('ogs:mobile-sheet-state', onState);
    return () => window.removeEventListener('ogs:mobile-sheet-state', onState);
  }, []);
  if (!narrow) return null;
  return (
    <button
      type="button"
      className={`designer-mobile-panels-btn${open ? ' is-active' : ''}`}
      aria-label="Panels"
      aria-expanded={open}
      onClick={() => window.dispatchEvent(new Event('ogs:mobile-panels-toggle'))}
    >
      <Layers size={18} />
    </button>
  );
}
