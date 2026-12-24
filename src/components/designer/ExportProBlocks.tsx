import type { DesignDoc } from '../../engine/types';
import {
  PDF_PAPERS,
  type ExportSettings,
  type PdfPage,
  type PdfPaper,
} from '../../engine/design/exportSettings';
import { profileSummaryOf } from '../../engine/color/profiles';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { AspectGlyph } from '../composer/MediaControls';
import { FORMAT_INFO } from './ExportFields';
import { InlineToggle } from './InlineControls';
import { OptionSelect } from './NewDocumentPopups';

export type ExportPageScope = 'active-export' | 'all' | 'single' | 'objects';

const DPI_QUICK = [72, 150, 300] as const;
const PAPER_OPTIONS: ReadonlyArray<{ value: PdfPaper; label: string }> = Object.entries(PDF_PAPERS).map(
  ([paper, { label }]) => ({ value: paper as PdfPaper, label }),
);
const EXR_OPTIONS: ReadonlyArray<{ value: 'master' | 'rendered'; label: string }> = [
  { value: 'master', label: 'Scene-linear master' },
  { value: 'rendered', label: 'Rendered view' },
];
const PDFX_COLOR_OPTIONS: ReadonlyArray<{ value: 'managed' | 'cmyk'; label: string }> = [
  { value: 'managed', label: 'Managed RGB and CMYK' },
  { value: 'cmyk', label: 'Convert RGB to CMYK' },
];

export function ExportProSpecs({
  doc,
  settings,
  pageScope = 'active-export',
  selectedPageCount,
  onPatch,
}: {
  doc: DesignDoc;
  settings: ExportSettings;
  pageScope?: ExportPageScope;
  selectedPageCount?: number;
  onPatch: (options: Partial<ExportSettings>) => void;
}) {
  const pages = pagesOf(doc);
  const multiPage = pages.length > 1;
  const activePage = activePageOf(doc);
  const workingProfileName =
    profileSummaryOf(doc.color?.workingProfile ?? 'builtin:srgb', doc.color?.profileDeps)?.name ?? 'sRGB';
  const proInfo = FORMAT_INFO[settings.format];
  const bleedMm = settings.pdfxBleedMm ?? 3;
  const marks = !!settings.pdfxMarks;
  const tiffComp = (settings.tiffCompression ?? 'lzw').toUpperCase();
  const scaleText = typeof settings.size === 'number' ? `${settings.size}×` : settings.pixels ? `${settings.pixels} px` : '1×';
  const areaText = pageScope === 'all'
    ? `${selectedPageCount ?? pages.length} pages`
    : pageScope === 'single'
      ? 'Single page'
      : pageScope === 'objects'
        ? 'Whole objects'
        : settings.area === 'content'
          ? 'Drawing'
          : settings.area === 'layer'
            ? 'Layer'
            : settings.area === 'selection' || settings.area === 'objects'
              ? 'Selection'
              : multiPage
                ? activePage.name
                : 'Full canvas';

  return (
    <div className="export-pro-specs">
      <div className="new-doc-field">
        <span className="new-doc-field-label">Format &amp; Scope</span>
        <div className="export-pro-card">
          <span className="export-pro-title">{proInfo?.label ?? settings.format.toUpperCase()}</span>
          <span className="export-hint-text">
            {settings.format === 'pdfx4'
              ? (multiPage && settings.pdfxPages === 'all'
                  ? `All ${pages.length} pages · native sizes · single PDF/X-4`
                  : multiPage
                    ? `${activePage.name} · native size · single file`
                    : 'Full canvas · native size · single file')
              : `${areaText} · ${scaleText}${settings.format === 'tiff16' || settings.format === 'tiff-cmyk' ? ` · ${tiffComp}` : ''}`}
          </span>
        </div>
      </div>

      {settings.format === 'pdfx4' && (
        <>
          <div className="new-doc-field">
            <span className="new-doc-field-label">PDF color</span>
            <OptionSelect
              value={settings.pdfxColorMode ?? 'managed'}
              ariaLabel="PDF color"
              options={PDFX_COLOR_OPTIONS}
              onChange={(pdfxColorMode) => onPatch({ pdfxColorMode })}
            />
          </div>
          <div className="new-doc-adv-row">
            <label className="new-doc-field">
              <span className="new-doc-field-label">Bleed (mm)</span>
              <input
                className="new-doc-input new-doc-num is-xs"
                aria-label="PDF/X-4 bleed"
                type="number"
                min={0}
                max={25}
                step={0.5}
                value={bleedMm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0 && v <= 25) onPatch({ pdfxBleedMm: v });
                }}
              />
            </label>
            <div className="export-toggle-wrap">
              <InlineToggle
                label="Crop marks"
                checked={marks}
                onChange={(pdfxMarks) => onPatch({ pdfxMarks })}
              />
            </div>
          </div>
        </>
      )}

      {settings.format.startsWith('exr') && (
        <div className="new-doc-field">
          <span className="new-doc-field-label">Output</span>
          <OptionSelect
            value={settings.renderMode ?? 'master'}
            ariaLabel="EXR output"
            options={EXR_OPTIONS}
            onChange={(renderMode) => onPatch({ renderMode })}
          />
        </div>
      )}

      <div className="new-doc-field">
        <span className="new-doc-field-label">Color profile</span>
        <p className="export-hint-text">
          {settings.format === 'pdfx4'
            ? `PDF/X-4 · FOGRA39 output intent · ${bleedMm} mm bleed${marks ? ' · crop marks' : ''}`
            : settings.format === 'tiff-cmyk'
              ? `CMYK 8-bit · FOGRA39 · ${tiffComp} · alpha removed`
              : settings.format === 'tiff16'
                ? `Working profile: ${workingProfileName} · ${proInfo?.detail ?? '16-bit RGBA TIFF'} · ${tiffComp}`
                : settings.format.startsWith('exr')
                  ? `Working profile: ${workingProfileName} · linear RGB`
                  : `Working profile: ${workingProfileName} · ${proInfo?.detail ?? 'rendered RGB'}`}
        </p>
      </div>
    </div>
  );
}

export function ExportPaperControls({
  paper,
  settings,
  onPatch,
}: {
  paper: PdfPage;
  settings: ExportSettings;
  onPatch: (options: Partial<ExportSettings>) => void;
}) {
  return (
    <>
      <div className="new-doc-adv-row">
        <div className="new-doc-field is-grow">
          <span className="new-doc-field-label">Paper</span>
          <OptionSelect
            value={paper.paper}
            options={PAPER_OPTIONS}
            ariaLabel="Paper"
            onChange={(nextPaper) => onPatch({ pdf: { ...paper, paper: nextPaper } })}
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
              onClick={() => onPatch({ pdf: { ...paper, orientation: 'portrait' } })}
            >
              <AspectGlyph value="9:16" size={14} />
            </button>
            <button
              type="button"
              className={`new-doc-orient-btn ${paper.orientation === 'landscape' ? 'is-active' : ''}`}
              aria-label="Landscape"
              aria-pressed={paper.orientation === 'landscape'}
              data-tip="Landscape"
              onClick={() => onPatch({ pdf: { ...paper, orientation: 'landscape' } })}
            >
              <AspectGlyph value="16:9" size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="new-doc-field">
        <span className="new-doc-field-label">Raster resolution (PPI)</span>
        <div className="new-doc-inline-group">
          <input
            className="new-doc-input new-doc-num is-xs"
            aria-label="Raster resolution"
            type="number"
            min={72}
            max={600}
            value={settings.ppi ?? 300}
            onChange={(e) => {
              const v = Math.round(Number(e.target.value));
              if (Number.isFinite(v) && v >= 72 && v <= 600) onPatch({ ppi: v });
            }}
          />
          {DPI_QUICK.map((d) => (
            <button
              key={d}
              type="button"
              className={`new-doc-chip-btn num ${(settings.ppi ?? 300) === d ? 'is-active' : ''}`}
              aria-pressed={(settings.ppi ?? 300) === d}
              onClick={() => onPatch({ ppi: d })}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {settings.print && (
        <div className="new-doc-adv-row">
          <label className="new-doc-field">
            <span className="new-doc-field-label">Bleed (mm)</span>
            <input
              className="new-doc-input new-doc-num is-xs"
              aria-label="Bleed"
              type="number"
              min={0}
              max={25}
              step={0.5}
              value={settings.print.bleedMm}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0 && v <= 25) {
                  onPatch({ print: { ...settings.print!, bleedMm: v } });
                }
              }}
            />
          </label>
          <div className="export-toggle-wrap">
            <InlineToggle
              label="Crop marks"
              checked={settings.print.marks}
              onChange={(marks) => onPatch({ print: { ...settings.print!, marks } })}
            />
          </div>
        </div>
      )}
    </>
  );
}
