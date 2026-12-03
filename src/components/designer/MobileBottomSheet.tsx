import { useEffect, useState, type ReactNode } from 'react';
import { X } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { MODULE_BY_ID, type PanelModuleId } from './panelModules';
import { ModuleIcon } from './PanelRail';

export type SheetDetent = 'peek' | 'half' | 'full';

export const MOBILE_SHEET_MODULES: readonly PanelModuleId[] = ['layers', 'props', 'fx', 'navigator', 'ai', 'transform'] as const;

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
 * Layers, Properties, FX, and Navigator via a 1-tap bottom quick bar and 3-stop sheet.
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
  const [uncontrolledDetent, setUncontrolledDetent] = useState<SheetDetent>(initialDetent);
  const [uncontrolledModule, setUncontrolledModule] = useState<PanelModuleId>(initialModule);

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const detent = controlledDetent ?? uncontrolledDetent;
  const rawModule = controlledModule ?? uncontrolledModule;
  const activeModule: PanelModuleId = MOBILE_SHEET_MODULES.includes(rawModule) ? rawModule : 'layers';

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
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
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const handleTabClick = (id: PanelModuleId) => {
    if (isOpen && activeModule === id) {
      setOpen(false);
      return;
    }
    setModule(id);
    if (!isOpen) {
      setDetent(detent === 'peek' ? 'peek' : 'half');
      setOpen(true);
    }
  };

  const cycleDetent = () => {
    setDetent(nextSheetDetent(detent));
  };

  const activeMeta = MODULE_BY_ID[activeModule];
  const nextStop = nextSheetDetent(detent);

  return (
    <div className="mbs-root" data-open={isOpen ? 'true' : 'false'} data-detent={isOpen ? detent : 'closed'}>
      {isOpen && (
        <section
          className={`mbs-sheet is-${detent}`}
          role="dialog"
          aria-label={`${activeMeta.label} sheet`}
          data-detent={detent}
          data-module={activeModule}
        >
          <header className="mbs-header">
            <button
              type="button"
              className="mbs-handle"
              aria-label={`Cycle sheet height (${detent} to ${nextStop})`}
              data-detent-next={nextStop}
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
                label="Close inspector sheet"
                size="sm"
                className="mbs-close"
                onClick={() => setOpen(false)}
              />
            </div>
          </header>
          <div className="mbs-body">
            {renderModule(activeModule)}
          </div>
        </section>
      )}

      <nav className="mbs-quickbar" aria-label="Mobile inspector quick bar">
        {MOBILE_SHEET_MODULES.map((id) => {
          const meta = MODULE_BY_ID[id];
          const selected = isOpen && activeModule === id;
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
      </nav>
    </div>
  );
}
