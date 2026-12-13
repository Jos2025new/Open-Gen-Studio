import { useEffect, useRef, useState, type ReactNode } from 'react';
import { moveMenuFocus } from '../../lib/menuNav';
import { ChevronRight, type LucideIcon } from '../ui/icons';
import { MenuItem } from '../ui/primitives';

/** A menu item with a hover submenu (Arrange, Clipping, Layers order…). `left` opens it to the left near the window's right edge. */
export function MenuSub({ icon, label, left, disabled, children }: { icon: LucideIcon; label: string; left: boolean; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false), [byKey, setByKey] = useState(false);
  const wrap = useRef<HTMLDivElement>(null), sub = useRef<HTMLDivElement>(null);
  // Opened with → : focus goes to its first item; ← inside it closes it and gives focus back to the parent item.
  useEffect(() => { if (open && byKey && sub.current) { moveMenuFocus(sub.current, 1); setByKey(false); } }, [open, byKey]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const onTrigger = e.target === wrap.current?.firstElementChild;
    if (e.key === 'ArrowRight' && onTrigger && !disabled) { e.preventDefault(); e.stopPropagation(); setOpen(true); setByKey(true); }
    else if (e.key === 'ArrowLeft' && !onTrigger && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); (wrap.current?.firstElementChild as HTMLElement | null)?.focus(); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !onTrigger && sub.current) { e.preventDefault(); e.stopPropagation(); moveMenuFocus(sub.current, e.key === 'ArrowDown' ? 1 : -1); }
  };
  return (
    <div ref={wrap} className="stage-ctx-sub-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} onKeyDown={onKeyDown}>
      <MenuItem icon={icon} label={label} disabled={disabled} right={<ChevronRight size={13} />} onClick={() => setOpen((v) => !v)} />
      {open && !disabled && (
        <div ref={sub} className={`stage-ctx-submenu${left ? ' is-left' : ''}`} role="menu" aria-label={label}>
          <div className="menu">{children}</div>
        </div>
      )}
    </div>
  );
}
