import type { ColorPrecision } from '../../engine/color/types';
import type {
  DocColorSpaceChoice,
  NewDocPageLayout,
  StarterLayerType,
} from '../../engine/design/createConfiguredDoc';
import { PAGE_PRESETS, type RecentDocPreset } from '../../engine/design/pagePresets';
import type { PageUnit } from '../../engine/design/pageUnits';
import { AspectGlyph } from '../composer/MediaControls';
import { BookOpen, Info, LayoutGrid, Link2, Link2Off, MoreHorizontal, Plus } from '../ui/icons';
import { Button } from '../ui/primitives';
import { TransparentSwatch } from './DocBackgroundChoice';
import { InlineColor } from './InlineControls';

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

const COLOR_TAG_SWATCHES: ReadonlyArray<{ label: string; hex: string }> = [
  { label: 'Red', hex: '#ef4444' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Yellow', hex: '#eab308' },
  { label: 'Green', hex: '#22c55e' },
  { label: 'Blue', hex: '#3b82f6' },
  { label: 'Purple', hex: '#a855f7' },
  { label: 'Gray', hex: '#6b7280' },
];

const DPI_QUICK = [72, 150, 300] as const;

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
  layerCountStr: string;
  setLayerCountStr: (v: string) => void;
  layerTypes: StarterLayerType[];
  onToggleLayerType: (type: StarterLayerType) => void;
  startLayerStr: string;
  setStartLayerStr: (v: string) => void;
  layerMax: number;
  validAdvanceSize: boolean;
  pxW: number;
  pxH: number;
  onSubmit: () => void;
}

export function NewDocumentAdvanceTab(p: NewDocumentAdvanceTabProps) {
  return (
    <form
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
          <label className="new-doc-field is-grow">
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
            <span className="new-doc-field-label">Color tag</span>
            <div className="new-doc-tags" role="group" aria-label="Color tag">
              {COLOR_TAG_SWATCHES.map((sw) => {
                const active = p.colorTag.toLowerCase() === sw.hex;
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    className={`new-doc-tag-dot ${active ? 'is-active' : ''}`}
                    style={{ background: sw.hex }}
                    aria-label={`Color tag ${sw.label}`}
                    aria-pressed={active}
                    onClick={() => p.setColorTag(active ? '' : sw.hex)}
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
                  value={p.colorTag || '#3b82f6'}
                  onChange={(e) => p.setColorTag(e.target.value)}
                />
              </label>
              {p.colorTag && (
                <button
                  type="button"
                  className="new-doc-tag-clear"
                  aria-label="Clear color tag"
                  onClick={() => p.setColorTag('')}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Preset + Custom size */}
        <div className="new-doc-adv-row">
          <label className="new-doc-field is-grow">
            <span className="new-doc-field-label">Preset</span>
            <select
              className="new-doc-select"
              aria-label="Document preset"
              value={p.advPresetId}
              onChange={(e) => p.onSelectPreset(e.target.value)}
            >
              <option value="custom">Custom</option>
              <optgroup label="Recent">
                {p.recentPresets.map((item) => (
                  <option key={`recent-${item.id}`} value={item.id}>
                    {item.label} ({item.width}×{item.height})
                  </option>
                ))}
              </optgroup>
              {(['print', 'web', 'mobile'] as const).map((cat) => (
                <optgroup key={cat} label={cat[0].toUpperCase() + cat.slice(1)}>
                  {PAGE_PRESETS.filter((item) => item.category === cat).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} ({item.width}×{item.height})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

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
              <span className="new-doc-field-label" aria-hidden="true">×</span>
              <input
                className="new-doc-input new-doc-num"
                aria-label="New document height"
                type="number"
                min="0.01"
                step="any"
                value={p.hStr}
                onChange={(e) => p.onHeightChange(e.target.value)}
              />
              <select
                className="new-doc-select"
                aria-label="New document unit"
                value={p.unit}
                onChange={(e) => p.onUnitChange(e.target.value as PageUnit)}
              >
                <option value="px">px</option>
                <option value="mm">mm</option>
                <option value="in">in</option>
              </select>
            </div>
          </div>
        </div>

        {/* Row 3: Color bg + DPI + 1K/2K */}
        <div className="new-doc-adv-row">
          <div className="new-doc-field">
            <span className="new-doc-field-label">Color bg</span>
            <div className="new-doc-inline-group" role="group" aria-label="Background color">
              <TransparentSwatch on={p.background === null} onClick={() => p.setBackground(null)} />
              <button
                type="button"
                className={`new-doc-bg-white ${p.background === '#ffffff' ? 'is-on' : ''}`}
                aria-label="White background"
                aria-pressed={p.background === '#ffffff'}
                data-tip="White"
                onClick={() => p.setBackground('#ffffff')}
              />
              <InlineColor
                label="Custom background color"
                iconOnly
                opaque
                value={p.background ?? '#ffffff'}
                onChange={(hex) => p.setBackground(hex)}
              />
            </div>
          </div>

          <div className="new-doc-field">
            <span className="new-doc-field-label">DPI</span>
            <div className="new-doc-inline-group">
              <input
                className="new-doc-input new-doc-num is-sm"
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

          <div className="new-doc-field">
            <span className="new-doc-field-label">Resolution</span>
            <div className="new-doc-inline-group">
              <button
                type="button"
                className={`new-doc-chip-btn ${p.longSidePx === 1024 ? 'is-active' : ''}`}
                aria-pressed={p.longSidePx === 1024}
                data-tip="Scale longest side to 1024 px keeping aspect ratio"
                onClick={() => p.onScaleToLongSide(1024)}
              >
                1K
              </button>
              <button
                type="button"
                className={`new-doc-chip-btn ${p.longSidePx === 2048 ? 'is-active' : ''}`}
                aria-pressed={p.longSidePx === 2048}
                data-tip="Scale longest side to 2048 px keeping aspect ratio"
                onClick={() => p.onScaleToLongSide(2048)}
              >
                2K
              </button>
            </div>
          </div>
        </div>

        {/* Row 4: Color space (+ precision) + Landscape / Portrait */}
        <div className="new-doc-adv-row">
          <label className="new-doc-field">
            <span className="new-doc-field-label">Color space</span>
            <select
              className="new-doc-select"
              aria-label="Color space"
              value={p.colorSpace}
              onChange={(e) => p.setColorSpace(e.target.value as DocColorSpaceChoice)}
            >
              <option value="srgb">sRGB</option>
              <option value="display-p3">Display P3</option>
              <option value="cmyk">CMYK (FOGRA39)</option>
            </select>
          </label>

          <label className="new-doc-field">
            <span className="new-doc-field-label">Precision</span>
            <select
              className="new-doc-select"
              aria-label="New document color precision"
              value={p.precision}
              onChange={(e) => p.setPrecision(e.target.value as ColorPrecision)}
            >
              <option value="8-bit">8-bit</option>
              <option value="16-bit">16-bit</option>
              <option value="32-bit-float">32-bit</option>
            </select>
          </label>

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
                max={10}
                value={p.layerCountStr}
                onChange={(e) => p.setLayerCountStr(e.target.value)}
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
                  const on = p.layerTypes.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`new-doc-chip-btn ${on ? 'is-active' : ''}`}
                      aria-pressed={on}
                      onClick={() => p.onToggleLayerType(opt.id)}
                    >
                      {opt.label}
                    </button>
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
