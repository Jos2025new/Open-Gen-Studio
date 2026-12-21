import { useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { MAX_EXPORT_SIDE } from '../../engine/design/exportLimits';
import type { FolderHandle } from '../../engine/design/exportFolder';
import {
  exportRows,
  pageLayout,
  PDF_PAPERS,
  row,
  type CustomExportPreset,
  type ExportSettings,
  type PdfPage,
  type PdfPaper,
} from '../../engine/design/exportSettings';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { AspectGlyph } from '../composer/MediaControls';
import { Link2 } from '../ui/icons';
import { Button } from '../ui/primitives';
import { ExportAdvanceBlocks, type ExportPageScope } from './ExportAdvanceBlocks';
import { ExportRows, withRows } from './ExportFields';
import { ExportBgSwatch, ExportFormatSelect, ExportPresetDropdown } from './ExportPopups';
import { OptionSelect } from './NewDocumentPopups';

export type { ExportPageScope } from './ExportAdvanceBlocks';

const DPI_QUICK = [72, 150, 300] as const;
const PAPER_OPTIONS: ReadonlyArray<{ value: PdfPaper; label: string }> = Object.entries(PDF_PAPERS).map(
  ([paper, { label }]) => ({ value: paper as PdfPaper, label }),
);

export interface ExportAdvanceTabProps {
  doc: DesignDoc;
  filename: string;
  setFilename: (v: string) => void;
  choice: string;
  edited: boolean;
  own?: CustomExportPreset;
  custom: readonly CustomExportPreset[];
  settings: ExportSettings;
  targetChanged: boolean;
  picked: boolean;
  pixels: boolean;
  geometry?: { width: number; height: number; box: { w: number; h: number } };
  paper?: PdfPage;
  layout?: ReturnType<typeof pageLayout>;
  pageColor: string | null;
  professional: boolean;
  hasText: boolean;
  instagramFit: boolean;
  info: string;
  deliveredKb?: number;
  previewImage?: HTMLCanvasElement;
  previewStale: boolean;
  warnings: string[];
  namesLine: string;
  canChooseDest: boolean;
  folder?: FolderHandle;
  pageScope: ExportPageScope;
  setPageScope: (scope: ExportPageScope) => void;
  selectedPageId: string;
  setSelectedPageId: (id: string) => void;
  invalid?: string;
  error?: string;
  previewError?: string;
  progress?: string;
  status?: string;
  onSelectPreset: (id: string) => void;
  onPatch: (options: Partial<ExportSettings>) => void;
  onSavePreset: (name: string) => string | undefined;
  onDeletePreset: () => void;
  onPickFolder: () => void;
  onClearFolder: () => void;
  onExport: () => void;
  onCancel: () => void;
}

export function ExportAdvanceTab(p: ExportAdvanceTabProps) {
  const [presetMode, setPresetMode] = useState<'naming' | 'deleting'>();
  const [presetName, setPresetName] = useState('');
  const [presetErr, setPresetErr] = useState<string>();
  const [wDraft, setWDraft] = useState<string | null>(null);
  const [hDraft, setHDraft] = useState<string | null>(null);
  const [dpiDraft, setDpiDraft] = useState<string | null>(null);

  const { settings, geometry, paper } = p;
  const rows = exportRows(settings);
  const canTransparent = rows.some((r) => r.format === 'png' || r.format === 'webp' || r.format === 'svg');
  const pages = pagesOf(p.doc);
  const multiPage = pages.length > 1;
  const activePage = activePageOf(p.doc);
  const multiOutputs = !!settings.outputs?.length;
  const box = geometry?.box;
  const dpiVal = geometry && box && box.w > 0 ? Math.round((96 * geometry.width) / box.w) : 96;

  const toWidth = (w: number) => {
    const px = Math.min(MAX_EXPORT_SIDE, Math.max(1, Math.round(w)));
    p.onPatch({ size: 'width', pixels: px });
  };

  const errMsg = p.invalid || p.error || p.previewError;
  const statusMsg = p.progress || p.status;

  const footerSummary = p.pageScope === 'all'
    ? `All ${pages.length} pages · ${p.folder ? 'Folder' : 'ZIP'}`
    : p.pageScope === 'single'
      ? `${pages.find((pg) => pg.id === p.selectedPageId)?.name ?? activePage.name} · 1 file`
      : p.pageScope === 'objects'
        ? 'Selected objects · 1 file'
        : p.info || 'Export';

  return (
    <form
      noValidate
      className="export-tab-form export-adv-wrap"
      onSubmit={(e) => {
        e.preventDefault();
        p.onExport();
      }}
    >
      <div className="new-doc-body">
        <fieldset disabled={!!p.progress} className="export-fieldset">
          {/* Row 1: Name + inline Save/Delete preset */}
          <div className="new-doc-adv-row export-top-row">
            <label className="new-doc-field new-doc-name-field">
              <span className="new-doc-field-label">Name</span>
              <input
                className="new-doc-input"
                aria-label="Name"
                placeholder={p.doc.name}
                value={p.filename}
                onChange={(e) => p.setFilename(e.target.value)}
              />
            </label>

            <div className="export-preset-actions">
              {presetMode === 'naming' ? (
                <div className="export-preset-inline">
                  <input
                    className="new-doc-input export-preset-name-input"
                    aria-label="Preset name"
                    placeholder="Preset name"
                    maxLength={60}
                    value={presetName}
                    onChange={(e) => {
                      setPresetName(e.target.value);
                      setPresetErr(undefined);
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setPresetMode(undefined);
                      setPresetErr(undefined);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!presetName.trim()}
                    onClick={() => {
                      const problem = p.onSavePreset(presetName.trim());
                      if (problem) setPresetErr(problem);
                      else {
                        setPresetName('');
                        setPresetMode(undefined);
                      }
                    }}
                  >
                    Save preset
                  </Button>
                </div>
              ) : presetMode === 'deleting' && p.own ? (
                <div className="export-preset-inline">
                  <span className="export-preset-confirm">Delete “{p.own.name}”?</span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPresetMode(undefined)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      p.onDeletePreset();
                      setPresetMode(undefined);
                    }}
                  >
                    Delete preset
                  </Button>
                </div>
              ) : (
                <div className="export-preset-inline">
                  {p.own && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setPresetMode('deleting')}>
                      Delete preset
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="secondary" onClick={() => setPresetMode('naming')}>
                    Save as preset
                  </Button>
                </div>
              )}
              {presetErr && <p className="export-msg is-error" role="alert">{presetErr}</p>}
            </div>
          </div>

          {/* 2-Column Core Split */}
          <div className="new-doc-adv-split">
            <div className="new-doc-adv-left">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Preset</span>
                <ExportPresetDropdown
                  value={p.choice}
                  edited={p.edited}
                  custom={p.custom}
                  onSelect={p.onSelectPreset}
                />
              </div>

              <div className="new-doc-preview-box export-preview-box" aria-label="Preview">
                <ExportCanvasPreview
                  transparent={p.pageColor === null}
                  ratio={p.layout ? p.layout.pageWidth / p.layout.pageHeight : geometry ? geometry.width / geometry.height : 1}
                  image={p.invalid ? undefined : p.previewImage}
                  stale={p.previewStale}
                  layout={p.layout}
                />
                <div className="new-doc-preview-bar">
                  {!p.professional && (
                    <div className="new-doc-preview-bg-slot">
                      <ExportBgSwatch
                        background={p.pageColor}
                        canTransparent={canTransparent}
                        onChange={(bg) => p.onPatch({ background: bg })}
                        placement="bottom-start"
                        showHex
                      />
                    </div>
                  )}
                  <div className="new-doc-preview-caption num">
                    <span>{p.info || '—'}{p.deliveredKb ? ` · ${p.deliveredKb.toLocaleString()} KB` : ''}</span>
                  </div>
                </div>
              </div>

              {p.warnings.map((note) => (
                <p className="export-warn-note" role="note" key={note}>{note}</p>
              ))}
            </div>

            <div className="new-doc-adv-right">
              {!multiOutputs && (
                <div className="new-doc-field">
                  <span className="new-doc-field-label">Format</span>
                  <ExportFormatSelect
                    value={settings.format}
                    onChange={(format) => p.onPatch({ format })}
                  />
                </div>
              )}

              {p.professional && (
                <p className="export-hint-text">
                  {settings.format === 'pdfx4' && multiPage && settings.pdfxPages === 'all'
                    ? `All ${pages.length} pages · native sizes · single PDF/X-4`
                    : multiPage
                      ? `${activePage.name} · native size · single file`
                      : 'Full canvas · native size · single file'}
                </p>
              )}

              {!p.professional && geometry && !paper && !multiOutputs && (
                <div className="new-doc-field">
                  <span className="new-doc-field-label">Size (px)</span>
                  <div className="new-doc-size-group">
                    <input
                      className="new-doc-input new-doc-num"
                      aria-label="Export width"
                      type="number"
                      min={1}
                      max={MAX_EXPORT_SIDE}
                      value={wDraft ?? String(geometry.width)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const n = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(n) && n >= 1) {
                          setWDraft(null);
                          toWidth(n);
                        } else {
                          setWDraft(raw);
                        }
                      }}
                      onBlur={() => setWDraft(null)}
                    />
                    <span
                      className="new-doc-size-link is-active"
                      aria-label="Aspect ratio locked"
                      data-tip="Width and height keep target aspect ratio"
                    >
                      <Link2 size={13} aria-hidden="true" />
                    </span>
                    <input
                      className="new-doc-input new-doc-num"
                      aria-label="Export height"
                      type="number"
                      min={1}
                      max={MAX_EXPORT_SIDE}
                      value={hDraft ?? String(geometry.height)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const n = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(n) && n >= 1 && box) {
                          setHDraft(null);
                          toWidth((n * box.w) / box.h);
                        } else {
                          setHDraft(raw);
                        }
                      }}
                      onBlur={() => setHDraft(null)}
                    />
                  </div>
                </div>
              )}

              {!p.professional && paper && (
                <div className="new-doc-adv-row">
                  <div className="new-doc-field is-grow">
                    <span className="new-doc-field-label">Paper</span>
                    <OptionSelect
                      value={paper.paper}
                      options={PAPER_OPTIONS}
                      ariaLabel="Paper"
                      onChange={(nextPaper) => p.onPatch({ pdf: { ...paper, paper: nextPaper } })}
                    />
                  </div>
                  <div className="new-doc-field">
                    <span className="new-doc-field-label">Orientation</span>
                    <div className="new-doc-inline-group" role="group" aria-label="Orientation">
                      <button
                        type="button"
                        className={`new-doc-orient-btn ${paper.orientation === 'portrait' ? 'is-active' : ''}`}
                        aria-label="Portrait"
                        aria-pressed={paper.orientation === 'portrait'}
                        data-tip="Portrait"
                        onClick={() => p.onPatch({ pdf: { ...paper, orientation: 'portrait' } })}
                      >
                        <AspectGlyph value="9:16" size={14} />
                      </button>
                      <button
                        type="button"
                        className={`new-doc-orient-btn ${paper.orientation === 'landscape' ? 'is-active' : ''}`}
                        aria-label="Landscape"
                        aria-pressed={paper.orientation === 'landscape'}
                        data-tip="Landscape"
                        onClick={() => p.onPatch({ pdf: { ...paper, orientation: 'landscape' } })}
                      >
                        <AspectGlyph value="16:9" size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!p.professional && !paper && (
                <div className="new-doc-field">
                  <span className="new-doc-field-label">Scales</span>
                  {multiOutputs ? (
                    <div className="export-scales-rows">
                      <ExportRows rows={rows} onChange={(next) => p.onPatch(withRows(next))} />
                    </div>
                  ) : (
                    <div className="new-doc-inline-group" role="group" aria-label="Export scales">
                      {[1, 2].map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={`new-doc-chip-btn num ${settings.size === s ? 'is-active' : ''}`}
                          aria-pressed={settings.size === s}
                          onClick={() => p.onPatch({ size: s, pixels: undefined })}
                        >
                          {s}×
                        </button>
                      ))}
                      <button
                        type="button"
                        className="new-doc-chip-btn"
                        onClick={() =>
                          p.onPatch({
                            outputs: [
                              row(typeof settings.size === 'number' ? settings.size : 1, settings.format),
                              row(2, settings.format, '@2x'),
                            ],
                            preset: undefined,
                          })
                        }
                      >
                        + Add scale
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!p.professional && geometry && !paper && !multiOutputs && (
                <div className="new-doc-field">
                  <span className="new-doc-field-label">DPI</span>
                  <div className="new-doc-inline-group">
                    <input
                      className="new-doc-input new-doc-num is-xs"
                      aria-label="Export DPI"
                      type="number"
                      min={1}
                      max={2400}
                      value={dpiDraft ?? String(dpiVal)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const n = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(n) && n >= 1 && box) {
                          setDpiDraft(null);
                          toWidth((n * box.w) / 96);
                        } else {
                          setDpiDraft(raw);
                        }
                      }}
                      onBlur={() => setDpiDraft(null)}
                    />
                    {DPI_QUICK.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`new-doc-chip-btn num ${dpiVal === d ? 'is-active' : ''}`}
                        aria-pressed={dpiVal === d}
                        onClick={() => {
                          if (box) toWidth((d * box.w) / 96);
                        }}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {p.instagramFit && (
                <button
                  type="button"
                  className="new-doc-chip-btn"
                  onClick={() => p.onPatch({ fitInstagram: true })}
                >
                  Fit to 4:5
                </button>
              )}
              {settings.preset === 'instagram' && settings.fitInstagram && (
                <button
                  type="button"
                  className="new-doc-chip-btn is-active"
                  onClick={() => p.onPatch({ fitInstagram: false })}
                >
                  Use original ratio
                </button>
              )}
            </div>
          </div>

          <ExportAdvanceBlocks
            doc={p.doc}
            settings={settings}
            paper={paper}
            professional={p.professional}
            hasText={p.hasText}
            targetChanged={p.targetChanged}
            picked={p.picked}
            pixels={p.pixels}
            pageScope={p.pageScope}
            setPageScope={p.setPageScope}
            selectedPageId={p.selectedPageId}
            setSelectedPageId={p.setSelectedPageId}
            canChooseDest={p.canChooseDest}
            folder={p.folder}
            namesLine={p.namesLine}
            invalid={p.invalid}
            onPatch={p.onPatch}
            onPickFolder={p.onPickFolder}
            onClearFolder={p.onClearFolder}
          />
        </fieldset>
      </div>

      <div className="export-foot-wrap">
        {(errMsg || statusMsg) && (
          <div className="export-foot-msg">
            {errMsg && <p className="export-msg is-error" role="alert">{errMsg}</p>}
            {statusMsg && <p className="export-msg" role="status">{statusMsg}</p>}
          </div>
        )}
        <div className="new-doc-foot">
          <span className="new-doc-foot-summary num">{footerSummary}</span>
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

function ExportCanvasPreview({
  image,
  transparent,
  ratio,
  stale,
  layout,
}: {
  image?: HTMLCanvasElement;
  transparent: boolean;
  ratio: number;
  stale: boolean;
  layout?: ReturnType<typeof pageLayout>;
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
    <div className={`design-export-frame export-preview-frame${stale ? ' is-stale' : ''}`} aria-busy={stale}>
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
