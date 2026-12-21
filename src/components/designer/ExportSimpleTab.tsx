import { useState } from 'react';
import {
  BUILTIN_EXPORTS,
  exportRows,
  type CustomExportPreset,
  type ExportSettings,
} from '../../engine/design/exportSettings';
import { Button } from '../ui/primitives';
import { EXPORT_GROUPS, ExportBgSwatch, presetIcon, presetSummary, type ExportGroupTab } from './ExportPopups';

export interface ExportSimpleTabProps {
  docName: string;
  filename: string;
  setFilename: (v: string) => void;
  choice: string;
  settings: ExportSettings;
  custom: readonly CustomExportPreset[];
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

function initialGroupFor(choice: string, custom: readonly CustomExportPreset[]): ExportGroupTab {
  const builtin = BUILTIN_EXPORTS.find((p) => p.id === choice);
  if (builtin) return builtin.group as ExportGroupTab;
  if (custom.some((p) => p.id === choice)) return 'Saved';
  return 'Share';
}

export function ExportSimpleTab(p: ExportSimpleTabProps) {
  const [group, setGroup] = useState<ExportGroupTab>(() => initialGroupFor(p.choice, p.custom));

  const items = group === 'Saved'
    ? p.custom.map((item) => ({ id: item.id, name: item.name, settings: item.settings }))
    : BUILTIN_EXPORTS.filter((item) => item.group === group).map((item) => ({
      id: item.id,
      name: item.name,
      settings: item.settings,
    }));

  const rows = exportRows(p.settings);
  const canTransparent = rows.some((r) => r.format === 'png' || r.format === 'webp' || r.format === 'svg');
  const activeSummary = presetSummary(p.settings);
  const showIgFit = p.instagramFit || (p.settings.preset === 'instagram' && p.settings.fitInstagram);
  const errMsg = p.invalid || p.error || p.previewError;
  const statusMsg = p.progress || p.status;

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
          {EXPORT_GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              className={`new-doc-cat-tab ${group === g ? 'is-active' : ''}`}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>

        {group === 'Saved' && items.length === 0 ? (
          <div className="new-doc-empty-tab">
            No saved presets yet. Configure an export in Advance and save it as a preset.
          </div>
        ) : (
          <div className="new-doc-preset-rail" role="listbox" aria-label="Export presets">
            {items.map((item) => {
              const selected = p.choice === item.id;
              const Icon = presetIcon(item.id, item.settings.format);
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
                    <span className="new-doc-kit-glyph">
                      <Icon size={22} aria-hidden="true" />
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
        )}

        {(showIgFit || activeSummary) && (
          <div className="export-simple-meta">
            <span className="export-simple-summary num">{activeSummary}</span>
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
          {!p.professional && (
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
