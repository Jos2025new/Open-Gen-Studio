import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useDialogFocus } from '../ui/useDialogFocus';
import { SettingsPanel } from './SettingsPanel';

const WIDTH_KEY = 'ogs:settings-width:v3';
const DEFAULT_WIDTH = 1024; // standard two-column desktop modal (~64rem, clamped by 94vw and user-resizable)
const MIN_WIDTH = 460;
const MAX_WIDTH = 1240;

function readSavedWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= MAX_WIDTH) return raw;
  } catch { /* storage unavailable */ }
  return DEFAULT_WIDTH;
}

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

/** Centered, width-resizable Settings modal. Independent of the Sidebar anchor so tab switches and text scaling never dismiss it. */
export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const [width, setWidth] = useState<number>(readSavedWidth);
  const [resizing, setResizing] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useDialogFocus(open, dialogRef);
  useEffect(() => () => { dragCleanupRef.current?.(); }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Let nested popovers or overlays above Settings close first.
      if (document.querySelector('.popover, .cmd-palette')) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const startResize = (side: -1 | 1) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startW = width;
    const maxW = Math.min(MAX_WIDTH, Math.floor(window.innerWidth * 0.94));
    let latest = startW;
    setResizing(true);

    const onMove = (ev: PointerEvent) => {
      // Modal is centered, so dragging one edge expands/contracts both sides symmetrically.
      const delta = (ev.clientX - startX) * side * 2;
      latest = Math.round(Math.max(MIN_WIDTH, Math.min(maxW, startW + delta)));
      setWidth(latest);
    };
    const cleanup = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const onUp = () => {
      try { localStorage.setItem(WIDTH_KEY, String(latest)); } catch { /* ignore */ }
      cleanup();
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const resetWidth = () => {
    setWidth(DEFAULT_WIDTH);
    try { localStorage.removeItem(WIDTH_KEY); } catch { /* ignore */ }
  };

  return createPortal(
    <div
      className="settings-modal-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`settings-modal${resizing ? ' is-resizing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        style={{ width: `min(${width}px, 94vw)` }}
      >
        <div
          className="settings-resize-handle is-left"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize settings width"
          title="Drag to resize · Double-click to reset"
          onPointerDown={startResize(-1)}
          onDoubleClick={resetWidth}
        />
        <SettingsPanel />
        <div
          className="settings-resize-handle is-right"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize settings width"
          title="Drag to resize · Double-click to reset"
          onPointerDown={startResize(1)}
          onDoubleClick={resetWidth}
        />
      </div>
    </div>,
    document.body,
  );
}
