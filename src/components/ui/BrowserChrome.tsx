import type { ReactNode } from 'react';
import { ArrowLeft, Maximize2, Minimize2, Search, SlidersHorizontal, X } from './icons';
import { Popover, usePopover } from './Popover';
import { IconButton } from './primitives';

/** Shared iOS Photos / Files-style header for Library and Sessions. */
export function BrowserHeader({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  leftExtra,
  actions,
  filterContent,
  filterActive = false,
  selecting,
  onToggleSelect,
  manageContent,
  searchOpen,
  onToggleSearch,
  expanded,
  onExpand,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  leftExtra?: ReactNode;
  actions?: ReactNode;
  filterContent?: (close: () => void) => ReactNode;
  filterActive?: boolean;
  selecting?: boolean;
  onToggleSelect?: () => void;
  manageContent?: (close: () => void) => ReactNode;
  searchOpen?: boolean;
  onToggleSearch?: () => void;
  expanded?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
}) {
  const filterPop = usePopover();
  const managePop = usePopover();
  return (
    <header className="browser-head">
      <div className="browser-head-left">
        {onBack ? (
          <button type="button" className="browser-icon-pill browser-back-btn" aria-label={backLabel} onClick={onBack}>
            <ArrowLeft size={16} />
          </button>
        ) : null}
        <div className="browser-title-wrap">
          <h2 className="browser-title">{title}</h2>
          {subtitle ? <span className="browser-subtitle num">{subtitle}</span> : null}
        </div>
        {leftExtra}
      </div>
      <div className="browser-head-right">
        {actions}
        {filterContent ? (
          <>
            <button
              ref={filterPop.ref}
              type="button"
              className={`browser-icon-pill ${filterPop.open ? 'is-open' : ''} ${filterActive ? 'has-dot' : ''}`}
              aria-label="Filter and sort"
              aria-haspopup="dialog"
              aria-expanded={filterPop.open}
              onClick={filterPop.toggle}
            >
              <SlidersHorizontal size={15} />
            </button>
            <Popover open={filterPop.open} anchor={filterPop.ref} onClose={filterPop.close} width={300} align="end" label="Filter and sort" className="browser-filter-pop">
              <div className="browser-filter-body">{filterContent(filterPop.close)}</div>
            </Popover>
          </>
        ) : null}
        {onToggleSelect ? (
          selecting ? (
            <button
              type="button"
              className="browser-select-pill is-active"
              aria-pressed
              onClick={onToggleSelect}
            >
              Done
            </button>
          ) : manageContent ? (
            <>
              <button
                ref={managePop.ref}
                type="button"
                className="browser-select-pill"
                aria-haspopup="menu"
                aria-expanded={managePop.open}
                onClick={managePop.toggle}
              >
                Manage
              </button>
              <Popover open={managePop.open} anchor={managePop.ref} onClose={managePop.close} width={200} align="end" placement="bottom-start" label="Manage">
                <div className="pc-menu" role="menu">{manageContent(managePop.close)}</div>
              </Popover>
            </>
          ) : (
            <button
              type="button"
              className="browser-select-pill"
              aria-pressed={false}
              onClick={onToggleSelect}
            >
              Select
            </button>
          )
        ) : null}
        {onToggleSearch ? (
          <button
            type="button"
            className={`browser-icon-pill browser-search-btn ${searchOpen ? 'is-active' : ''}`}
            aria-label="Search"
            aria-pressed={Boolean(searchOpen)}
            onClick={onToggleSearch}
          >
            <Search size={15} />
          </button>
        ) : null}
        {onExpand ? (
          <IconButton
            icon={expanded ? Minimize2 : Maximize2}
            label={expanded ? 'Collapse' : 'Full view'}
            size="sm"
            className="browser-expand-btn"
            onClick={onExpand}
          />
        ) : null}
        {onClose ? <IconButton icon={X} label="Close" size="sm" onClick={onClose} /> : null}
      </div>
    </header>
  );
}

/** Expandable inline search bar paired with BrowserHeader or BrowserFloatDock. */
export function BrowserSearchBar({
  open,
  value,
  onChange,
  onClose,
  placeholder = 'Search…',
  inputLabel = 'Search',
  autoFocus = true,
}: {
  open: boolean;
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  placeholder?: string;
  inputLabel?: string;
  autoFocus?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="browser-search">
      <Search size={14} aria-hidden="true" />
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={inputLabel}
      />
      <button
        type="button"
        className="browser-search-clear"
        aria-label="Close search"
        onClick={() => { onChange(''); onClose(); }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

/** Compact floating bottom action bar shown during multi-select when items are selected. */
export function BrowserSelectBar({
  selectedCount,
  left,
  right,
  className,
}: {
  selectedCount: number;
  left?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  if (selectedCount <= 0) return null;
  return (
    <div className={className ? `browser-select-bar ${className}` : 'browser-select-bar'} role="region" aria-label="Selection actions">
      <div className="browser-select-side">{left}</div>
      <span className="browser-select-count num">{selectedCount} selected</span>
      <div className="browser-select-side">{right}</div>
    </div>
  );
}
