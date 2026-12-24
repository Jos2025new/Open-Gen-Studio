import { useEffect, useState } from 'react';
import { DEFAULT_DPI, pxToUnit, unitToPx, type PageUnit } from '../../engine/design/pageUnits';

export const PAGE_MAX_SIDE = 8192;

export interface PageSizeFormProps {
  initialWidth: number;
  initialHeight: number;
  /** Document resolution for mm/in unit conversions (defaults to DEFAULT_DPI). */
  dpi?: number;
  /** Change this key (e.g. active page id + dimensions) to sync inputs when external page size changes. */
  resetKey?: string;
  submitLabel?: string;
  formLabel?: string;
  widthLabel?: string;
  heightLabel?: string;
  unitLabel?: string;
  onSubmit: (widthPx: number, heightPx: number) => void;
}

/** Shared W × H + unit form with live unit conversion and MAX_SIDE clamp (used by PageEditOverlay, DocPageActions, DocumentMenu). */
export function PageSizeForm({
  initialWidth,
  initialHeight,
  dpi = DEFAULT_DPI,
  resetKey,
  submitLabel = 'Apply',
  formLabel = 'Custom page size',
  widthLabel = 'Page width',
  heightLabel = 'Page height',
  unitLabel = 'Page unit',
  onSubmit,
}: PageSizeFormProps) {
  const safeDpi = typeof dpi === 'number' && Number.isFinite(dpi) && dpi > 0 ? dpi : DEFAULT_DPI;
  const [unit, setUnit] = useState<PageUnit>('px');
  const [wStr, setWStr] = useState(() => String(pxToUnit(initialWidth, 'px', safeDpi)));
  const [hStr, setHStr] = useState(() => String(pxToUnit(initialHeight, 'px', safeDpi)));

  useEffect(() => {
    if (resetKey === undefined) return;
    setWStr(String(pxToUnit(initialWidth, unit, safeDpi)));
    setHStr(String(pxToUnit(initialHeight, unit, safeDpi)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- changing unit converts typed inputs via handleUnitChange instead of resetting
  }, [resetKey, safeDpi]);

  const handleUnitChange = (nextUnit: PageUnit) => {
    if (nextUnit === unit) return;
    const curW = Number(wStr);
    const curH = Number(hStr);
    if (Number.isFinite(curW) && curW > 0) {
      setWStr(String(pxToUnit(unitToPx(curW, unit, safeDpi), nextUnit, safeDpi)));
    }
    if (Number.isFinite(curH) && curH > 0) {
      setHStr(String(pxToUnit(unitToPx(curH, unit, safeDpi), nextUnit, safeDpi)));
    }
    setUnit(nextUnit);
  };

  const valid = Number.isFinite(Number(wStr)) && Number.isFinite(Number(hStr)) && Number(wStr) > 0 && Number(hStr) > 0;

  const submit = () => {
    const rawW = Math.round(unitToPx(Number(wStr), unit, safeDpi));
    const rawH = Math.round(unitToPx(Number(hStr), unit, safeDpi));
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < 1 || rawH < 1) return;
    onSubmit(Math.min(PAGE_MAX_SIDE, rawW), Math.min(PAGE_MAX_SIDE, rawH));
  };

  return (
    <form className="doc-create-size" aria-label={formLabel} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label>W <input aria-label={widthLabel} type="number" min="0.01" step="any" value={wStr} onChange={(e) => setWStr(e.target.value)} /></label>
      <label>H <input aria-label={heightLabel} type="number" min="0.01" step="any" value={hStr} onChange={(e) => setHStr(e.target.value)} /></label>
      <select aria-label={unitLabel} value={unit} onChange={(e) => handleUnitChange(e.target.value as PageUnit)}>
        <option value="px">px</option>
        <option value="mm">mm</option>
        <option value="in">in</option>
      </select>
      <button type="submit" disabled={!valid}>{submitLabel}</button>
    </form>
  );
}
