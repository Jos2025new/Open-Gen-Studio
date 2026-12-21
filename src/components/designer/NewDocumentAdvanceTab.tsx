import { useState } from 'react';
import type { ColorPrecision } from '../../engine/color/types';
import type {
  DocColorSpaceChoice,
  DocMarginsPx,
  NewDocPageLayout,
  StarterLayerType,
} from '../../engine/design/createConfiguredDoc';
import type { RecentDocPreset } from '../../engine/design/pagePresets';
import type { PageUnit } from '../../engine/design/pageUnits';
import { AspectGlyph } from '../composer/MediaControls';
import { BookOpen, Info, LayoutGrid, Link2, Link2Off, MoreHorizontal, Plus, Tag } from '../ui/icons';
import { Button } from '../ui/primitives';
import { AdvancePresetDropdown, BgColorControls, ColorTagSwatches, OptionSelect } from './NewDocumentPopups';
import { NewDocumentPreview } from './NewDocumentPreview';

function SideBySideIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="3" width="5.5" height="10" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9" y="3" width="5.5" height="10" rx="1" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function ScrollPagesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="3" y="1.5" width="10" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="3" y="9" width="10" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

const DPI_QUICK = [72, 150, 300] as const;

const RES_PRIMARY = [
  { label: '1K', px: 1024 },
  { label: '2K', px: 2048 },
  { label: '4K', px: 4096 },
] as const;

const RES_EXTRA = [
  { label: '6K', px: 6144 },
  { label: '8K', px: 8192 },
] as const;

const UNIT_OPTIONS: ReadonlyArray<{ value: PageUnit; label: string }> = [
  { value: 'px', label: 'px' },
  { value: 'mm', label: 'mm' },
  { value: 'in', label: 'in' },
];

const COLOR_SPACE_OPTIONS: ReadonlyArray<{ value: DocColorSpaceChoice; label: string }> = [
  { value: 'srgb', label: 'sRGB' },
  { value: 'display-p3', label: 'Display P3' },
  { value: 'cmyk', label: 'CMYK (FOGRA39)' },
];

const PRECISION_OPTIONS: ReadonlyArray<{ value: ColorPrecision; label: string }> = [
  { value: '8-bit', label: '8-bit' },
  { value: '16-bit', label: '16-bit' },
  { value: '32-bit-float', label: '32-bit' },
];

const LAYER_TYPE_OPTIONS: ReadonlyArray<{ id: StarterLayerType; label: string }> = [
  { id: 'raster', label: 'Raster' },
  { id: 'vector', label: 'Vector' },
  { id: 'text', label: 'Text' },
];

export interface NewDocumentAdvanceTabProps {
  name: string;
  setName: (v: string) => void;
  autoPlaceholder: string;
  colorTag: string;
  setColorTag: (v: string) => void;
  advPresetId: string;
  recentPresets: RecentDocPreset[];
  onSelectPreset: (id: string) => void;
  wStr: string;
  hStr: string;
  onWidthChange: (v: string) => void;
  onHeightChange: (v: string) => void;
  sizeLinked: boolean;
  onToggleSizeLinked: () => void;
  unit: PageUnit;
  onUnitChange: (v: PageUnit) => void;
  background: string | null;
  setBackground: (v: string | null) => void;
  dpiStr: string;
  setDpiStr: (v: string) => void;
  dpiVal: number;
  longSidePx: number;
  onScaleToLongSide: (targetMax: number) => void;
  colorSpace: DocColorSpaceChoice;
  setColorSpace: (v: DocColorSpaceChoice) => void;
  precision: ColorPrecision;
  setPrecision: (v: ColorPrecision) => void;
  isLandscape: boolean;
  isPortrait: boolean;
  onSetOrientation: (target: 'landscape' | 'portrait') => void;
  pageCountStr: string;
  setPageCountStr: (v: string) => void;
  startPageStr: string;
  setStartPageStr: (v: string) => void;
  pageLayout: NewDocPageLayout;
  setPageLayout: (v: NewDocPageLayout) => void;
  pageGapStr: string;
  setPageGapStr: (v: string) => void;
  gridColsStr: string;
  setGridColsStr: (v: string) => void;
  marginTopStr: string;
  marginBottomStr: string;
  marginLeftStr: string;
  marginRightStr: string;
  marginsLinked: boolean;
  onToggleMarginsLinked: () => void;
  onMarginChange: (side: 'top' | 'bottom' | 'left' | 'right', v: string) => void;
  totalLayers: number;
  onTotalLayersChange: (v: string) => void;
  layerCounts: Record<StarterLayerType, number>;
  onLayerTypeCountChange: (type: StarterLayerType, nextCount: number | ((cur: number) => number)) => void;
  startLayerStr: string;
  setStartLayerStr: (v: string) => void;
  layerMax: number;
  validAdvanceSize: boolean;
  rawPxW: number;
  rawPxH: number;
  pxW: number;
  pxH: number;
  previewMarginsPx: DocMarginsPx;
  onSubmit: () => void;
}

export function NewDocumentAdvanceTab(p: NewDocumentAdvanceTabProps) {
  const [showMoreRes, setShowMoreRes] = useState(false);
  const [layerDraft, setLayerDraft] = useState<string | null>(null);

  return (
    <form
      noValidate
      className="new-doc-body-wrap"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        p.onSubmit();
      }}
    >
      <div className="new-doc-body">
        {/* Row 1: Name + Color tag */}
        <div className="new-doc-adv-row">
          <label className="new-doc-field new-doc-name-field">
            <span className="new-doc-field-label">Name</span>
            <input
              className="new-doc-input"
              aria-label="Document name"
              placeholder={p.autoPlaceholder}
              value={p.name}
              onChange={(e) => p.setName(e.target.value)}
            />
          </label>

          <div className="new-doc-field">
            <span className="new-doc-field-label">
              <Tag size={12} aria-hidden="true" />
              Color tag
            </span>
            <ColorTagSwatches colorTag={p.colorTag} setColorTag={p.setColorTag} />
          </div>
        </div>

        {/* Split 2-column core: Left (Preset + Live Preview) | Right (Size, Bg, DPI, Res, Color, Orientation) */}
        <div className="new-doc-adv-split">
          <div className="new-doc-adv-left">
            <div className="new-doc-field">
              <span className="new-doc-field-label">Preset</span>
              <AdvancePresetDropdown
                value={p.advPresetId}
                recentPresets={p.recentPresets}
                onSelect={p.onSelectPreset}
              />
            </div>

            <NewDocumentPreview
              width={p.validAdvanceSize ? p.rawPxW : 1}
              height={p.validAdvanceSize ? p.rawPxH : 1}
              pxW={p.pxW}
              pxH={p.pxH}
              background={p.background}
              colorTag={p.colorTag}
              pageCount={Number(p.pageCountStr) || 1}
              startPage={Number(p.startPageStr) || 1}
              pageLayout={p.pageLayout}
              gridCols={Number(p.gridColsStr) || 2}
              marginsPx={p.previewMarginsPx}
              bgSlot={<BgColorControls background={p.background} setBackground={p.setBackground} />}
            />
          </div>

          <div className="new-doc-adv-right">
            <div className="new-doc-field">
              <span className="new-doc-field-label">Custom size</span>
              <div className="new-doc-size-group">
                <input
                  className="new-doc-input new-doc-num"
                  aria-label="New document width"
                  type="number"
                  min="0.01"
                  step="any"
                  value={p.wStr}
                  onChange={(e) => p.onWidthChange(e.target.value)}
                />
                <button
                  type="button"
                  className={`new-doc-size-link ${p.sizeLinked ? 'is-active' : ''}`}
                  aria-label={p.sizeLinked ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                  aria-pressed={p.sizeLinked}
                  data-tip={p.sizeLinked ? 'Aspect ratio linked (click to unlock)' : 'Link width & height ratio'}
                  onClick={p.onToggleSizeLinked}
                >
                  {p.sizeLinked ? <Link2 size={13} aria-hidden="true" /> : <Link2Off size={13} aria-hidden="true" />}
                </button>
                <input
                  className="new-doc-input new-doc-num"
                  aria-label="New document height"
                  type="number"
                  min="0.01"
                  step="any"
                  value={p.hStr}
                  onChange={(e) => p.onHeightChange(e.target.value)}
                />
                <OptionSelect
                  value={p.unit}
                  options={UNIT_OPTIONS}
                  ariaLabel="New document unit"
                  onChange={p.onUnitChange}
                  compact
                />
              </div>
            </div>

            <div className="new-doc-field">
              <span className="new-doc-field-label">Resolution</span>
              <div className="new-doc-inline-group" role="group" aria-label="Resolution scale">
                {RES_PRIMARY.map((r) => (
                  <button
                    key={r.label}
                    type="button"
                    className={`new-doc-chip-btn ${p.longSidePx === r.px ? 'is-active' : ''}`}
                    aria-pressed={p.longSidePx === r.px}
                    data-tip={`Scale longest side to ${r.px} px keeping aspect ratio`}
                    onClick={() => p.onScaleToLongSide(r.px)}
                  >
                    {r.label}
                  </button>
                ))}
                {showMoreRes ? (
                  RES_EXTRA.map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      className={`new-doc-chip-btn ${p.longSidePx === r.px ? 'is-active' : ''}`}
                      aria-pressed={p.longSidePx === r.px}
                      data-tip={`Scale longest side to ${r.px} px keeping aspect ratio`}
                      onClick={() => p.onScaleToLongSide(r.px)}
                    >
                      {r.label}
                    </button>
                  ))
                ) : (
                  <button
                    type="button"
                    className="new-doc-chip-btn new-doc-chip-plus"
                    aria-label="More resolutions (6K, 8K)"
                    data-tip="Show 6K and 8K"
                    onClick={() => setShowMoreRes(true)}
                  >
                    <Plus size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="new-doc-field">
              <span className="new-doc-field-label">DPI</span>
              <div className="new-doc-inline-group">
                <input
                  className="new-doc-input new-doc-num is-xs"
                  aria-label="Document DPI"
                  type="number"
                  min={1}
                  max={2400}
                  value={p.dpiStr}
                  onChange={(e) => p.setDpiStr(e.target.value)}
                />
                {DPI_QUICK.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`new-doc-chip-btn num ${p.dpiVal === d ? 'is-active' : ''}`}
                    aria-pressed={p.dpiVal === d}
                    onClick={() => p.setDpiStr(String(d))}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="new-doc-adv-row">
              <div className="new-doc-field">
                <span className="new-doc-field-label">Orientation</span>
                <div className="new-doc-inline-group">
                  <button
                    type="button"
                    className={`new-doc-orient-btn ${p.isLandscape ? 'is-active' : ''}`}
                    aria-label="Landscape"
                    aria-pressed={p.isLandscape}
                    data-tip="Landscape"
                    onClick={() => p.onSetOrientation('landscape')}
                  >
                    <AspectGlyph value="16:9" size={14} />
                  </button>
                  <button
                    type="button"
                    className={`new-doc-orient-btn ${p.isPortrait ? 'is-active' : ''}`}
                    aria-label="Portrait"
                    aria-pressed={p.isPortrait}
                    data-tip="Portrait"
                    onClick={() => p.onSetOrientation('portrait')}
                  >
                    <AspectGlyph value="9:16" size={14} />
                  </button>
                </div>
              </div>

              <div className="new-doc-field">
                <span className="new-doc-field-label">Color space</span>
                <OptionSelect
                  value={p.colorSpace}
                  options={COLOR_SPACE_OPTIONS}
                  ariaLabel="Color space"
                  onChange={p.setColorSpace}
                />
              </div>

              <div className="new-doc-field">
                <span className="new-doc-field-label">Precision</span>
                <OptionSelect
                  value={p.precision}
                  options={PRECISION_OPTIONS}
                  ariaLabel="New document color precision"
                  onChange={p.setPrecision}
                  compact
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pages block */}
        <div className="new-doc-block">
          <div className="new-doc-adv-row">
            <label className="new-doc-field">
              <span className="new-doc-field-label">N. Pages</span>
              <input
                className="new-doc-input new-doc-num is-sm"
                aria-label="N. Pages"
                type="number"
                min={1}
                max={50}
                value={p.pageCountStr}
                onChange={(e) => p.setPageCountStr(e.target.value)}
              />
            </label>
            <label className="new-doc-field">
              <span className="new-doc-field-label">Start Page</span>
              <input
                className="new-doc-input new-doc-num is-sm"
                aria-label="Start Page"
                type="number"
                min={1}
                max={999}
                value={p.startPageStr}
                onChange={(e) => p.setStartPageStr(e.target.value)}
              />
            </label>
            <div className="new-doc-field">
              <span className="new-doc-field-label">Layout</span>
              <div className="new-doc-inline-group" role="group" aria-label="Page layout">
                <button
                  type="button"
                  className={`new-doc-orient-btn ${p.pageLayout === 'row' ? 'is-active' : ''}`}
                  aria-label="Side by Side"
                  aria-pressed={p.pageLayout === 'row'}
                  data-tip="Side by Side (horizontal row)"
                  onClick={() => p.setPageLayout('row')}
                >
                  <SideBySideIcon />
                </button>
                <button
                  type="button"
                  className={`new-doc-orient-btn ${p.pageLayout === 'column' ? 'is-active' : ''}`}
                  aria-label="Scroll"
                  aria-pressed={p.pageLayout === 'column'}
                  data-tip="Scroll (vertical stack)"
                  onClick={() => p.setPageLayout('column')}
                >
                  <ScrollPagesIcon />
                </button>
                <button
                  type="button"
                  className={`new-doc-orient-btn ${p.pageLayout === 'spreads' || p.pageLayout === 'grid' ? 'is-active' : ''}`}
                  aria-label="Other layouts"
                  aria-pressed={p.pageLayout === 'spreads' || p.pageLayout === 'grid'}
                  data-tip="Other layouts (Facing pages, Grid, Gap)"
                  onClick={() => {
                    if (p.pageLayout === 'row' || p.pageLayout === 'column') p.setPageLayout('spreads');
                  }}
                >
                  <MoreHorizontal size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {(p.pageLayout === 'spreads' || p.pageLayout === 'grid') && (
            <div className="new-doc-layout-more" role="region" aria-label="Other page layouts">
              <div className="new-doc-inline-group" role="group" aria-label="Editorial layout style">
                <button
                  type="button"
                  className={`new-doc-chip-btn new-doc-chip-icon ${p.pageLayout === 'spreads' ? 'is-active' : ''}`}
                  aria-pressed={p.pageLayout === 'spreads'}
                  data-tip="InDesign-style facing pages: cover on right, then paired spreads"
                  onClick={() => p.setPageLayout('spreads')}
                >
                  <BookOpen size={13} aria-hidden="true" />
                  <span>Facing pages</span>
                </button>
                <button
                  type="button"
                  className={`new-doc-chip-btn new-doc-chip-icon ${p.pageLayout === 'grid' ? 'is-active' : ''}`}
                  aria-pressed={p.pageLayout === 'grid'}
                  data-tip="Multi-column page grid"
                  onClick={() => p.setPageLayout('grid')}
                >
                  <LayoutGrid size={13} aria-hidden="true" />
                  <span>Grid</span>
                </button>
              </div>

              {p.pageLayout === 'grid' && (
                <label className="new-doc-inline-field">
                  <span className="new-doc-field-label">Cols</span>
                  <input
                    className="new-doc-input new-doc-num is-xs"
                    aria-label="Grid columns"
                    type="number"
                    min={1}
                    max={20}
                    value={p.gridColsStr}
                    onChange={(e) => p.setGridColsStr(e.target.value)}
                  />
                </label>
              )}

              <label className="new-doc-inline-field">
                <span className="new-doc-field-label">Gap (px)</span>
                <input
                  className="new-doc-input new-doc-num is-xs"
                  aria-label="Page gap"
                  type="number"
                  min={0}
                  placeholder="Auto"
                  value={p.pageGapStr}
                  onChange={(e) => p.setPageGapStr(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        {/* Margins block (4 independent sides + link, InDesign style) */}
        <div className="new-doc-block">
          <div className="new-doc-block-head">
            <span className="new-doc-field-label">
              Margins ({p.unit})
              <span
                role="img"
                className="new-doc-info-tip"
                aria-label="Guides / rules around the pages"
                data-tip="Places guides automatically on each side of every page"
              >
                <Info size={13} aria-hidden="true" />
              </span>
            </span>
            <button
              type="button"
              className={`new-doc-link-btn ${p.marginsLinked ? 'is-active' : ''}`}
              aria-label={p.marginsLinked ? 'Unlink margins' : 'Link all margins'}
              aria-pressed={p.marginsLinked}
              data-tip={p.marginsLinked ? 'All sides linked (click to unlock)' : 'Sides independent (click to link)'}
              onClick={p.onToggleMarginsLinked}
            >
              {p.marginsLinked ? <Link2 size={13} aria-hidden="true" /> : <Link2Off size={13} aria-hidden="true" />}
              <span>{p.marginsLinked ? 'Linked' : 'Unlinked'}</span>
            </button>
          </div>
          <div className="new-doc-margins-grid">
            {(
              [
                ['top', 'Top', p.marginTopStr],
                ['bottom', 'Bottom', p.marginBottomStr],
                ['left', 'Left', p.marginLeftStr],
                ['right', 'Right', p.marginRightStr],
              ] as const
            ).map(([side, label, val]) => (
              <label key={side} className="new-doc-field">
                <span className="new-doc-field-label">{label}</span>
                <input
                  className="new-doc-input new-doc-num is-full"
                  aria-label={`Margin ${label}`}
                  type="number"
                  min={0}
                  step="any"
                  value={val}
                  onChange={(e) => p.onMarginChange(side, e.target.value)}
                />
              </label>
            ))}
          </div>
        </div>

        {/* Layers block */}
        <div className="new-doc-block">
          <div className="new-doc-adv-row">
            <label className="new-doc-field">
              <span className="new-doc-field-label">N. Layers</span>
              <input
                className="new-doc-input new-doc-num is-sm"
                aria-label="N. Layers"
                type="number"
                min={1}
                max={30}
                value={layerDraft ?? String(p.totalLayers)}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.trim() === '') {
                    setLayerDraft('');
                    return;
                  }
                  setLayerDraft(null);
                  p.onTotalLayersChange(v);
                }}
                onBlur={() => setLayerDraft(null)}
              />
            </label>
            <label className="new-doc-field">
              <span className="new-doc-field-label">Start layer</span>
              <input
                className="new-doc-input new-doc-num is-sm"
                aria-label="Start layer"
                type="number"
                min={1}
                max={p.layerMax}
                value={p.startLayerStr}
                onChange={(e) => p.setStartLayerStr(e.target.value)}
              />
            </label>
            <div className="new-doc-field">
              <span className="new-doc-field-label">L. types included</span>
              <div className="new-doc-inline-group" role="group" aria-label="Layer types included">
                {LAYER_TYPE_OPTIONS.map((opt) => {
                  const count = p.layerCounts[opt.id];
                  const on = count > 0;
                  return (
                    <div key={opt.id} className={`new-doc-layer-chip ${on ? 'is-active' : ''}`}>
                      <button
                        type="button"
                        className="new-doc-layer-chip-main"
                        aria-pressed={on}
                        onClick={() => p.onLayerTypeCountChange(opt.id, on ? 0 : 1)}
                      >
                        {opt.label}
                      </button>
                      <span className="new-doc-layer-stepper">
                        <button
                          type="button"
                          className="new-doc-step-btn"
                          aria-label={`Decrease ${opt.label} layers`}
                          disabled={count === 0 || p.totalLayers <= 1}
                          onClick={() => p.onLayerTypeCountChange(opt.id, (c) => c - 1)}
                        >
                          −
                        </button>
                        <span className="new-doc-layer-count num" aria-label={`${opt.label} layers count`}>
                          {count}
                        </span>
                        <button
                          type="button"
                          className="new-doc-step-btn"
                          aria-label={`Increase ${opt.label} layers`}
                          disabled={count >= 10}
                          onClick={() => p.onLayerTypeCountChange(opt.id, (c) => c + 1)}
                        >
                          +
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="new-doc-foot">
        <span className="new-doc-foot-summary num">
          {p.validAdvanceSize
            ? `${p.pxW} × ${p.pxH} px · ${p.dpiVal} DPI · ${p.colorSpace === 'display-p3' ? 'Display P3' : p.colorSpace === 'cmyk' ? 'CMYK' : 'sRGB'}`
            : 'Enter valid dimensions'}
        </span>
        <Button type="submit" variant="primary" size="md" disabled={!p.validAdvanceSize}>
          Create
        </Button>
      </div>
    </form>
  );
}
