import { useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import type { ColorValue } from '../../engine/color/paintTypes';
import { tokenPatch } from '../../engine/design/tokenBind';
import { setUi, useStore } from '../../store/store';
import { colorHsl } from '../../lib/color';
import { ColorPair } from './ColorPair';
import { ColorPlane } from './ColorPlane';
import { ColorChannels } from './ColorChannels';
import { patchShape, usePickedShape } from './ShapeLookFields';
import { PalettePanel } from './PalettePanel';

export function ColorModule({ doc }: { doc: DesignDoc }) {
  const brush = useStore((s) => s.ui.brush);
  const sessionId = useStore((s) => s.activeSessionId);
  const picked = usePickedShape(doc);
  const [target, setTarget] = useState<'brush' | 'fill' | 'stroke'>('brush');
  const shape = target === 'brush' ? null : picked?.shape;
  const color = (target === 'fill' ? shape?.fill : target === 'stroke' ? shape?.stroke : brush.color) || '#ffffff';
  const colorValue = target === 'fill' ? shape?.fillColor : target === 'stroke' ? shape?.strokeColor : undefined;
  const opacity = target === 'fill' ? shape?.fillOpacity : target === 'stroke' ? shape?.strokeOpacity : brush.opacity;
  const [hue, setHue] = useState(() => colorHsl(color)[0] ?? 0);
  const [hexDraft, setHexDraft] = useState(() => color.toUpperCase());
  const lastPickedRef = useRef<string | null>(null);

  useEffect(() => {
    setHexDraft(color.toUpperCase());
    const pickedHex = lastPickedRef.current;
    lastPickedRef.current = null;
    if (pickedHex === color.toLowerCase()) return;
    const [h, s] = colorHsl(color);
    if (s > 0) setHue(h);
  }, [color]);

  const commitHex = (raw: string) => {
    const clean = raw.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      const full = `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toLowerCase();
      setColor(full);
      setHexDraft(full.toUpperCase());
    } else if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const full = `#${clean}`.toLowerCase();
      setColor(full);
      setHexDraft(full.toUpperCase());
    } else {
      setHexDraft(color.toUpperCase());
    }
  };

  const skipBlurRef = useRef(false);
  const setColor = (hex: string, value?: ColorValue) => {
    lastPickedRef.current = hex.toLowerCase();
    if (target === 'brush') {
      setUi({ brush: { ...useStore.getState().ui.brush, color: hex } });
    } else if (picked) {
      patchShape(sessionId, doc.id, picked.layerId, picked.shape.id, target === 'fill'
        ? { ...tokenPatch('fill', hex), fillColor: value, fillGradient: undefined }
        : { ...tokenPatch('stroke', hex), strokeColor: value, strokeGradient: undefined });
    }
  };
  const setOpacity = (pct: number) => {
    const value = Math.max(0, Math.min(1, pct / 100));
    if (target === 'brush') setUi({ brush: { ...useStore.getState().ui.brush, opacity: Math.max(0.01, value) } });
    else if (picked) patchShape(sessionId, doc.id, picked.layerId, picked.shape.id, target === 'fill' ? { fillOpacity: value } : { strokeOpacity: value });
  };

  return (
    <div className="panel-color-module">
      <label>Color target <select aria-label="Color target" value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
        <option value="fill">Fill</option><option value="stroke">Stroke</option><option value="brush">Brush</option>
      </select></label>
      {target !== 'brush' && !picked ? <p className="field-hint">Select one editable shape to change its {target}.</p> : <>
        <div className="panel-color-pair-row">
          {target === 'brush' && <ColorPair compact />}
          <input
            type="text"
            className="color-hex-input num"
            aria-label="Hex color"
            value={hexDraft}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => setHexDraft(e.target.value)}
            onBlur={() => {
              if (skipBlurRef.current) { skipBlurRef.current = false; return; }
              commitHex(hexDraft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.currentTarget.blur(); }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                skipBlurRef.current = true;
                setHexDraft(color.toUpperCase());
                e.currentTarget.blur();
              }
            }}
          />
        </div>
        <ColorPlane value={color} hue={hue} onChange={(hex) => setColor(hex)} />
        <ColorChannels value={color} colorValue={colorValue} hue={hue} onHueChange={setHue} onChange={(hex) => setColor(hex)}
          onColorValueChange={(value, hex) => setColor(hex, value)} alpha={Math.round((opacity ?? 1) * 100)} onAlphaChange={setOpacity}
          workingProfile={doc.color?.workingProfile ?? 'builtin:srgb'} />
      </>}
      <PalettePanel sessionId={sessionId} doc={doc} current={color} onPick={(hex) => { if (target === 'brush' || picked) setColor(hex); }} />
    </div>
  );
}
