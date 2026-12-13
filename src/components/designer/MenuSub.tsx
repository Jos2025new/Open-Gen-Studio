import { useState, type ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from '../ui/icons';
import { MenuItem } from '../ui/primitives';

/** A menu item with a hover submenu (Arrange, Clipping, Layers order…). `left` opens it to the left near the window's right edge. */
export function MenuSub({ icon, label, left, disabled, children }: { icon: LucideIcon; label: string; left: boolean; disabled?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="stage-ctx-sub-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <MenuItem icon={icon} label={label} disabled={disabled} right={<ChevronRight size={13} />} onClick={() => setOpen((v) => !v)} />
      {open && !disabled && (
        <div className={`stage-ctx-submenu${left ? ' is-left' : ''}`} role="menu" aria-label={label}>
          <div className="menu">{children}</div>
        </div>
      )}
    </div>
  );
}
