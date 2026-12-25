import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { moveMenuFocus } from '../../lib/menuNav';

/**
 * The frame of the canvas right-click menus (layer, object, guide): placed at the click and clamped inside the window, closes on an
 * outside press or Escape. `children` gets `subLeft` (open submenus to the left near the right edge) and `run` (do it, then close).
 * `reclamp` re-measures when the content changes size. Keyboard: focus starts on the first item, ↑/↓ move, Enter runs,
 * → opens a submenu and ← closes it (MenuSub).
 */
export function ContextMenuShell({ at, label, onClose, reclamp, children }: {
  at: { x: number; y: number }; label: string; onClose: () => void; reclamp?: unknown;
  children: (menu: { subLeft: boolean; run: (fn: () => void) => void }) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [subLeft, setSubLeft] = useState(false);

  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const x = Math.min(Math.max(8, at.x), Math.max(8, window.innerWidth - r.width - 8));
    const y = Math.min(Math.max(8, at.y), Math.max(8, window.innerHeight - r.height - 8));
    setPos({ x, y });
    setSubLeft(x + r.width + 190 > window.innerWidth || (x + r.width + 360 > window.innerWidth && x > window.innerWidth - (x + r.width)));
  }, [at, reclamp]);

  useEffect(() => { if (ref.current) moveMenuFocus(ref.current, 1); }, []);

  useEffect(() => {
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose]);

  const menu = (
    <div ref={ref} className="stage-ctx-menu" role="menu" aria-label={label} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}
      // Every key pressed in the menu stays in it (arrows, Delete, Ctrl+Z never nudge, delete or undo on the board).
      onKeyDown={(e) => { e.stopPropagation(); if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ref.current) { e.preventDefault(); moveMenuFocus(ref.current, e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.preventDefault(); }}>
      <div className="menu">{children({ subLeft, run: (fn) => { fn(); onClose(); } })}</div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(menu, document.body) : menu;
}
