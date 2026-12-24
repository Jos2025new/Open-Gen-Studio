import type { DesignDoc } from '../../engine/types';
import type { FolderHandle } from '../../engine/design/exportFolder';
import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_PDF_PAGE,
  exportRows,
  type ExportFormat,
  type ExportSettings,
  type PdfPage,
  type TiffCompression,
} from '../../engine/design/exportSettings';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { Check, Folder, SlidersHorizontal, X } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { ExportFormatSelect } from './ExportPopups';
import { type ExportPageScope } from './ExportProBlocks';
import { InlineToggle } from './InlineControls';
import { OptionSelect } from './NewDocumentPopups';
import { PageThumb } from './PagesModule';

const QUALITY_LEVELS: ReadonlyArray<{ value: 'compress' | 'high' | 'limit'; label: string }> = [
  { value: 'compress', label: 'Compress' },
  { value: 'high', label: 'High' },
  { value: 'limit', label: 'Limit size' },
];
const QUALITY_MAP = { compress: 75, high: DEFAULT_JPEG_QUALITY };
const PDF_PAGE_OPTIONS: ReadonlyArray<{ value: 'screen' | 'paper' | 'print'; label: string }> = [
  { value: 'screen', label: 'Screen' },
  { value: 'paper', label: 'Paper' },
  { value: 'print', label: 'Print shop' },
];
const TEXT_OPTIONS: ReadonlyArray<{ value: 'fonts' | 'paths'; label: string }> = [
  { value: 'fonts', label: 'Embed fonts' },
  { value: 'paths', label: 'Convert to paths' },
];
const TIFF_COMPRESSION_OPTIONS: ReadonlyArray<{ value: TiffCompression; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'lzw', label: 'LZW' },
  { value: 'deflate', label: 'Deflate' },
];
const TIFF_CMYK_COMPRESSION_OPTIONS: ReadonlyArray<{ value: TiffCompression; label: string }> = [
  ...TIFF_COMPRESSION_OPTIONS,
  { value: 'jpeg', label: 'JPEG' },
];

export interface ExportAdvanceBlocksProps {
  doc: DesignDoc;
  filename: string;
  setFilename: (v: string) => void;
  multiOutputs: boolean;
  settings: ExportSettings;
  paper?: PdfPage;
  professional: boolean;
  hasText: boolean;
  targetChanged: boolean;
  picked: boolean;
  pixels: boolean;
  pageScope: ExportPageScope;
  setPageScope: (scope: ExportPageScope) => void;
  selectedPageId: string;
  setSelectedPageId: (id: string) => void;
  selectedPageIds: string[];
  setSelectedPageIds: (ids: string[]) => void;
  targetLayerId?: string;
  onSelectLayer: (layerId: string) => void;
  canChooseDest: boolean;
  folder?: FolderHandle;
  namesLine: string;
  invalid?: string;
  onPatch: (options: Partial<ExportSettings>) => void;
  onPickFolder: () => void;
  onClearFolder: () => void;
}

/** 'whole-objects' keeps what falls outside the page; the plain area cuts it there. */
type SelectionKind = 'objects' | 'whole-objects' | 'selection';

export function ExportScopeBlock(p: Pick<
  ExportAdvanceBlocksProps,
  | 'doc'
  | 'settings'
  | 'professional'
  | 'targetChanged'
  | 'picked'
  | 'pixels'
  | 'pageScope'
  | 'setPageScope'
  | 'selectedPageId'
  | 'setSelectedPageId'
  | 'selectedPageIds'
  | 'setSelectedPageIds'
  | 'targetLayerId'
  | 'onSelectLayer'
  | 'onPatch'
>) {
  const { settings } = p;
  const pages = pagesOf(p.doc);
  const multiPage = pages.length > 1;
  const activePage = activePageOf(p.doc);
  const visibleLayers = p.doc.layers.filter((l) => l.visible && l.type !== 'fx');
  const isPdfx = settings.format === 'pdfx4';
  const pagesTabActive = !isPdfx && (p.pageScope === 'all' || p.pageScope === 'single');
  const areaTab: 'canvas' | 'pages' | 'content' | 'selection' | 'layer' = isPdfx
    ? 'canvas'
    : pagesTabActive
      ? 'pages'
      : settings.area === 'objects'
        ? 'selection'
        : settings.area;
  const showPdfxOpts = isPdfx;

  const proTip = 'PDF/X-4 exports the full canvas at native size';
  const areaOptions: ReadonlyArray<{
    value: 'canvas' | 'pages' | 'content' | 'selection' | 'layer';
    label: string;
    disabled?: boolean;
    tip?: string;
  }> = [
    { value: 'canvas', label: 'Canvas' },
    { value: 'pages', label: multiPage ? `Pages (${pages.length})` : 'Pages', disabled: isPdfx, tip: proTip },
    { value: 'content', label: 'Drawing', disabled: isPdfx, tip: proTip },
    {
      value: 'selection',
      label: 'Selection',
      disabled: isPdfx || (!p.picked && !p.pixels && areaTab !== 'selection'),
      tip: isPdfx ? proTip : 'Select objects or an area first',
    },
    { value: 'layer', label: 'Layer', disabled: isPdfx, tip: proTip },
  ];

  const allChecked = pages.length > 0 && p.selectedPageIds.length === pages.length;

  function togglePageId(id: string) {
    const next = p.selectedPageIds.includes(id)
      ? p.selectedPageIds.filter((x) => x !== id)
      : [...p.selectedPageIds, id];
    p.setSelectedPageIds(next);
  }

  return (
    <div className="export-scope-bar">
      <div className="new-doc-cats export-area-tabs" role="tablist" aria-label="Export scope">
        {areaOptions.map((opt) => {
          const active = areaTab === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={opt.disabled}
              data-tip={opt.disabled ? opt.tip : undefined}
              className={`new-doc-cat-tab ${active ? 'is-active' : ''}`}
              onClick={() => {
                if (opt.disabled) return;
                if (opt.value === 'pages') {
                  p.setPageScope('all');
                  if (settings.format === 'pdf' || settings.format === 'pdfx4') {
                    p.onPatch({ format: 'png' });
                  }
                  return;
                }
                p.setPageScope('active-export');
                p.onPatch({
                  area: opt.value === 'selection' ? (p.picked || !p.pixels ? 'objects' : 'selection') : opt.value,
                });
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {!isPdfx && (
        <>

          {areaTab === 'pages' && (
            <div className="export-pages-panel pages-export-section">
              <div className="export-pages-head">
                <span className="new-doc-field-label">
                  Pages ({p.selectedPageIds.length} of {pages.length} selected)
                </span>
                <div className="export-pages-actions">
                  <button
                    type="button"
                    className={`new-doc-chip-btn ${allChecked ? 'is-active' : ''}`}
                    onClick={() => p.setSelectedPageIds(pages.map((pg) => pg.id))}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`new-doc-chip-btn ${p.selectedPageIds.length === 1 && p.selectedPageIds[0] === activePage.id ? 'is-active' : ''}`}
                    onClick={() => p.setSelectedPageIds([activePage.id])}
                  >
                    Active
                  </button>
                </div>
              </div>
              <div className="export-pages-grid" role="group" aria-label="Pages to export">
                {pages.map((pg) => {
                  const checked = p.selectedPageIds.includes(pg.id);
                  return (
                    <button
                      key={pg.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className={`export-page-row export-page-card ${checked ? 'is-checked' : ''}`}
                      data-tip={`${pg.name} · ${pg.width} × ${pg.height} px`}
                      onClick={() => togglePageId(pg.id)}
                    >
                      <span className="export-page-thumb-wrap">
                        <PageThumb doc={p.doc} page={pg} />
                        <span className={`export-page-dot ${checked ? 'is-checked' : ''}`} aria-hidden="true">
                          {checked && <Check size={9} strokeWidth={3} />}
                        </span>
                      </span>
                      <span className="export-page-name">{pg.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {areaTab === 'layer' && (
            <div className="new-doc-adv-row">
              {visibleLayers.length > 0 ? (
                <div className="new-doc-field is-grow">
                  <span className="new-doc-field-label">Layer ({visibleLayers.length})</span>
                  <OptionSelect
                    value={visibleLayers.some((l) => l.id === p.targetLayerId) ? p.targetLayerId! : visibleLayers[0].id}
                    ariaLabel="Target layer"
                    options={visibleLayers.map((l) => ({
                      value: l.id,
                      label: `${l.name} (${l.type})`,
                    }))}
                    onChange={p.onSelectLayer}
                  />
                </div>
              ) : (
                <p className="export-hint-text">No visible layers to export.</p>
              )}
            </div>
          )}

          {areaTab === 'selection' && p.picked && (
            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Selection</span>
                <OptionSelect<SelectionKind>
                  value={p.pageScope === 'objects' ? 'whole-objects' : settings.area === 'selection' ? 'selection' : 'objects'}
                  ariaLabel="Selection type"
                  options={[
                    { value: 'objects', label: 'Objects' },
                    { value: 'whole-objects', label: 'Whole objects, past the page edge' },
                    ...(p.pixels ? [{ value: 'selection' as const, label: 'Pixels' }] : []),
                  ]}
                  onChange={(kind) => {
                    const whole = kind === 'whole-objects';
                    p.setPageScope(whole ? 'objects' : 'active-export');
                    p.onPatch({ area: whole ? 'objects' : kind });
                  }}
                />
              </div>
            </div>
          )}

          {areaTab !== 'pages' && p.targetChanged && (
            <button
              type="button"
              className="new-doc-chip-btn"
              onClick={() => p.onPatch({ area: settings.area })}
            >
              Use current {settings.area === 'layer' ? 'layer' : settings.area === 'objects' ? 'objects' : 'selection'}
            </button>
          )}
        </>
      )}

      {showPdfxOpts && multiPage && (
        <div className="new-doc-adv-row">
          <div className="new-doc-field is-grow">
            <span className="new-doc-field-label">PDF pages</span>
            <OptionSelect<'active' | 'all'>
              value={settings.pdfxPages ?? 'active'}
              ariaLabel="PDF pages"
              options={[
                { value: 'active', label: `Active page (${activePage.name})` },
                { value: 'all', label: `All pages (${pages.length})` },
              ]}
              onChange={(pdfxPages) => p.onPatch({ pdfxPages })}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function ExportAdvanceBlocks(p: ExportAdvanceBlocksProps) {
  const optsPop = usePopover();
  const { settings, paper } = p;
  const rows = exportRows(settings);
  const has = (...formats: ExportFormat[]) => rows.some((r) => formats.includes(r.format));

  const pdfMode: 'screen' | 'paper' | 'print' = !paper ? 'screen' : settings.print ? 'print' : 'paper';
  const qualityLevel: 'compress' | 'high' | 'limit' =
    settings.maxKb !== undefined ? 'limit' : (settings.quality ?? DEFAULT_JPEG_QUALITY) < 90 ? 'compress' : 'high';
  const svg = settings.svg ?? {};

  const showQuality = has('jpg', 'webp');
  const showPdfOpts = has('pdf');
  const showSvgOpts = has('svg');
  const showTiffOpts = has('tiff16', 'tiff-cmyk');
  const isTiffCmyk = has('tiff-cmyk');
  const tiffCompression: TiffCompression =
    !isTiffCmyk && settings.tiffCompression === 'jpeg' ? 'lzw' : (settings.tiffCompression ?? 'lzw');
  const showFormatBlock = showQuality || showPdfOpts || showSvgOpts || showTiffOpts;
  const showPrefix = rows.length > 1 || !!settings.prefix;

  const formatOptionsContent = (
    <div className="export-fmt-opts-body">
      <div className="new-doc-block-head">
        <span className="new-doc-field-label">Format options</span>
      </div>

          {showQuality && (
            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Quality</span>
                <OptionSelect
                  value={qualityLevel}
                  ariaLabel="Quality"
                  options={QUALITY_LEVELS}
                  onChange={(lvl) =>
                    p.onPatch(
                      lvl === 'limit'
                        ? { maxKb: settings.maxKb ?? 500 }
                        : { maxKb: undefined, quality: QUALITY_MAP[lvl] },
                    )
                  }
                />
              </div>
              {qualityLevel === 'limit' && (
                <label className="new-doc-field">
                  <span className="new-doc-field-label">Max KB</span>
                  <input
                    className="new-doc-input new-doc-num"
                    aria-label="Max KB"
                    type="number"
                    min={1}
                    step={10}
                    value={settings.maxKb ?? 500}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (Number.isFinite(v) && v >= 1) p.onPatch({ maxKb: v });
                    }}
                  />
                </label>
              )}
            </div>
          )}

          {showPdfOpts && (
            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">PDF page</span>
                <OptionSelect
                  value={pdfMode}
                  ariaLabel="PDF page"
                  options={PDF_PAGE_OPTIONS}
                  onChange={(m) =>
                    p.onPatch({
                      pdf: m === 'screen' ? 'screen' : paper ?? DEFAULT_PDF_PAGE,
                      print: m === 'print' ? { bleedMm: 3, marks: false } : undefined,
                    })
                  }
                />
              </div>
            </div>
          )}

          {showTiffOpts && (
            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Compression</span>
                <OptionSelect
                  value={tiffCompression}
                  ariaLabel="TIFF compression"
                  options={isTiffCmyk ? TIFF_CMYK_COMPRESSION_OPTIONS : TIFF_COMPRESSION_OPTIONS}
                  onChange={(nextComp) => p.onPatch({ tiffCompression: nextComp })}
                />
              </div>
              {isTiffCmyk && tiffCompression === 'jpeg' && (
                <label className="new-doc-field">
                  <span className="new-doc-field-label">Quality</span>
                  <input
                    className="new-doc-input new-doc-num is-xs"
                    aria-label="TIFF JPEG quality"
                    type="number"
                    min={1}
                    max={100}
                    value={settings.tiffQuality ?? 85}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (Number.isFinite(v) && v >= 1 && v <= 100) p.onPatch({ tiffQuality: v });
                    }}
                  />
                </label>
              )}
            </div>
          )}

          {p.hasText && (showPdfOpts || showSvgOpts) && (
            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Text</span>
                <OptionSelect
                  value={settings.text ?? 'fonts'}
                  ariaLabel="Text"
                  options={TEXT_OPTIONS}
                  onChange={(text) => p.onPatch({ text })}
                />
              </div>
            </div>
          )}

          {showSvgOpts && (
            <div className="export-svg-grid">
              <label className="new-doc-field">
                <span className="new-doc-field-label">Decimals</span>
                <input
                  className="new-doc-input new-doc-num is-xs"
                  aria-label="Decimals"
                  type="number"
                  min={0}
                  max={6}
                  value={svg.decimals ?? 3}
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value));
                    if (Number.isFinite(v) && v >= 0 && v <= 6) p.onPatch({ svg: { ...svg, decimals: v } });
                  }}
                />
              </label>
              <InlineToggle
                label="Minify"
                checked={!!svg.minify}
                onChange={(minify) => p.onPatch({ svg: { ...svg, minify } })}
              />
              <InlineToggle
                label="Include title"
                checked={svg.metadata !== false}
                onChange={(metadata) => p.onPatch({ svg: { ...svg, metadata } })}
              />
              <InlineToggle
                label="Link brand logos"
                tip="Write vigente/<logo>.png links for Inkscape and sync the local brand-exports folder"
                checked={!!svg.linkBrandAssets}
                onChange={(linkBrandAssets) => p.onPatch({ svg: { ...svg, linkBrandAssets } })}
              />
            </div>
          )}
    </div>
  );

  return (
    <>

      <div className="export-output-bar">
        {showPrefix && (
          <label className="new-doc-field export-prefix-field">
            <span className="new-doc-field-label">Prefix</span>
            <input
              className="new-doc-input"
              aria-label="Prefix"
              maxLength={40}
              value={settings.prefix ?? ''}
              onChange={(e) => p.onPatch({ prefix: e.target.value || undefined })}
            />
          </label>
        )}

        <div className="export-path-row">
          {p.canChooseDest && (
            <div className="export-dest-controls">
              <button
                type="button"
                className="new-doc-select-btn is-compact export-folder-compact"
                aria-label={p.folder ? `Save to ${p.folder.name}` : 'Save to Downloads'}
                data-tip={p.folder ? `Folder: ${p.folder.name} (click to change)` : 'Choose folder'}
                onClick={p.onPickFolder}
              >
                <Folder size={13} aria-hidden="true" />
                <span className="export-folder-name">{p.folder ? p.folder.name : 'Downloads'}</span>
              </button>
              {p.folder && (
                <button
                  type="button"
                  className="new-doc-size-link"
                  aria-label="Use downloads"
                  data-tip="Use downloads"
                  onClick={p.onClearFolder}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <input
            className="new-doc-input export-path-name"
            aria-label="Name"
            placeholder={p.doc.name}
            value={p.filename}
            onChange={(e) => p.setFilename(e.target.value)}
          />

          {!p.multiOutputs && (
            <ExportFormatSelect
              value={settings.format}
              compact
              placement="top-start"
              onChange={(format) => p.onPatch({ format })}
            />
          )}

          {showFormatBlock && (
            <div className="export-ext-dd">
              <button
                ref={optsPop.ref}
                type="button"
                className={`new-doc-select-btn is-compact export-fmt-opts-btn ${optsPop.open ? 'is-open' : ''}`}
                aria-label="Format options"
                aria-expanded={optsPop.open}
                data-tip="Format options"
                onClick={optsPop.toggle}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
              </button>
              <Popover
                open={optsPop.open}
                anchor={optsPop.ref}
                onClose={optsPop.close}
                label="Format options"
                width={296}
                align="end"
                placement="top-start"
                boundarySelector=".export-dialog, .export-panel"
                className="new-doc-foot-pop export-fmt-opts-pop"
              >
                {formatOptionsContent}
              </Popover>
            </div>
          )}
        </div>

        {p.canChooseDest && p.folder && (
          <InlineToggle
            label="Subfolders by format"
            checked={!!settings.subfolders}
            onChange={(subfolders) => p.onPatch({ subfolders })}
          />
        )}

        {!p.invalid && (
          <p className="export-names-line num" data-testid="export-names">
            {p.namesLine}
          </p>
        )}
      </div>
    </>
  );
}
