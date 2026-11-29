import { useEffect, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { setUi, useStore } from '../../store/store';
import { colorHsl } from '../../lib/color';
import { ColorPair } from './ColorPair';
import { ColorPlane } from './ColorPlane';
import { ColorChannels } from './ColorChannels';

export function ColorModule({ doc }: { doc: DesignDoc }) {
  const brush = useStore((s) => s.ui.brush);
  const color = brush.color || '#ffffff';
  const [hue, setHue] = useState(() => colorHsl(color)[0] ?? 0);

  useEffect(() => {
    const [h, s] = colorHsl(color);
    if (s > 0) setHue(h);
  }, [color]);

  const setColor = (nextHex: string) => {
    setUi({ brush: { ...useStore.getState().ui.brush, color: nextHex } });
  };

  return (
    <div className="panel-color-module">
      <div className="panel-color-pair-row">
        <ColorPair compact />
        <span className="muted num" style={{ marginLeft: 'auto', fontSize: 'var(--fs-xs)' }}>{color.toUpperCase()}</span>
      </div>
      <ColorPlane value={color} hue={hue} onChange={setColor} />
      <ColorChannels
        value={color}
        hue={hue}
        onHueChange={setHue}
        onChange={setColor}
        alpha={Math.round((brush.opacity ?? 1) * 100)}
        onAlphaChange={(pct) => setUi({ brush: { ...useStore.getState().ui.brush, opacity: Math.max(0.01, Math.min(1, pct / 100)) } })}
        workingProfile={doc.color?.workingProfile ?? 'builtin:srgb'}
      />
    </div>
  );
}
