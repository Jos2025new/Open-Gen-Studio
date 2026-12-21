import { useState } from 'react';
import {
  PAGE_PRESETS,
  PRESET_CATEGORIES,
  type PresetCategory,
  type RecentDocPreset,
} from '../../engine/design/pagePresets';
import { AspectGlyph } from '../composer/MediaControls';
import { Check, ChevronDown, Tag } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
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

export function BgColorControls({
  background,
  setBackground,
}: {
  background: string | null;
  setBackground: (v: string | null) => void;
}) {
  return (
    <div className="new-doc-inline-group" role="group" aria-label="Background color">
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
  );
}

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
      <label
        className={`new-doc-tag-rainbow ${colorTag && !COLOR_TAG_SWATCHES.some((s) => s.hex === colorTag.toLowerCase()) ? 'is-active' : ''}`}
        data-tip="Pick any color tag"
      >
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

/** OGS-styled portaled select dropdown (replaces native browser select popups). */
export function OptionSelect<T extends string>({
  value,
  options,
  ariaLabel,
  onChange,
  compact,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  ariaLabel: string;
  onChange: (value: T) => void;
  compact?: boolean;
}) {
  const pop = usePopover();
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div className={`new-doc-preset-dd ${compact ? 'is-compact' : ''}`}>
      <button
        ref={pop.ref}
        type="button"
        className={`new-doc-select-btn ${compact ? 'is-compact' : ''}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <span className="new-doc-select-btn-label">{current?.label ?? value}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label={ariaLabel}
        width="content"
        align="start"
        placement="bottom-start"
        className="new-doc-opt-pop"
      >
        <div className="new-doc-opt-list" role="listbox" aria-label={ariaLabel}>
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                data-value={opt.value}
                aria-selected={active}
                className={`new-doc-opt-item ${active ? 'is-active' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  pop.close();
                }}
              >
                <span>{opt.label}</span>
                {active && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}

/** OGS-styled portaled preset dropdown for Advance mode (uses shared Popover stack). */
export function AdvancePresetDropdown({
  value,
  recentPresets,
  onSelect,
}: {
  value: string;
  recentPresets: RecentDocPreset[];
  onSelect: (id: string) => void;
}) {
  const pop = usePopover();
  const [cat, setCat] = useState<PresetCategory>('recent');

  const current = value === 'custom'
    ? null
    : (recentPresets.find((p) => p.id === value) ?? PAGE_PRESETS.find((p) => p.id === value) ?? null);
  const items = cat === 'recent' ? recentPresets : PAGE_PRESETS.filter((p) => p.category === cat);

  return (
    <div className="new-doc-preset-dd">
      <button
        ref={pop.ref}
        type="button"
        className="new-doc-select-btn"
        aria-label="Document preset"
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <span className="new-doc-select-btn-label">
          {current ? `${current.label} (${current.width}×${current.height})` : 'Custom'}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label="Preset options"
        width={336}
        align="start"
        placement="bottom-start"
        className="new-doc-preset-pop"
      >
        <div className="new-doc-preset-pop-head">
          <button
            type="button"
            role="option"
            aria-selected={value === 'custom'}
            className={`new-doc-preset-custom-btn ${value === 'custom' ? 'is-active' : ''}`}
            onClick={() => {
              onSelect('custom');
              pop.close();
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
        <div className="page-preset-list" role="listbox" aria-label="Preset options">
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
                  pop.close();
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
      </Popover>
    </div>
  );
}

/** Compact single-swatch Color bg + Color tag buttons with portaled Popovers for Simple mode footer. */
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
  const bgPop = usePopover();
  const tagPop = usePopover();

  return (
    <div className="new-doc-foot-swatches">
      <div className="new-doc-swatch-wrap">
        <button
          ref={bgPop.ref}
          type="button"
          className={`new-doc-foot-swatch ${background === null ? 'is-transparent' : ''} ${bgPop.open ? 'is-open' : ''}`}
          style={background ? { background } : undefined}
          aria-label="Background color"
          aria-expanded={bgPop.open}
          data-tip="Background color"
          onClick={() => {
            tagPop.close();
            bgPop.toggle();
          }}
        />
        <Popover
          open={bgPop.open}
          anchor={bgPop.ref}
          onClose={bgPop.close}
          label="Background color"
          width="content"
          align="end"
          placement="top-start"
          className="new-doc-foot-pop"
        >
          <span className="new-doc-field-label">Color bg</span>
          <BgColorControls background={background} setBackground={setBackground} />
        </Popover>
      </div>

      <div className="new-doc-swatch-wrap">
        <button
          ref={tagPop.ref}
          type="button"
          className={`new-doc-foot-swatch new-doc-foot-tag-btn ${tagPop.open ? 'is-open' : ''}`}
          style={colorTag ? { background: colorTag } : undefined}
          aria-label="Color tag"
          aria-expanded={tagPop.open}
          data-tip={colorTag ? 'Color tag (active)' : 'Color tag'}
          onClick={() => {
            bgPop.close();
            tagPop.toggle();
          }}
        >
          {!colorTag && <Tag size={12} aria-hidden="true" />}
        </button>
        <Popover
          open={tagPop.open}
          anchor={tagPop.ref}
          onClose={tagPop.close}
          label="Color tag"
          width="content"
          align="end"
          placement="top-start"
          className="new-doc-foot-pop is-tag"
        >
          <span className="new-doc-field-label">
            <Tag size={12} aria-hidden="true" />
            Color tag
          </span>
          <ColorTagSwatches colorTag={colorTag} setColorTag={setColorTag} />
        </Popover>
      </div>
    </div>
  );
}
