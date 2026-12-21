import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ColorPrecision } from '../../engine/color/types';
import { MAX_SIDE } from '../../engine/design/canvasSize';
import {
  createConfiguredDoc,
  type DocColorSpaceChoice,
  type NewDocPageLayout,
  type StarterLayerType,
} from '../../engine/design/createConfiguredDoc';
import { newDocBackground } from '../../engine/design/doc';
import { sessionDocs } from '../../engine/design/docActions';
import {
  PAGE_PRESETS,
  PRESET_CATEGORIES,
  presetsByCategory,
  recordRecentPreset,
  type PresetCategory,
  type RecentDocPreset,
} from '../../engine/design/pagePresets';
import { pxToUnit, unitToPx, type PageUnit } from '../../engine/design/pageUnits';
import { KIT_KIND_LIST } from '../../engine/libraryTypes';
import { newDocFromTemplate, templatesOf } from '../../engine/libraryTemplate';
import { toast, useStore } from '../../store/store';
import { TemplateThumb } from '../gallery/EntryThumb';
import { KIT_META, useNewKit } from '../gallery/newKit';
import { X } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { useDialogFocus } from '../ui/useDialogFocus';
import { NewDocumentAdvanceTab } from './NewDocumentAdvanceTab';
import { SimpleFooterSwatches } from './NewDocumentPopups';
import './NewDocumentDialog.css';

type DialogMode = 'simple' | 'advance';
type SimpleTab = PresetCategory | 'templates' | 'library';

const SIMPLE_TABS: ReadonlyArray<{ id: SimpleTab; label: string }> = [
  ...PRESET_CATEGORIES,
  { id: 'templates', label: 'Templates' },
  { id: 'library', label: 'Library' },
];

function clampNum(v: number, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function presetThumbBox(w: number, h: number): { width: string; height: string } {
  const ratio = w > 0 && h > 0 ? w / h : 1;
  const maxW = 4.25;
  const maxH = 3.5;
  if (ratio >= maxW / maxH) {
    return { width: `${maxW}rem`, height: `${Math.max(1.25, +(maxW / ratio).toFixed(2))}rem` };
  }
  return { width: `${Math.max(1.25, +(maxH * ratio).toFixed(2))}rem`, height: `${maxH}rem` };
}

export function NewDocumentDialog({
  open,
  sessionId,
  onClose,
}: {
  open: boolean;
  sessionId: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const templates = templatesOf(useStore((s) => s.library));
  const newKit = useNewKit(sessionId, 'designer', onClose);

  const [mode, setMode] = useState<DialogMode>('simple');
  const [category, setCategory] = useState<SimpleTab>('recent');
  const [recentRevision, setRecentRevision] = useState(0);
  const [selectedPreset, setSelectedPreset] = useState<RecentDocPreset>(() => presetsByCategory('recent')[0]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [selectedKit, setSelectedKit] = useState<(typeof KIT_KIND_LIST)[number]>('moodboard');
  const [name, setName] = useState('');
  const [tplBusy, setTplBusy] = useState(false);

  // Advance state
  const [colorTag, setColorTag] = useState<string>('');
  const [advPresetId, setAdvPresetId] = useState<string>('custom');
  const [unit, setUnit] = useState<PageUnit>('px');
  const [dpiStr, setDpiStr] = useState('72');
  const [wStr, setWStr] = useState('1080');
  const [hStr, setHStr] = useState('1080');
  const [sizeLinked, setSizeLinked] = useState(false);
  const [lockedRatio, setLockedRatio] = useState(1);
  const [background, setBackground] = useState<string | null>(() => newDocBackground());
  const [colorSpace, setColorSpace] = useState<DocColorSpaceChoice>('srgb');
  const [precision, setPrecision] = useState<ColorPrecision>('8-bit');
  const [pageCountStr, setPageCountStr] = useState('1');
  const [startPageStr, setStartPageStr] = useState('1');
  const [pageLayout, setPageLayout] = useState<NewDocPageLayout>('row');
  const [pageGapStr, setPageGapStr] = useState('');
  const [gridColsStr, setGridColsStr] = useState('2');
  const [marginTopStr, setMarginTopStr] = useState('0');
  const [marginBottomStr, setMarginBottomStr] = useState('0');
  const [marginLeftStr, setMarginLeftStr] = useState('0');
  const [marginRightStr, setMarginRightStr] = useState('0');
  const [marginsLinked, setMarginsLinked] = useState(true);
  const [selectedResolution, setSelectedResolution] = useState<number | null>(null);
  const [layerCounts, setLayerCounts] = useState<Record<StarterLayerType, number>>({
    raster: 1,
    vector: 0,
    text: 0,
  });
  const [startLayerStr, setStartLayerStr] = useState('1');

  const totalLayers = layerCounts.raster + layerCounts.vector + layerCounts.text;

  useDialogFocus(open, dialogRef);

  const presets = useMemo(() => {
    void recentRevision;
    if (category === 'templates' || category === 'library') return [];
    return presetsByCategory(category);
  }, [category, recentRevision]);

  const recentPresets = useMemo(() => {
    void recentRevision;
    return presetsByCategory('recent');
  }, [recentRevision]);

  useEffect(() => {
    if (!open) return;
    setName('');
    setCategory('recent');
    setColorTag('');
    setSelectedResolution(null);
    setBackground(newDocBackground());
    const initialRecent = presetsByCategory('recent');
    if (initialRecent[0]) setSelectedPreset(initialRecent[0]);
    setRecentRevision((r) => r + 1);
  }, [open]);

  useEffect(() => {
    const maxL = Math.max(1, totalLayers);
    const curStart = Math.round(Number(startLayerStr) || 1);
    if (curStart > maxL) setStartLayerStr(String(maxL));
  }, [totalLayers, startLayerStr]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.popover')) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const autoPlaceholder = `Design ${sessionDocs(sessionId).length + 1}`;
  const rawDpi = dpiStr.trim() === '' ? NaN : Number(dpiStr);
  const dpiVal = Number.isFinite(rawDpi) ? clampNum(Math.round(rawDpi), 72, 1, 2400) : 72;
  const rawW = Number(wStr);
  const rawH = Number(hStr);
  const validAdvanceSize = Number.isFinite(rawW) && Number.isFinite(rawH) && rawW > 0 && rawH > 0;
  const rawPxW = validAdvanceSize ? unitToPx(rawW, unit, dpiVal) : 0;
  const rawPxH = validAdvanceSize ? unitToPx(rawH, unit, dpiVal) : 0;
  const pxW = validAdvanceSize ? Math.min(MAX_SIDE, rawPxW) : 0;
  const pxH = validAdvanceSize ? Math.min(MAX_SIDE, rawPxH) : 0;

  const selectCategory = (nextCat: SimpleTab) => {
    setCategory(nextCat);
    if (nextCat === 'templates') {
      if (templates[0]) setSelectedTemplateId(templates[0].id);
      return;
    }
    if (nextCat === 'library') return;
    const list = presetsByCategory(nextCat);
    if (list[0]) setSelectedPreset(list[0]);
  };

  const onSelectAdvancePreset = (id: string) => {
    if (id === 'custom') {
      setAdvPresetId('custom');
      setSelectedResolution(null);
      return;
    }
    const found = recentPresets.find((p) => p.id === id) ?? PAGE_PRESETS.find((p) => p.id === id);
    if (!found) return;
    const nextDpi = found.dpi ?? 72;
    const nextUnit = found.unit ?? unit;
    let targetW = found.width;
    let targetH = found.height;
    if (selectedResolution && found.width > 0 && found.height > 0) {
      const long = Math.min(MAX_SIDE, selectedResolution);
      targetW = found.width >= found.height ? long : Math.max(1, Math.round(long * (found.width / found.height)));
      targetH = found.width >= found.height ? Math.max(1, Math.round(long * (found.height / found.width))) : long;
    }
    setAdvPresetId(found.id);
    setDpiStr(String(nextDpi));
    setUnit(nextUnit);
    if (targetW > 0 && targetH > 0) setLockedRatio(targetW / targetH);
    setWStr(String(pxToUnit(targetW, nextUnit, nextDpi)));
    setHStr(String(pxToUnit(targetH, nextUnit, nextDpi)));
  };

  const formatDim = (val: number) => (unit === 'px' ? String(Math.max(1, Math.round(val))) : String(Math.max(0.1, Math.round(val * 10) / 10)));

  const handleWidthChange = (v: string) => {
    setAdvPresetId('custom');
    setSelectedResolution(null);
    setWStr(v);
    if (sizeLinked && lockedRatio > 0) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) setHStr(formatDim(n / lockedRatio));
    }
  };

  const handleHeightChange = (v: string) => {
    setAdvPresetId('custom');
    setSelectedResolution(null);
    setHStr(v);
    if (sizeLinked && lockedRatio > 0) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) setWStr(formatDim(n * lockedRatio));
    }
  };

  const toggleSizeLinked = () => {
    setSizeLinked((cur) => {
      const next = !cur;
      if (next && validAdvanceSize && rawW > 0 && rawH > 0) {
        setLockedRatio(rawW / rawH);
      }
      return next;
    });
  };

  const changeUnit = (nextUnit: PageUnit) => {
    if (validAdvanceSize) {
      setWStr(String(pxToUnit(unitToPx(rawW, unit, dpiVal), nextUnit, dpiVal)));
      setHStr(String(pxToUnit(unitToPx(rawH, unit, dpiVal), nextUnit, dpiVal)));
    }
    const conv = (s: string) => {
      const m = Number(s);
      return Number.isFinite(m) && m > 0 ? String(pxToUnit(unitToPx(m, unit, dpiVal), nextUnit, dpiVal)) : s;
    };
    setMarginTopStr(conv(marginTopStr));
    setMarginBottomStr(conv(marginBottomStr));
    setMarginLeftStr(conv(marginLeftStr));
    setMarginRightStr(conv(marginRightStr));
    setUnit(nextUnit);
  };

  const handleMarginChange = (side: 'top' | 'bottom' | 'left' | 'right', val: string) => {
    if (marginsLinked) {
      setMarginTopStr(val);
      setMarginBottomStr(val);
      setMarginLeftStr(val);
      setMarginRightStr(val);
      return;
    }
    if (side === 'top') setMarginTopStr(val);
    else if (side === 'bottom') setMarginBottomStr(val);
    else if (side === 'left') setMarginLeftStr(val);
    else setMarginRightStr(val);
  };

  const scaleToLongSide = (targetMax: number) => {
    if (!validAdvanceSize || rawPxW <= 0 || rawPxH <= 0) return;
    const capped = Math.min(MAX_SIDE, targetMax);
    const nextW = rawPxW >= rawPxH ? capped : Math.max(1, Math.round(capped * (rawPxW / rawPxH)));
    const nextH = rawPxW >= rawPxH ? Math.max(1, Math.round(capped * (rawPxH / rawPxW))) : capped;
    setSelectedResolution(capped);
    setWStr(String(pxToUnit(nextW, unit, dpiVal)));
    setHStr(String(pxToUnit(nextH, unit, dpiVal)));
  };

  const setOrientation = (target: 'landscape' | 'portrait') => {
    if (!validAdvanceSize) return;
    const shouldSwap = (target === 'landscape' && rawPxH > rawPxW) || (target === 'portrait' && rawPxW > rawPxH);
    if (!shouldSwap) return;
    setAdvPresetId('custom');
    if (validAdvanceSize && rawW > 0 && rawH > 0) setLockedRatio(rawH / rawW);
    setWStr(hStr);
    setHStr(wStr);
  };

  const setLayerTypeCount = (type: StarterLayerType, nextCount: number | ((cur: number) => number)) => {
    setLayerCounts((cur) => {
      const raw = typeof nextCount === 'function' ? nextCount(cur[type]) : nextCount;
      const clamped = Math.max(0, Math.min(10, Math.round(raw)));
      const next = { ...cur, [type]: clamped };
      if (next.raster + next.vector + next.text < 1) return cur;
      return next;
    });
  };

  const setTotalLayersFromInput = (raw: string) => {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const target = Math.max(1, Math.min(30, parsed));
    setLayerCounts((cur) => {
      const order: StarterLayerType[] = ['raster', 'vector', 'text'];
      const next = { ...cur };
      let sum = next.raster + next.vector + next.text;
      if (target > sum) {
        const firstActive = order.find((t) => next[t] > 0) ?? 'raster';
        for (const t of [firstActive, ...order]) {
          if (sum >= target) break;
          const room = 10 - next[t];
          const add = Math.min(room, target - sum);
          next[t] += add;
          sum += add;
        }
      } else if (target < sum) {
        for (const t of [...order].reverse()) {
          if (sum <= target) break;
          const sub = Math.min(next[t], sum - target);
          next[t] -= sub;
          sum -= sub;
        }
      }
      return next;
    });
  };

  const createFromPreset = (chosen: RecentDocPreset) => {
    createConfiguredDoc(sessionId, {
      name,
      width: chosen.width,
      height: chosen.height,
      background,
      colorTag: colorTag || undefined,
      dpi: chosen.dpi ?? 72,
    });
    recordRecentPreset({
      label: chosen.label,
      width: chosen.width,
      height: chosen.height,
      dpi: chosen.dpi ?? 72,
      unit: chosen.unit ?? 'px',
    });
    setRecentRevision((r) => r + 1);
    onClose();
  };

  const handleAdvanceCreate = () => {
    if (!validAdvanceSize) return;
    const pageCount = Math.round(clampNum(Number(pageCountStr) || 1, 1, 1, 50));
    const startPage = Math.round(clampNum(Number(startPageStr) || 1, 1, 1, 999));
    const startLayer = Math.round(clampNum(Number(startLayerStr) || 1, 1, 1, Math.max(1, totalLayers)));
    const toMarginPx = (s: string) => {
      const n = Number(s);
      return Number.isFinite(n) && n > 0 ? unitToPx(n, unit, dpiVal) : 0;
    };
    const rawGap = pageGapStr.trim() === '' ? undefined : Number(pageGapStr);
    const pageGapPx = rawGap !== undefined && Number.isFinite(rawGap) && rawGap >= 0 ? Math.round(rawGap) : undefined;
    const gridCols = pageLayout === 'grid' ? Math.round(clampNum(Number(gridColsStr) || 2, 2, 1, 20)) : undefined;

    createConfiguredDoc(sessionId, {
      name,
      width: pxW,
      height: pxH,
      background,
      colorTag: colorTag || undefined,
      dpi: dpiVal,
      colorSpace,
      precision,
      pageCount,
      startPage,
      pageLayout,
      pageGapPx,
      gridCols,
      margins: {
        top: toMarginPx(marginTopStr),
        bottom: toMarginPx(marginBottomStr),
        left: toMarginPx(marginLeftStr),
        right: toMarginPx(marginRightStr),
      },
      layerCounts,
      startLayer,
    });

    const matched = recentPresets.find((p) => p.id === advPresetId) ?? PAGE_PRESETS.find((p) => p.id === advPresetId);
    recordRecentPreset({
      label: matched?.label ?? `Custom ${pxW}×${pxH}`,
      width: pxW,
      height: pxH,
      dpi: dpiVal,
      unit,
    });
    setRecentRevision((r) => r + 1);
    onClose();
  };

  const openTemplate = async (id: string) => {
    if (tplBusy) return;
    setTplBusy(true);
    try {
      await newDocFromTemplate(sessionId, id);
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setTplBusy(false);
    }
  };

  const layerMax = Math.max(1, totalLayers);

  return createPortal(
    <div
      className="new-doc-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (document.querySelector('.popover')) return;
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`new-doc-dialog ${mode === 'advance' ? 'is-advance' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="New document"
      >
        <div className="new-doc-head">
          <div className="new-doc-mode-tabs" role="tablist" aria-label="New document mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'simple'}
              className={`new-doc-mode-tab ${mode === 'simple' ? 'is-active' : ''}`}
              onClick={() => setMode('simple')}
            >
              Simple
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'advance'}
              className={`new-doc-mode-tab ${mode === 'advance' ? 'is-active' : ''}`}
              onClick={() => setMode('advance')}
            >
              Advance
            </button>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </div>

        {mode === 'simple' ? (
          <>
            <div className="new-doc-body">
              <div className="new-doc-cats" role="tablist" aria-label="Preset categories">
                {SIMPLE_TABS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={category === c.id}
                    className={`new-doc-cat-tab ${category === c.id ? 'is-active' : ''}`}
                    onClick={() => selectCategory(c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {category === 'templates' ? (
                templates.length > 0 ? (
                  <div className="new-doc-preset-rail" role="listbox" aria-label="Saved templates">
                    {templates.map((t) => {
                      const selected = (selectedTemplateId ?? templates[0]?.id) === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`new-doc-preset-card ${selected ? 'is-selected' : ''}`}
                          disabled={tplBusy}
                          onClick={() => {
                            setSelectedTemplateId(t.id);
                            void openTemplate(t.id);
                          }}
                        >
                          <span className="new-doc-preset-preview" aria-hidden="true">
                            <span className="new-doc-tpl-preview-frame">
                              <TemplateThumb item={t} guides={false} />
                            </span>
                          </span>
                          <span className="new-doc-preset-meta">
                            <span className="new-doc-preset-name">{t.name}</span>
                            <span className="new-doc-preset-dims">Saved template</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="new-doc-empty-tab">
                    No saved templates yet. Save any design as a template from Document.
                  </div>
                )
              ) : category === 'library' ? (
                <div className="new-doc-preset-rail" role="listbox" aria-label="Library kits">
                  {KIT_KIND_LIST.map((k) => {
                    const { icon: Icon, singular } = KIT_META[k];
                    const selected = selectedKit === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`new-doc-preset-card ${selected ? 'is-selected' : ''}`}
                        disabled={newKit.busy}
                        onClick={() => {
                          setSelectedKit(k);
                          void newKit.create(k);
                        }}
                      >
                        <span className="new-doc-preset-preview" aria-hidden="true">
                          <span className="new-doc-kit-glyph">
                            <Icon size={24} aria-hidden="true" />
                          </span>
                        </span>
                        <span className="new-doc-preset-meta">
                          <span className="new-doc-preset-name">{singular}</span>
                          <span className="new-doc-preset-dims">Library kit</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="new-doc-preset-rail" role="listbox" aria-label="Document presets">
                  {presets.map((p) => {
                    const selected = selectedPreset?.id === p.id && selectedPreset?.width === p.width && selectedPreset?.height === p.height;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`new-doc-preset-card ${selected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedPreset(p)}
                        onDoubleClick={() => {
                          setSelectedPreset(p);
                          createFromPreset(p);
                        }}
                      >
                        <span className="new-doc-preset-preview" aria-hidden="true">
                          <span className="new-doc-preset-sheet" style={presetThumbBox(p.width, p.height)} />
                        </span>
                        <span className="new-doc-preset-meta">
                          <span className="new-doc-preset-name">{p.label}</span>
                          <span className="new-doc-preset-dims num">
                            {p.width} × {p.height}
                            {p.dpi && p.dpi >= 150 ? ` · ${p.dpi} DPI` : ''}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              className="new-doc-foot"
              onSubmit={(e) => {
                e.preventDefault();
                if (category === 'templates') {
                  const id = selectedTemplateId ?? templates[0]?.id;
                  if (id) void openTemplate(id);
                  return;
                }
                if (category === 'library') {
                  void newKit.create(selectedKit);
                  return;
                }
                const chosen = selectedPreset ?? presets[0];
                if (chosen) createFromPreset(chosen);
              }}
            >
              <div className="new-doc-foot-name">
                <label htmlFor="new-doc-name-simple">Name</label>
                <input
                  id="new-doc-name-simple"
                  className="new-doc-input"
                  aria-label="Document name"
                  placeholder={autoPlaceholder}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <SimpleFooterSwatches
                background={background}
                setBackground={setBackground}
                colorTag={colorTag}
                setColorTag={setColorTag}
              />
              <Button type="submit" variant="primary" size="md">
                Create
              </Button>
            </form>
          </>
        ) : (
          <NewDocumentAdvanceTab
            name={name}
            setName={setName}
            autoPlaceholder={autoPlaceholder}
            colorTag={colorTag}
            setColorTag={setColorTag}
            advPresetId={advPresetId}
            recentPresets={recentPresets}
            onSelectPreset={onSelectAdvancePreset}
            wStr={wStr}
            hStr={hStr}
            onWidthChange={handleWidthChange}
            onHeightChange={handleHeightChange}
            sizeLinked={sizeLinked}
            onToggleSizeLinked={toggleSizeLinked}
            unit={unit}
            onUnitChange={changeUnit}
            background={background}
            setBackground={setBackground}
            dpiStr={dpiStr}
            setDpiStr={(v) => { setSelectedResolution(null); setDpiStr(v); }}
            dpiVal={dpiVal}
            longSidePx={validAdvanceSize ? Math.max(pxW, pxH) : 0}
            onScaleToLongSide={scaleToLongSide}
            colorSpace={colorSpace}
            setColorSpace={setColorSpace}
            precision={precision}
            setPrecision={setPrecision}
            isLandscape={validAdvanceSize && rawPxW > rawPxH}
            isPortrait={validAdvanceSize && rawPxH >= rawPxW}
            onSetOrientation={setOrientation}
            pageCountStr={pageCountStr}
            setPageCountStr={setPageCountStr}
            startPageStr={startPageStr}
            setStartPageStr={setStartPageStr}
            pageLayout={pageLayout}
            setPageLayout={setPageLayout}
            pageGapStr={pageGapStr}
            setPageGapStr={setPageGapStr}
            gridColsStr={gridColsStr}
            setGridColsStr={setGridColsStr}
            marginTopStr={marginTopStr}
            marginBottomStr={marginBottomStr}
            marginLeftStr={marginLeftStr}
            marginRightStr={marginRightStr}
            marginsLinked={marginsLinked}
            onToggleMarginsLinked={() => {
              setMarginsLinked((cur) => {
                const next = !cur;
                if (next) {
                  setMarginBottomStr(marginTopStr);
                  setMarginLeftStr(marginTopStr);
                  setMarginRightStr(marginTopStr);
                }
                return next;
              });
            }}
            onMarginChange={handleMarginChange}
            totalLayers={totalLayers}
            onTotalLayersChange={setTotalLayersFromInput}
            layerCounts={layerCounts}
            onLayerTypeCountChange={setLayerTypeCount}
            startLayerStr={startLayerStr}
            setStartLayerStr={setStartLayerStr}
            layerMax={layerMax}
            validAdvanceSize={validAdvanceSize}
            rawPxW={rawPxW}
            rawPxH={rawPxH}
            pxW={pxW}
            pxH={pxH}
            previewMarginsPx={{
              top: Number(marginTopStr) > 0 ? unitToPx(Number(marginTopStr), unit, dpiVal) : 0,
              bottom: Number(marginBottomStr) > 0 ? unitToPx(Number(marginBottomStr), unit, dpiVal) : 0,
              left: Number(marginLeftStr) > 0 ? unitToPx(Number(marginLeftStr), unit, dpiVal) : 0,
              right: Number(marginRightStr) > 0 ? unitToPx(Number(marginRightStr), unit, dpiVal) : 0,
            }}
            onSubmit={handleAdvanceCreate}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
