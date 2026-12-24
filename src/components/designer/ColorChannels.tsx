import { useEffect, useRef, useState } from 'react';
import { Segmented } from '../ui/primitives';
import { colorRgb, colorHsl, rgbHex, hslHex, parseIntRange, setRgbChannel } from '../../lib/color';
import type { ColorValue } from '../../engine/color/paintTypes';
import type { ProfileId } from '../../engine/color/types';
import { ColorSpacesPanel } from './ColorSpacesPanel';
import { useDragCommit } from './InlineControls';

/** The channels (sliders), the A slider and the labeled fields of one row: HSLA, RGBA, Lab or ICC-derived CMYK. */
export function ColorChannels({
  value,
  hue,
  onHueChange,
  onDragStart,
  onCommit,
  onChange,
  alpha,
  onAlphaChange,
  colorValue,
  onColorValueChange,
  workingProfile,
}: {
  value: string;
  hue: number;
  onHueChange: (hue: number) => void;
  onDragStart?: () => void;
  onCommit?: () => void;
  onChange: (color: string) => void;
  /** The tool's opacity in %, when the tool has one (the brush). */
  alpha?: number;
  onAlphaChange?: (alpha: number) => void;
  colorValue?: ColorValue;
  onColorValueChange?: (cv: ColorValue, hex: string) => void;
  workingProfile?: ProfileId;
}) {
  const drag = useDragCommit(onDragStart, onCommit);
  const [mode, setMode] = useState<'hsl' | 'rgb' | 'lab' | 'cmyk'>(
    colorValue?.model === 'cmyk' ? 'cmyk' : colorValue?.model === 'lab' ? 'lab' : 'hsl',
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && rootRef.current?.contains(active)) return;
    setDrafts({});
  }, [value, hue, alpha, colorValue]);
  const clearDraft = (key: string) => setDrafts((d) => {
    if (!(key in d)) return d;
    const next = { ...d };
    delete next[key];
    return next;
  });
  const rgb = colorRgb(value), hsl = colorHsl(value);
  const color = (s: number, l: number) => `hsl(${hue} ${s}% ${l}%)`;
  const channels = mode === 'hsl' ? [
    { label: 'Hue', short: 'H', value: hue, max: 359, gradient: 'linear-gradient(to right,red,#ff0,#0f0,#0ff,#00f,#f0f,red)' },
    { label: 'Saturation', short: 'S', value: hsl[1], max: 100, gradient: `linear-gradient(to right,${color(0, hsl[2])},${color(100, hsl[2])})` },
    { label: 'Lightness', short: 'L', value: hsl[2], max: 100, gradient: `linear-gradient(to right,#000,${color(hsl[1], 50)},#fff)` },
  ] : ['Red', 'Green', 'Blue'].map((label, i) => {
    const low = [...rgb], high = [...rgb]; low[i] = 0; high[i] = 255;
    return { label, short: label[0], value: rgb[i], max: 255, gradient: `linear-gradient(to right,${rgbHex(low)},${rgbHex(high)})` };
  });
  // The labeled fields: one row, each with its name (the same ranges as the sliders).
  const setChannel = (i: number, text: string) => {
    if (mode === 'rgb') { const next = setRgbChannel(value, i as 0 | 1 | 2, text); if (next) onChange(next); return; }
    const max = i === 0 ? 359 : 100;
    const v = parseIntRange(text, max);
    if (v === null) return;
    const result = [hue, hsl[1], hsl[2]]; result[i] = v;
    if (i === 0) onHueChange(v);
    onChange(hslHex(result));
  };
  return <div ref={rootRef} className="color-channels">
    <div className="color-channel-mode" role="group" aria-label="Color channels">
      <Segmented
        size="sm"
        value={mode}
        options={[
          { value: 'hsl', label: 'HSLA', tip: 'Hue, saturation, lightness and alpha' },
          { value: 'rgb', label: 'RGBA', tip: 'Red, green, blue and alpha' },
          { value: 'lab', label: 'Lab', tip: 'CIE D50 L*a*b*' },
          { value: 'cmyk', label: 'CMYK', tip: 'ICC-derived CMYK separations' },
        ]}
        onChange={setMode}
      />
    </div>
    {mode === 'lab' || mode === 'cmyk' ? (
      <ColorSpacesPanel
        mode={mode}
        value={value}
        colorValue={colorValue}
        workingProfile={workingProfile}
        onChange={onChange}
        onColorValueChange={onColorValueChange}
      />
    ) : <div className="color-channel-list">
    {channels.map((c, i) => <div key={c.label} className="color-channel" title={`${c.label} (0–${c.max})`}>
      <span className="muted">{c.short}</span>
      <input className="color-track" type="range" min={0} max={c.max} step={1} value={Math.round(c.value)} aria-label={c.label} style={{ background: c.gradient }} onPointerDown={drag.begin} onPointerUp={drag.finish} onPointerCancel={drag.finish} onLostPointerCapture={drag.finish} onChange={(e) => {
        const next = Number(e.target.value);
        if (mode === 'rgb') { const result = [...rgb]; result[i] = next; onChange(rgbHex(result)); }
        else { const result = [hue, hsl[1], hsl[2]]; result[i] = next; if (i === 0) onHueChange(next); onChange(hslHex(result)); }
      }} />
      <input
        className="color-num"
        type="number"
        min={0}
        max={c.max}
        step={1}
        aria-label={`${c.label} value`}
        value={drafts[`${mode}-${i}`] ?? String(Math.round(c.value))}
        onChange={(e) => {
          const text = e.target.value;
          setDrafts((d) => ({ ...d, [`${mode}-${i}`]: text }));
          if (text.trim() !== '') setChannel(i, text);
        }}
        onBlur={() => clearDraft(`${mode}-${i}`)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </div>)}
    {onAlphaChange && alpha !== undefined && <div className="color-channel" title="Opacity (0–100)">
      <span className="muted">A</span>
      <input className="color-track" type="range" min={0} max={100} step={1} value={alpha} aria-label="Alpha" style={{ background: `linear-gradient(to right,${value}00,${value}),conic-gradient(#bbb 25%,#fff 0 50%,#bbb 0 75%,#fff 0) 0 0/8px 8px` }} onPointerDown={drag.begin} onPointerUp={drag.finish} onPointerCancel={drag.finish} onLostPointerCapture={drag.finish} onChange={(e) => onAlphaChange(Number(e.target.value))} />
      <input
        className="color-num"
        type="number"
        min={0}
        max={100}
        step={1}
        aria-label="A"
        value={drafts.alpha ?? String(alpha)}
        onChange={(e) => {
          const text = e.target.value;
          setDrafts((d) => ({ ...d, alpha: text }));
          if (text.trim() === '') return;
          const v = parseIntRange(text, 100);
          if (v !== null) onAlphaChange(v);
        }}
        onBlur={() => clearDraft('alpha')}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </div>}
    </div>}
  </div>;
}
