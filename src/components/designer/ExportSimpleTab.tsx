import { useState } from 'react';
import {
  BUILTIN_EXPORTS,
  DEFAULT_EXPORT,
  exportRows,
  pageLayout,
  type CustomExportPreset,
  type ExportSettings,
} from '../../engine/design/exportSettings';
import type { ExportPageScope } from './ExportAdvanceTab';
import { Button } from '../ui/primitives';
import {
  ExportBgSwatch,
  ExportCanvasPreview,
  ExportFormatSelect,
  exportPresetThumbBox,
  presetIcon,
  presetSummary,
  SIMPLE_EXPORT_GROUPS,
  type SimpleExportGroupTab,
} from './ExportPopups';

export interface ExportSimpleTabProps {
  docName: string;
  docWidth: number;
  docHeight: number;
  pages: readonly { id: string; name: string }[];
  pageScope: ExportPageScope;
  selectedPageId: string;
  onPickPage: (value: string) => void;
  filename: string;
  setFilename: (v: string) => void;
  choice: string;
  settings: ExportSettings;
  custom: readonly CustomExportPreset[];
  geometry?: { width: number; height: number; box: { w: number; h: number } };
  layout?: ReturnType<typeof pageLayout>;
  info: string;
  deliveredKb?: number;
  previewImage?: HTMLCanvasElement;
  previewStale: boolean;
  pageColor: string | null;
  professional: boolean;
  instagramFit: boolean;
  warnings: string[];
  invalid?: string;
  error?: string;
  previewError?: string;
  progress?: string;
  status?: string;
  onSelectPreset: (id: string, settings: ExportSettings) => void;
  onPatch: (options: Partial<ExportSettings>) => void;
  onExport: () => void;
  onCancel: () => void;
}

function initialGroupFor(choice: string, custom: readonly CustomExportPreset[]): SimpleExportGroupTab {
  if (!choice) return 'Canvas';
  const builtin = BUILTIN_EXPORTS.find((p) => p.id === choice);
  if (builtin) return builtin.group as SimpleExportGroupTab;
  if (custom.some((p) => p.id === choice)) return 'Saved';
  return 'Canvas';
}

export function ExportSimpleTab(p: ExportSimpleTabProps) {
  const [group, setGroup] = useState<SimpleExportGroupTab>(() => initialGroupFor(p.choice, p.custom));

  const items = group === 'Canvas'
    ? []
    : group === 'Saved'
      ? p.custom.map((item) => ({ id: item.id, name: item.name, settings: item.settings }))
      : BUILTIN_EXPORTS.filter((item) => item.group === group).map((item) => ({
        id: item.id,
        name: item.name,
        settings: item.settings,
      }));

  const rows = exportRows(p.settings);
  const canTransparent = rows.some((r) => ['png', 'webp', 'svg', 'png16', 'tiff16', 'avif-lossless', 'exr-half', 'exr-float'].includes(r.format));
  const hideBgSwatch = p.settings.format === 'tiff-cmyk' || p.settings.format === 'pdfx4';
  const previewRatio = p.layout
    ? p.layout.pageWidth / p.layout.pageHeight
    : p.geometry
      ? p.geometry.width / p.geometry.height
      : Math.max(1, p.docWidth) / Math.max(1, p.docHeight);
  const activeSummary = p.info || presetSummary(p.settings);
  const errMsg = p.invalid || p.error || p.previewError;
  const statusMsg = p.progress || p.status;

  function selectGroup(next: SimpleExportGroupTab) {
    setGroup(next);
    if (next === 'Canvas' && p.choice) {
      p.onSelectPreset('', {
        ...DEFAULT_EXPORT,
        format: p.settings.format,
        background: p.settings.background,
      });
    }
  }

  const hasFixedFrame = (p.settings.preset === 'instagram' && !!p.settings.fitInstagram) || !!p.layout;
  const keepInside = p.settings.fitMode
    ? p.settings.fitMode === 'contain'
    : !(p.layout && p.settings.print);

  return (
    <form
      noValidate
      className="export-tab-form"
      onSubmit={(e) => {
        e.preventDefault();
        p.onExport();
      }}
    >
      <div className="new-doc-body">
        <div className="new-doc-cats" role="tablist" aria-label="Export categories">
          {SIMPLE_EXPORT_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              className={`new-doc-cat-tab ${group === g ? 'is-active' : ''}`}
              onClick={() => selectGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>

        {group !== 'Canvas' && (
          group === 'Saved' && items.length === 0 ? (
            <div className="new-doc-empty-tab">
              No saved presets yet. Configure an export in Advance and save it as a preset.
            </div>
          ) : (
            <div className="new-doc-preset-rail" role="listbox" aria-label="Export presets">
              {items.map((item) => {
                const selected = p.choice === item.id;
                const Icon = presetIcon(item.id, item.settings.format);
                const box = exportPresetThumbBox(item.id, item.settings, p.docWidth, p.docHeight);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`new-doc-preset-card ${selected ? 'is-selected' : ''}`}
                    disabled={!!p.progress}
                    onClick={() => p.onSelectPreset(item.id, item.settings)}
                  >
                    <span className="new-doc-preset-preview" aria-hidden="true">
                      <span
                        className="new-doc-preset-sheet export-preset-sheet"
                        style={{ width: box.width, height: box.height }}
                      >
                        <Icon size={15} aria-hidden="true" />
                      </span>
                    </span>
                    <span className="new-doc-preset-meta">
                      <span className="new-doc-preset-name">{item.name}</span>
                      <span className="new-doc-preset-dims num">{presetSummary(item.settings)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )
        )}

        {!(group === 'Saved' && items.length === 0) && (
          <div className={`new-doc-preview-box export-simple-preview ${group === 'Canvas' ? 'is-canvas' : ''}`}>
          <div className="export-simple-preview-stage">
            <ExportCanvasPreview
              image={p.previewImage}
              transparent={p.pageColor === null && !p.layout}
              ratio={previewRatio}
              stale={p.previewStale}
              layout={p.layout}
              compact={group !== 'Canvas'}
            />
          </div>
          <div className="export-simple-preview-side">
            {p.pages.length > 1 && p.settings.format !== 'pdfx4' && (
              <label className="export-simple-page-row">
                <span className="export-simple-page-label">Page</span>
                <select
                  className="new-doc-input export-simple-page-select"
                  aria-label="Page to export"
                  value={p.pageScope === 'all' ? 'all' : p.selectedPageId}
                  disabled={!!p.progress}
                  onChange={(e) => p.onPickPage(e.target.value)}
                >
                  {p.pages.map((pg, idx) => (
                    <option key={pg.id} value={pg.id}>{`${idx + 1} · ${pg.name}`}</option>
                  ))}
                  {p.settings.format !== 'pdf' && (
                    <option value="all">{`All pages (${p.pages.length})`}</option>
                  )}
                </select>
              </label>
            )}
            <span className="export-simple-summary num">
              {activeSummary}{p.deliveredKb ? ` · ${p.deliveredKb} KB` : ''}
            </span>
            {hasFixedFrame && (
              <label className="export-fit-check" data-tip="Scale artwork so nothing is cropped out">
                <input
                  type="checkbox"
                  checked={keepInside}
                  disabled={!!p.progress}
                  onChange={(e) => p.onPatch({ fitMode: e.target.checked ? 'contain' : 'cover' })}
                />
                <span>Keep content inside</span>
              </label>
            )}
            {p.instagramFit && (
              <button
                type="button"
                className="new-doc-chip-btn"
                disabled={!!p.progress}
                onClick={() => p.onPatch({ fitInstagram: true })}
              >
                Fit to 4:5
              </button>
            )}
              {p.settings.preset === 'instagram' && p.settings.fitInstagram && (
                <button
                  type="button"
                  className="new-doc-chip-btn is-active"
                  disabled={!!p.progress}
                  onClick={() => p.onPatch({ fitInstagram: false })}
                >
                  Use original ratio
                </button>
              )}
            </div>
          </div>
        )}

        {p.warnings.map((note) => (
          <p className="export-warn-note" role="note" key={note}>{note}</p>
        ))}
      </div>

      <div className="export-foot-wrap">
        {(errMsg || statusMsg) && (
          <div className="export-foot-msg">
            {errMsg && <p className="export-msg is-error" role="alert">{errMsg}</p>}
            {statusMsg && <p className="export-msg" role="status">{statusMsg}</p>}
          </div>
        )}
        <div className="new-doc-foot">
          <div className="new-doc-foot-name">
            <label htmlFor="export-name-simple">Name</label>
            <input
              id="export-name-simple"
              className="new-doc-input"
              aria-label="Name"
              placeholder={p.docName}
              value={p.filename}
              disabled={!!p.progress}
              onChange={(e) => p.setFilename(e.target.value)}
            />
          </div>
          <ExportFormatSelect
            value={p.settings.format}
            onChange={(format) => p.onPatch({ format, outputs: undefined })}
            compact
            placement="top-start"
          />
          {!hideBgSwatch && (
            <ExportBgSwatch
              background={p.pageColor}
              canTransparent={canTransparent}
              onChange={(bg) => p.onPatch({ background: bg })}
              placement="top-start"
            />
          )}
          {p.progress ? (
            <>
              <Button type="button" variant="ghost" size="md" onClick={p.onCancel}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" disabled>
                Preparing…
              </Button>
            </>
          ) : (
            <Button type="submit" variant="primary" size="md" disabled={!!p.invalid}>
              Export
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
