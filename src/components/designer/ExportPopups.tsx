import { useEffect, useRef, useState } from 'react';
import {
  BUILTIN_EXPORTS,
  DEFAULT_EXPORT,
  exportExtension,
  exportRows,
  pageLayout,
  PDF_PAPERS,
  pdfPage,
  type CustomExportPreset,
  type ExportFormat,
  type ExportSettings,
} from '../../engine/design/exportSettings';
import {
  Check,
  ChevronDown,
  FileText,
  Images,
  PenTool,
  SwatchBook,
} from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { MenuItem } from '../ui/primitives';
import { FORMAT_INFO, formatOptions } from './ExportFields';
import { InlineColor } from './InlineControls';
import { BgColorControls } from './NewDocumentPopups';

export const EXPORT_GROUPS = ['Share', 'Print', 'Work', 'Apps', 'Saved'] as const;
export type ExportGroupTab = (typeof EXPORT_GROUPS)[number];
export const SIMPLE_EXPORT_GROUPS = ['Canvas', ...EXPORT_GROUPS] as const;
export type SimpleExportGroupTab = (typeof SIMPLE_EXPORT_GROUPS)[number];

export const CANVAS_EXPORTS: ReadonlyArray<{ id: string; name: string; settings: ExportSettings }> = [
  { id: 'canvas-1x', name: 'Original', settings: { ...DEFAULT_EXPORT, format: 'png', size: 1 } },
  { id: 'canvas-2x', name: 'Retina 2×', settings: { ...DEFAULT_EXPORT, format: 'png', size: 2 } },
  { id: 'canvas-4x', name: 'Hi-Res 4×', settings: { ...DEFAULT_EXPORT, format: 'png', size: 4 } },
  { id: 'canvas-svg', name: 'Vector', settings: { ...DEFAULT_EXPORT, format: 'svg', size: 1 } },
  { id: 'canvas-pdf', name: 'PDF', settings: { ...DEFAULT_EXPORT, format: 'pdf', size: 1, pdf: 'screen' } },
];

type IconProps = { size?: number; 'aria-hidden'?: boolean | 'true' | 'false' };

function WhatsAppBrandIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.5 11.7a8.5 8.5 0 0 1-12.5 7.5L3.5 20.5l1.3-4.3A8.5 8.5 0 1 1 20.5 11.7Z" />
      <path d="M9.6 8.8c-.2-.5-.5-.5-.8-.5h-.6c-.2 0-.6.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.2 2.4.9 2.9.8 3.4.7.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.4l-1.8-.9c-.2-.1-.4-.1-.6.1l-.9 1c-.2.2-.3.2-.6.1-.3-.1-1.2-.4-2.3-1.4-.8-.7-1.4-1.6-1.6-1.9-.1-.3 0-.4.1-.6l.4-.5.3-.5c.1-.2 0-.4 0-.5l-.8-1.9Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function InstagramBrandIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function WebBrandIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8M3.6 15h16.8" />
      <path d="M12 3a13 13 0 0 0 0 18M12 3a13 13 0 0 1 0 18" />
    </svg>
  );
}

function AppleBrandIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 12.63c-.02-2.06 1.68-3.05 1.76-3.1-.96-1.4-2.45-1.59-2.98-1.61-1.27-.13-2.48.75-3.12.75-.65 0-1.64-.73-2.7-.71-1.39.02-2.67.81-3.38 2.05-1.45 2.51-.37 6.23 1.04 8.27.69 1 1.51 2.12 2.59 2.08 1.04-.04 1.43-.67 2.69-.67 1.25 0 1.61.67 2.71.65 1.12-.02 1.83-1.01 2.51-2.02.79-1.16 1.12-2.29 1.14-2.35-.03-.01-2.24-.86-2.26-3.34ZM14.32 6.5c.57-.69.96-1.65.85-2.61-.82.03-1.82.55-2.41 1.24-.53.61-.99 1.59-.87 2.53.92.07 1.86-.47 2.43-1.16Z" />
    </svg>
  );
}

function AndroidBrandIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 15a8 8 0 0 1 16 0v2H4v-2Z" />
      <path d="M8.5 7.5 6.8 4.8M15.5 7.5l1.7-2.7" />
      <circle cx="9.2" cy="12.2" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="12.2" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CanvasFrameIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 15l4.5-4.5a1.5 1.5 0 0 1 2.1 0L16 16" />
      <circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function HomePrinterIcon({ size = 16 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9V4h12v5" />
      <rect x="4" y="9" width="16" height="8" rx="2" />
      <path d="M7 14h10v6H7z" />
    </svg>
  );
}

const PRESET_ICONS: Record<string, React.ComponentType<IconProps>> = {
  'canvas-1x': CanvasFrameIcon,
  'canvas-2x': CanvasFrameIcon,
  'canvas-4x': CanvasFrameIcon,
  'canvas-svg': PenTool,
  'canvas-pdf': FileText,
  whatsapp: WhatsAppBrandIcon,
  instagram: InstagramBrandIcon,
  web: WebBrandIcon,
  'home-print': HomePrinterIcon,
  'print-shop': SwatchBook,
  portfolio: Images,
  brand: PenTool,
  ios: AppleBrandIcon,
  android: AndroidBrandIcon,
};

export function presetIcon(id: string, format: ExportFormat): React.ComponentType<IconProps> {
  return PRESET_ICONS[id] ?? (FORMAT_INFO[format]?.icon as React.ComponentType<IconProps>) ?? FileText;
}

/** Proportional sheet silhouette dimensions (matching NewDocumentDialog's presetThumbBox). */
export function exportPresetThumbBox(
  id: string,
  settings: ExportSettings,
  docW: number,
  docH: number,
): { width: number; height: number } {
  let w = Math.max(1, docW);
  let h = Math.max(1, docH);
  const paper = settings.format === 'pdf' ? pdfPage(settings.pdf) : undefined;
  if (paper) {
    const [short, long] = PDF_PAPERS[paper.paper].mm;
    [w, h] = paper.orientation === 'portrait' ? [short, long] : [long, short];
  } else if (id === 'instagram') {
    w = 4; h = 5;
  } else if (id === 'web') {
    w = 16; h = 9;
  } else if (id === 'whatsapp') {
    w = 4; h = 3;
  } else if (id === 'portfolio') {
    w = 3; h = 2;
  } else if (id === 'brand') {
    w = 1; h = 1;
  } else if (id === 'ios' || id === 'android') {
    w = 9; h = 16;
  }
  const ratio = w / h;
  const maxW = 40;
  const maxH = 38;
  return ratio >= 1
    ? { width: maxW, height: Math.max(18, Math.round(maxW / ratio)) }
    : { width: Math.max(18, Math.round(maxH * ratio)), height: maxH };
}

/** Shared live export canvas preview used by both Simple and Advance modes. */
export function ExportCanvasPreview({
  image,
  transparent,
  ratio,
  stale,
  layout,
  compact = false,
}: {
  image?: HTMLCanvasElement;
  transparent: boolean;
  ratio: number;
  stale: boolean;
  layout?: ReturnType<typeof pageLayout>;
  compact?: boolean;
}) {
  const shown = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = shown.current;
    if (!image || !target) return;
    target.width = image.width;
    target.height = image.height;
    target.getContext('2d')?.drawImage(image, 0, 0);
  }, [image]);
  const trim = layout?.trim;
  return (
    <div
      className={`design-export-frame export-preview-frame${compact ? ' is-compact' : ''}${stale ? ' is-stale' : ''}`}
      aria-busy={stale}
    >
      <div
        className={`design-export-page${transparent ? ' is-transparent' : ''}`}
        style={{ '--ratio': ratio } as React.CSSProperties}
      >
        {image && <canvas ref={shown} className="design-export-preview" role="img" aria-label="Export preview" />}
        {layout && trim && (
          <span
            className="design-export-trim"
            style={{
              left: `${(trim.x / layout.pageWidth) * 100}%`,
              top: `${(trim.y / layout.pageHeight) * 100}%`,
              width: `${(trim.w / layout.pageWidth) * 100}%`,
              height: `${(trim.h / layout.pageHeight) * 100}%`,
            }}
          />
        )}
      </div>
    </div>
  );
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
  compact = false,
  placement = 'bottom-start',
}: {
  value: ExportFormat;
  onChange: (format: ExportFormat) => void;
  compact?: boolean;
  placement?: 'top-start' | 'bottom-start';
}) {
  const pop = usePopover();
  const current = formatOptions.find((o) => o.value === value) ?? formatOptions[0];
  const extLabel = `.${exportExtension(value)}`;
  let lastGroup: string | undefined;

  return (
    <div className={compact ? 'export-ext-dd' : 'new-doc-preset-dd'}>
      <button
        ref={pop.ref}
        type="button"
        className={compact ? 'export-ext-btn num' : 'new-doc-select-btn'}
        aria-label={compact ? `Extension ${extLabel}` : `Format · ${current.label}`}
        aria-haspopup="listbox"
        aria-expanded={pop.open}
        data-tip={compact ? `Format: ${current.label}` : undefined}
        onClick={pop.toggle}
      >
        <span className="new-doc-select-btn-label">{compact ? extLabel : current.label}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>

      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        label="Format"
        width={268}
        align="start"
        placement={placement}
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
