import { useEffect, useState } from 'react';
import {
  DEFAULT_CMYK_PROFILE,
  colorValueToDisplayHex,
  inspectColorChannels,
  normalizeColorValue,
} from '../../engine/color/paint';
import type { ColorValue } from '../../engine/color/paintTypes';
import { listProfiles } from '../../engine/color/profiles';
import type { ProfileId } from '../../engine/color/types';
import { Button } from '../ui/primitives';

/* Lab and ICC-derived CMYK color editor inside ColorChannels (T2). */

interface Props {
  mode: 'lab' | 'cmyk';
  value: string;
  colorValue?: ColorValue;
  workingProfile?: ProfileId;
  onChange: (hex: string) => void;
  onColorValueChange?: (cv: ColorValue, hex: string) => void;
}

export function ColorSpacesPanel({
  mode,
  value,
  colorValue,
  workingProfile = 'builtin:srgb',
  onChange,
  onColorValueChange,
}: Props) {
  const cmykProfiles = listProfiles().filter((p) => p.space === 'CMYK');
  const [destProfile, setDestProfile] = useState<ProfileId>(
    colorValue?.model === 'cmyk' && colorValue.profile ? colorValue.profile : DEFAULT_CMYK_PROFILE,
  );
  const [lab, setLab] = useState<[number, number, number]>([0, 0, 0]);
  const [cmykPct, setCmykPct] = useState<[number, number, number, number]>([0, 0, 0, 100]);

  useEffect(() => {
    let active = true;
    void inspectColorChannels(value, colorValue, workingProfile, destProfile).then((res) => {
      if (!active) return;
      setLab(res.lab);
      setCmykPct([
        Math.round(res.cmyk[0] * 100),
        Math.round(res.cmyk[1] * 100),
        Math.round(res.cmyk[2] * 100),
        Math.round(res.cmyk[3] * 100),
      ]);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [value, colorValue, workingProfile, destProfile]);

  const applyColorValue = async (raw: ColorValue) => {
    const normalized = normalizeColorValue(raw, workingProfile);
    const hex = await colorValueToDisplayHex(normalized, workingProfile);
    const full: ColorValue = { ...normalized, hex };
    if (onColorValueChange) onColorValueChange(full, hex);
    else onChange(hex);
  };

  const setLabChannel = (idx: 0 | 1 | 2, text: string) => {
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    const next: [number, number, number] = [...lab];
    next[idx] = idx === 0 ? Math.max(0, Math.min(100, n)) : Math.max(-128, Math.min(127, n));
    setLab(next);
    void applyColorValue({ model: 'lab', channels: next });
  };

  const setCmykChannel = (idx: 0 | 1 | 2 | 3, text: string) => {
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    const next: [number, number, number, number] = [...cmykPct];
    next[idx] = Math.max(0, Math.min(100, Math.round(n)));
    setCmykPct(next);
    void applyColorValue({
      model: 'cmyk',
      channels: next.map((v) => v / 100),
      profile: destProfile,
    });
  };

  if (mode === 'lab') {
    const fields: Array<[string, string, number, number, number, 0 | 1 | 2]> = [
      ['L*', 'Lightness (L*)', lab[0], 0, 100, 0],
      ['a*', 'Green-Red (a*)', lab[1], -128, 127, 1],
      ['b*', 'Blue-Yellow (b*)', lab[2], -128, 127, 2],
    ];
    return <div className="color-spaces-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="color-fields" style={{ display: 'flex', gap: 6 }}>
        {fields.map(([short, label, val, min, max, idx]) => (
          <label key={short} title={label} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <span className="muted" style={{ fontSize: 'var(--fs-xs)' }}>{short}</span>
            <input
              className="color-num"
              type="number"
              min={min}
              max={max}
              step={1}
              aria-label={label}
              value={Math.round(val)}
              style={{ width: '100%', minWidth: 0 }}
              onChange={(e) => setLabChannel(idx, e.target.value)}
            />
          </label>
        ))}
      </div>
      <span className="muted" style={{ fontSize: 'var(--fs-xs)' }}>
        CIE D50 Lab {colorValue?.model === 'lab' ? '· exact recipe preserved' : '· ICC-derived'}
      </span>
    </div>;
  }

  const cmykFields: Array<[string, string, number, 0 | 1 | 2 | 3]> = [
    ['C', 'Cyan (%)', cmykPct[0], 0],
    ['M', 'Magenta (%)', cmykPct[1], 1],
    ['Y', 'Yellow (%)', cmykPct[2], 2],
    ['K', 'Key / Black (%)', cmykPct[3], 3],
  ];

  return <div className="color-spaces-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <div className="color-fields" style={{ display: 'flex', gap: 4 }}>
      {cmykFields.map(([short, label, val, idx]) => (
        <label key={short} title={label} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
          <span className="muted" style={{ fontSize: 'var(--fs-xs)' }}>{short}</span>
          <input
            className="color-num"
            type="number"
            min={0}
            max={100}
            step={1}
            aria-label={label}
            value={val}
            style={{ width: '100%', minWidth: 0 }}
            onChange={(e) => setCmykChannel(idx, e.target.value)}
          />
        </label>
      ))}
    </div>
    {cmykProfiles.length > 1 && (
      <select
        aria-label="CMYK destination profile"
        value={destProfile}
        onChange={(e) => setDestProfile(e.target.value as ProfileId)}
        style={{ fontSize: 'var(--fs-xs)' }}
      >
        {cmykProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    )}
    <div style={{ display: 'flex', gap: 4 }}>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setCmykPct([0, 0, 0, 100]);
          void applyColorValue({ model: 'cmyk', channels: [0, 0, 0, 1], profile: destProfile });
        }}
      >
        K-only
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setCmykPct([60, 40, 40, 100]);
          void applyColorValue({ model: 'cmyk', channels: [0.6, 0.4, 0.4, 1], profile: destProfile });
        }}
      >
        4-ink black
      </Button>
    </div>
    <span className="muted" style={{ fontSize: 'var(--fs-xs)' }}>
      {colorValue?.model === 'cmyk'
        ? `Preserved CMYK (${cmykPct.join('/')})`
        : 'ICC-derived CMYK · FOGRA39'}
    </span>
  </div>;
}
