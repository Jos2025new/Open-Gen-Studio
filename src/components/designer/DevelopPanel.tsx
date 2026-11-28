import { useSyncExternalStore } from 'react';
import type { DesignDoc, RasterLayer } from '../../engine/types';
import {
  getDevelopVersion,
  subscribeDevelop,
  updateDevelopSettings,
} from '../../engine/color/developEngine';
import { VIEW_TRANSFORMS, type ViewTransformId } from '../../engine/color/developTypes';
import { VIEW_TRANSFORM_CATALOG } from '../../engine/color/viewTransform';
import { toast } from '../../store/store';
import { InlineSelect, InlineSlider } from './InlineControls';

/* Non-destructive RAW / EXR Develop section inside Layer properties (T5). */

export function DevelopLayerFields({ sessionId, doc, layer }: { sessionId: string; doc: DesignDoc; layer: RasterLayer }) {
  useSyncExternalStore(subscribeDevelop, getDevelopVersion, getDevelopVersion);
  const s = layer.develop;
  if (!s) return null;

  const patch = async (p: Parameters<typeof updateDevelopSettings>[3]) => {
    try {
      await updateDevelopSettings(sessionId, doc.id, layer.id, p);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Develop update failed.', 'error');
    }
  };

  return (
    <div className="develop-layer-fields" data-testid="develop-layer-fields">
      <div className="color-pop-meta">
        <span className="field-label">RAW / EXR Develop</span>
        <span className="muted" title={`Immutable source (${s.sourceHash.slice(0, 12)}…)`}>
          {s.sourceFormat.toUpperCase()} · {VIEW_TRANSFORM_CATALOG[s.viewTransform].label.split(' ')[0]}
        </span>
      </div>
      <InlineSlider label="Exposure" unit="EV" min={-5} max={5} step={0.1} value={s.exposureEv} onChange={(v) => void patch({ exposureEv: v })} />
      <InlineSlider label="Temperature" unit="K" min={2000} max={12000} step={50} value={s.temperatureK} onChange={(v) => void patch({ temperatureK: v })} />
      <InlineSlider label="Tint" min={-100} max={100} step={1} value={s.tint} onChange={(v) => void patch({ tint: v })} />
      <InlineSlider label="Highlights" min={-100} max={100} step={1} value={s.highlights} onChange={(v) => void patch({ highlights: v })} />
      <InlineSlider label="Shadows" min={-100} max={100} step={1} value={s.shadows} onChange={(v) => void patch({ shadows: v })} />
      <InlineSlider label="Contrast" min={-100} max={100} step={1} value={s.contrast} onChange={(v) => void patch({ contrast: v })} />
      <InlineSelect
        label="View transform"
        value={s.viewTransform}
        options={VIEW_TRANSFORMS.map((id) => ({ value: id, label: VIEW_TRANSFORM_CATALOG[id].label }))}
        onChange={(v) => void patch({ viewTransform: v as ViewTransformId })}
      />
    </div>
  );
}
