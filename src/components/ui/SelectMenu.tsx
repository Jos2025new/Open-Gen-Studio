import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from './icons';
import { Popover, usePopover } from './Popover';
import { Chip, MenuItem } from './primitives';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  detail?: string;
  disabled?: boolean;
}

/**
 * Custom Popover-backed select menu matching OGS menus (replaces OS-native `<select>` popups).
 * Use `variant="chip"` in Settings rows and `variant="field"` inside full-width forms.
 */
export function SelectMenu<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Select…',
  variant = 'field',
  width = 260,
  align = 'start',
  className,
}: {
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  variant?: 'field' | 'chip';
  width?: number;
  align?: 'start' | 'end';
  className?: string;
}) {
  const pop = usePopover();
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);
  const label = selected?.label ?? placeholder;

  useEffect(() => {
    if (!pop.open) return;
    const raf = requestAnimationFrame(() => {
      const list = listRef.current;
      if (!list) return;
      const target =
        list.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]:not(:disabled)') ??
        list.querySelector<HTMLButtonElement>('[role="option"]:not(:disabled)');
      target?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [pop.open]);

  const onListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      pop.close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'Home' ? 0
        : e.key === 'End' ? items.length - 1
          : e.key === 'ArrowDown' ? (cur + 1) % items.length
            : (cur <= 0 ? items.length - 1 : cur - 1);
    items[next]?.focus();
  };

  return (
    <>
      {variant === 'chip' ? (
        <Chip
          ref={pop.ref}
          onClick={pop.toggle}
          active={pop.open}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={pop.open}
          className={`wide-chip ${className ?? ''}`.trim()}
        >
          <span className="truncate">{label}</span>
          <ChevronDown size={13} />
        </Chip>
      ) : (
        <button
          ref={pop.ref}
          type="button"
          className={`select-menu-trigger ${pop.open ? 'is-open' : ''} ${className ?? ''}`.trim()}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <span className="truncate">{label}</span>
          <ChevronDown size={14} className="select-menu-chev" />
        </button>
      )}
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        placement="bottom-start"
        align={align}
        edge="slide"
        width={width}
        label={ariaLabel}
      >
        <div
          ref={listRef}
          className="menu-list select-menu-list"
          role="listbox"
          aria-label={ariaLabel}
          onKeyDown={onListKeyDown}
        >
          {options.map((opt) => (
            <MenuItem
              key={opt.value}
              role="option"
              label={opt.label}
              detail={opt.detail}
              active={opt.value === value}
              disabled={opt.disabled}
              right={opt.value === value ? <Check size={14} /> : undefined}
              onClick={() => {
                onChange(opt.value);
                pop.close();
                pop.ref.current?.focus();
              }}
            />
          ))}
        </div>
      </Popover>
    </>
  );
}
