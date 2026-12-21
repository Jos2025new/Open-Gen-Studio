import { useState } from 'react';
import {
  BUILTIN_EXPORTS,
  exportRows,
  PDF_PAPERS,
  pdfPage,
  type CustomExportPreset,
  type ExportFormat,
  type ExportSettings,
} from '../../engine/design/exportSettings';
import {
  Box,
  Camera,
  Check,
  ChevronDown,
  FileText,
  Images,
  Layers3,
  MessageSquare,
  PenTool,
  SwatchBook,
  Zap,
} from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { MenuItem } from '../ui/primitives';
import { FORMAT_INFO, formatOptions } from './ExportFields';
import { InlineColor } from './InlineControls';
import { BgColorControls } from './NewDocumentPopups';

export const EXPORT_GROUPS = ['Share', 'Print', 'Work', 'Apps', 'Saved'] as const;
export type ExportGroupTab = (typeof EXPORT_GROUPS)[number];

const PRESET_ICONS: Record<string, typeof Box> = {
  whatsapp: MessageSquare,
  instagram: Camera,
  web: Zap,
  'home-print': FileText,
  'print-shop': SwatchBook,
  portfolio: Images,
  brand: PenTool,
  ios: Box,
  android: Layers3,
};

export function presetIcon(id: string, format: ExportFormat) {
  return PRESET_ICONS[id] ?? FORMAT_INFO[format]?.icon ?? FileText;
}

export function presetSummary(settings: ExportSettings): string {
  const rows = exportRows(settings);
  if (settings.outputs?.length) {
    const formats = [...new Set(rows.map((r) => FORMAT_INFO[r.format]?.label ?? r.format.toUpperCase()))];
    if (rows.length <= 3 && formats.length === 1) {
      return `${formats[0]} · ${rows.map((r) => `${r.scale}×`).join(' ')}`;
    }
    return `${formats.join(' + ')} · ${rows.length} files`;
  }
  const paper = settings.format === 'pdf' ? pdfPage(settings.pdf) : undefined;
  if (paper) {
    const label = PDF_PAPERS[paper.paper].label;
    return settings.print ? `PDF · ${label} + ${settings.print.bleedMm}mm` : `PDF · ${label}`;
  }
  const fmt = FORMAT_INFO[settings.format]?.label ?? settings.format.toUpperCase();
  if (settings.size === 'long-side' && settings.pixels) return `${fmt} · ${settings.pixels} px`;
  if (settings.size === 'width' && settings.pixels) return `${fmt} · ${settings.pixels} px w`;
  return `${fmt} · ${typeof settings.size === 'number' ? settings.size : 1}×`;
}

/** Compact single-swatch Color bg / Transparent button with portaled Popover. */
export function ExportBgSwatch({
  background,
  canTransparent,
  onChange,
  placement = 'top-start',
  showHex = false,
}: {
  background: string | null;
  canTransparent: boolean;
  onChange: (v: string | null) => void;
  placement?: 'top-start' | 'bottom-start';
  showHex?: boolean;
}) {
  const pop = usePopover();
  const isTransparent = background === null && canTransparent;
  const shownColor = background ?? '#ffffff';
  const tipLabel = isTransparent ? 'Transparent background' : `Background ${shownColor.toUpperCase()}`;

  return (
    <div className="new-doc-swatch-wrap">
      <button
        ref={pop.ref}
        type="button"
        className={`${showHex ? 'export-preview-bg-btn' : 'new-doc-foot-swatch'} ${isTransparent && !showHex ? 'is-transparent' : ''} ${pop.open ? 'is-open' : ''}`}
        style={!showHex && !isTransparent ? { background: shownColor } : undefined}
        aria-label={tipLabel}
        aria-expanded={pop.open}
        data-tip={tipLabel}
        onClick={pop.toggle}
      >
        {showHex && (
          <>
            <span
              className={`export-preview-bg-dot ${isTransparent ? 'is-transparent' : ''}`}
              style={!isTransparent ? { background: shownColor } : undefined}
              aria-hidden="true"
            />
            <span className="num">{isTransparent ? 'Transparent' : shownColor.toUpperCase()}</span>
          </>
        )}
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label="Background color"
        width="content"
        align="start"
        placement={placement}
        className="new-doc-foot-pop"
      >
        <span className="new-doc-field-label">Color bg</span>
        {canTransparent ? (
          <BgColorControls background={background} setBackground={onChange} />
        ) : (
          <div className="new-doc-inline-group" role="group" aria-label="Background color">
            <button
              type="button"
              className={`new-doc-bg-white ${shownColor.toLowerCase() === '#ffffff' ? 'is-on' : ''}`}
              aria-label="White background"
              aria-pressed={shownColor.toLowerCase() === '#ffffff'}
              data-tip="White"
              onClick={() => onChange('#ffffff')}
            />
            <InlineColor
              label="Custom background color"
              iconOnly
              opaque
              value={shownColor}
              onChange={(hex) => onChange(hex)}
            />
          </div>
        )}
      </Popover>
    </div>
  );
}

/** OGS-styled portaled preset dropdown for Export Advance mode. */
export function ExportPresetDropdown({
  value,
  edited,
  custom,
  onSelect,
}: {
  value: string;
  edited: boolean;
  custom: readonly CustomExportPreset[];
  onSelect: (id: string) => void;
}) {
  const pop = usePopover();
  const [group, setGroup] = useState<ExportGroupTab>('Share');

  const current = value
    ? ([...BUILTIN_EXPORTS, ...custom].find((p) => p.id === value) ?? null)
    : null;
  const items = group === 'Saved'
    ? custom.map((p) => ({ id: p.id, name: p.name, settings: p.settings }))
    : BUILTIN_EXPORTS.filter((p) => p.group === group).map((p) => ({ id: p.id, name: p.name, settings: p.settings }));

  return (
    <div className="new-doc-preset-dd">
      <button
        ref={pop.ref}
        type="button"
        className="new-doc-select-btn"
        aria-label="Export preset"
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <span className="new-doc-select-btn-label">
          {current ? `${current.name}${edited ? ' (edited)' : ''}` : 'Custom'}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label="Export preset options"
        width={344}
        align="start"
        placement="bottom-start"
        className="new-doc-preset-pop"
      >
        <div className="new-doc-preset-pop-head">
          <button
            type="button"
            role="option"
            aria-selected={!current}
            className={`new-doc-preset-custom-btn ${!current ? 'is-active' : ''}`}
            onClick={() => {
              onSelect('');
              pop.close();
            }}
          >
            Custom
          </button>
          <div className="export-preset-tabs" role="tablist" aria-label="Export preset categories">
            {EXPORT_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={group === g}
                className={`page-preset-tab ${group === g ? 'is-active' : ''}`}
                onClick={() => setGroup(g)}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        {items.length === 0 ? (
          <div className="export-preset-empty">No saved presets yet.</div>
        ) : (
          <div className="page-preset-list" role="listbox" aria-label="Export preset options">
            {items.map((item) => {
              const active = value === item.id;
              const Icon = presetIcon(item.id, item.settings.format);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`page-preset-item ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    onSelect(item.id);
                    pop.close();
                  }}
                >
                  <span style={{ opacity: 0.7, display: 'inline-flex', flexShrink: 0 }}>
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="page-preset-item-text">
                    <span className="page-preset-item-name">{item.name}</span>
                    <span className="page-preset-item-dims num">{presetSummary(item.settings)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Popover>
    </div>
  );
}

/** OGS-styled portaled Format selector with Standard and High-precision & Press groups. */
export function ExportFormatSelect({
  value,
  onChange,
}: {
  value: ExportFormat;
  onChange: (format: ExportFormat) => void;
}) {
  const pop = usePopover();
  const current = formatOptions.find((o) => o.value === value) ?? formatOptions[0];
  let lastGroup: string | undefined;

  return (
    <div className="new-doc-preset-dd">
      <button
        ref={pop.ref}
        type="button"
        className="new-doc-select-btn"
        aria-label={`Format · ${current.label}`}
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <span className="new-doc-select-btn-label">{current.label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label="Format"
        width={268}
        align="start"
        placement="bottom-start"
        className="new-doc-opt-pop export-format-pop"
      >
        <div className="menu" role="listbox" aria-label="Format">
          {formatOptions.map((o) => {
            const head = o.group && o.group !== lastGroup
              ? <div className="menu-sep-label" key={`g-${o.group}`}>{o.group}</div>
              : null;
            lastGroup = o.group ?? lastGroup;
            const active = o.value === value;
            return (
              <span key={o.value} style={{ display: 'contents' }}>
                {head}
                <MenuItem
                  role="option"
                  icon={o.icon as never}
                  label={o.label}
                  detail={o.detail}
                  active={active}
                  right={active ? <Check size={13} /> : null}
                  onClick={() => {
                    onChange(o.value);
                    pop.close();
                  }}
                />
              </span>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
