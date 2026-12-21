import { useEffect, useRef, useState } from 'react';
import {
  PAGE_PRESETS,
  PRESET_CATEGORIES,
  type PresetCategory,
  type RecentDocPreset,
} from '../../engine/design/pagePresets';
import { AspectGlyph } from '../composer/MediaControls';
import { ChevronDown, Plus, Tag } from '../ui/icons';
import { TransparentSwatch } from './DocBackgroundChoice';
import { InlineColor } from './InlineControls';

export const COLOR_TAG_SWATCHES: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Red', hex: '#ef4444' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Yellow', hex: '#eab308' },
  { label: 'Green', hex: '#22c55e' },
  { label: 'Blue', hex: '#3b82f6' },
  { label: 'Purple', hex: '#a855f7' },
  { label: 'Gray', hex: '#6b7280' },
];

export function ColorTagSwatches({
  colorTag,
  setColorTag,
}: {
  colorTag: string;
  setColorTag: (v: string) => void;
}) {
  return (
    <div className="new-doc-tags" role="group" aria-label="Color tag">
      {COLOR_TAG_SWATCHES.map((sw) => {
        const active = colorTag.toLowerCase() === sw.hex;
        return (
          <button
            key={sw.hex}
            type="button"
            className={`new-doc-tag-dot ${active ? 'is-active' : ''}`}
            style={{ background: sw.hex }}
            aria-label={`Color tag ${sw.label}`}
            aria-pressed={active}
            onClick={() => setColorTag(active ? '' : sw.hex)}
          />
        );
      })}
      <label className="new-doc-tag-more" data-tip="Pick any color tag">
        <Plus size={12} aria-hidden="true" />
        <span>more</span>
        <input
          type="color"
          className="new-doc-tag-color-input"
          aria-label="Custom color tag"
          value={colorTag || '#3b82f6'}
          onChange={(e) => setColorTag(e.target.value)}
        />
      </label>
      {colorTag && (
        <button
          type="button"
          className="new-doc-tag-clear"
          aria-label="Clear color tag"
          onClick={() => setColorTag('')}
        >
          Clear
        </button>
      )}
    </div>
  );
}

/** OGS-styled preset dropdown for Advance mode (replaces native browser select popup). */
export function AdvancePresetDropdown({
  value,
  recentPresets,
  onSelect,
}: {
  value: string;
  recentPresets: RecentDocPreset[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<PresetCategory>('recent');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const current = value === 'custom'
    ? null
    : (recentPresets.find((p) => p.id === value) ?? PAGE_PRESETS.find((p) => p.id === value) ?? null);
  const items = cat === 'recent' ? recentPresets : PAGE_PRESETS.filter((p) => p.category === cat);

  return (
    <div ref={wrapRef} className="new-doc-preset-dd">
      <button
        type="button"
        className="new-doc-select-btn"
        aria-label="Document preset"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="new-doc-select-btn-label">
          {current ? `${current.label} (${current.width}×${current.height})` : 'Custom'}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {open && (
        <div className="popover new-doc-preset-pop" role="listbox" aria-label="Preset options">
          <div className="new-doc-preset-pop-head">
            <button
              type="button"
              role="option"
              aria-selected={value === 'custom'}
              className={`new-doc-preset-custom-btn ${value === 'custom' ? 'is-active' : ''}`}
              onClick={() => {
                onSelect('custom');
                setOpen(false);
              }}
            >
              Custom
            </button>
            <div className="page-preset-tabs" role="tablist" aria-label="Preset category">
              {PRESET_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={cat === c.id}
                  className={`page-preset-tab ${cat === c.id ? 'is-active' : ''}`}
                  onClick={() => setCat(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
          <div className="page-preset-list">
            {items.map((item) => {
              const active = value === item.id;
              return (
                <button
                  key={`${cat}-${item.id}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`page-preset-item ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    onSelect(item.id);
                    setOpen(false);
                  }}
                >
                  <span style={{ opacity: 0.6, display: 'inline-flex' }}>
                    <AspectGlyph value={`${item.width}:${item.height}`} size={16} />
                  </span>
                  <span className="page-preset-item-text">
                    <span className="page-preset-item-name">{item.label}</span>
                    <span className="page-preset-item-dims num">
                      {item.width} × {item.height}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Compact single-swatch Color bg + Color tag buttons with popups for Simple mode footer. */
export function SimpleFooterSwatches({
  background,
  setBackground,
  colorTag,
  setColorTag,
}: {
  background: string | null;
  setBackground: (v: string | null) => void;
  colorTag: string;
  setColorTag: (v: string) => void;
}) {
  const [openPop, setOpenPop] = useState<'bg' | 'tag' | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPop) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (wrapRef.current?.contains(target)) return;
      if (target?.closest('.popover')) return;
      setOpenPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpenPop(null);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openPop]);

  return (
    <div ref={wrapRef} className="new-doc-foot-swatches">
      <div className="new-doc-swatch-wrap">
        <button
          type="button"
          className={`new-doc-foot-swatch ${background === null ? 'is-transparent' : ''} ${openPop === 'bg' ? 'is-open' : ''}`}
          style={background ? { background } : undefined}
          aria-label="Background color"
          aria-expanded={openPop === 'bg'}
          data-tip="Background color"
          onClick={() => setOpenPop((cur) => (cur === 'bg' ? null : 'bg'))}
        />
        {openPop === 'bg' && (
          <div className="popover new-doc-foot-pop" role="dialog" aria-label="Background color">
            <span className="new-doc-field-label">Color bg</span>
            <div className="new-doc-inline-group">
              <TransparentSwatch on={background === null} onClick={() => setBackground(null)} />
              <button
                type="button"
                className={`new-doc-bg-white ${background === '#ffffff' ? 'is-on' : ''}`}
                aria-label="White background"
                aria-pressed={background === '#ffffff'}
                data-tip="White"
                onClick={() => setBackground('#ffffff')}
              />
              <InlineColor
                label="Custom background color"
                iconOnly
                opaque
                value={background ?? '#ffffff'}
                onChange={(hex) => setBackground(hex)}
              />
            </div>
          </div>
        )}
      </div>

      <div className="new-doc-swatch-wrap">
        <button
          type="button"
          className={`new-doc-foot-swatch new-doc-foot-tag-btn ${openPop === 'tag' ? 'is-open' : ''}`}
          style={colorTag ? { background: colorTag } : undefined}
          aria-label="Color tag"
          aria-expanded={openPop === 'tag'}
          data-tip={colorTag ? 'Color tag (active)' : 'Color tag'}
          onClick={() => setOpenPop((cur) => (cur === 'tag' ? null : 'tag'))}
        >
          {!colorTag && <Tag size={12} aria-hidden="true" />}
        </button>
        {openPop === 'tag' && (
          <div className="popover new-doc-foot-pop is-tag" role="dialog" aria-label="Color tag">
            <span className="new-doc-field-label">Color tag</span>
            <ColorTagSwatches colorTag={colorTag} setColorTag={setColorTag} />
          </div>
        )}
      </div>
    </div>
  );
}
