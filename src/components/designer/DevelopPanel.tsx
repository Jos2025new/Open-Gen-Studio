import { useEffect, useState, useSyncExternalStore } from 'react';
import type { DesignDoc, RasterLayer } from '../../engine/types';
import {
  autoDevelopLayer,
  getDevelopVersion,
  initRasterDevelop,
  resetDevelopLayer,
  subscribeDevelop,
  syncDevelopPreview,
  updateDevelopSettings,
} from '../../engine/color/developEngine';
import { DEFAULT_DEVELOP_SETTINGS, VIEW_TRANSFORMS, type DevelopSettings, type ViewTransformId } from '../../engine/color/developTypes';
import { VIEW_TRANSFORM_CATALOG } from '../../engine/color/viewTransform';
import { setUi, toast, useStore } from '../../store/store';
import { Contrast, RotateCcw, SlidersHorizontal } from '../ui/icons';
import { Button } from '../ui/primitives';
import { InlineSelect, InlineSlider } from './InlineControls';

/* Non-destructive Develop section inside Layer properties for RAW, EXR and regular 8/16-bit photos. */

const NEUTRAL_RASTER: Omit<DevelopSettings, 'sourceHash' | 'sourceFormat'> = {
  ...DEFAULT_DEVELOP_SETTINGS,
  viewTransform: 'standard-srgb-v1',
};

/** Pure helper: true whenever any tone/WB slider OR viewTransform differs from neutral. */
export function isDevelopDirty(
  settings: DevelopSettings | undefined,
  defaultTransform: ViewTransformId = 'standard-srgb-v1',
): boolean {
  if (!settings) return false;
  return (
    settings.exposureEv !== 0
    || settings.temperatureK !== 6500
    || settings.tint !== 0
    || settings.highlights !== 0
    || settings.shadows !== 0
    || settings.contrast !== 0
    || settings.viewTransform !== defaultTransform
  );
}

export function DevelopLayerFields({
  sessionId,
  doc,
  layer,
  allowInit = false,
  locked = false,
}: {
  sessionId: string;
  doc: DesignDoc;
  layer: RasterLayer;
  allowInit?: boolean;
  locked?: boolean;
}) {
  useSyncExternalStore(subscribeDevelop, getDevelopVersion, getDevelopVersion);
  const beforeAfter = useStore((s) => Boolean(s.ui.designerBeforeAfter));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    syncDevelopPreview(layer);
  }, [layer.id, layer.develop]);

  const existing = layer.develop;
  if (!existing && !allowInit) return null;
  const s = existing ?? { ...NEUTRAL_RASTER, sourceHash: `raster:${layer.id}`, sourceFormat: 'raster' as const };

  const patch = async (p: Parameters<typeof updateDevelopSettings>[3]) => {
    try {
      if (!layer.develop) {
        await initRasterDevelop(sessionId, doc.id, layer.id, { settings: p, recordHistory: true });
        return;
      }
      await updateDevelopSettings(sessionId, doc.id, layer.id, p, { recordHistory: true });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Develop update failed.', 'error');
    }
  };

  const runAuto = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await autoDevelopLayer(sessionId, doc.id, layer.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Auto-Develop failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    if (!layer.develop) return;
    void resetDevelopLayer(sessionId, doc.id, layer.id).catch((err) => {
      toast(err instanceof Error ? err.message : 'Develop reset failed.', 'error');
    });
  };

  const defaultTransform: ViewTransformId = s.sourceFormat === 'raster'
    ? 'standard-srgb-v1'
    : DEFAULT_DEVELOP_SETTINGS.viewTransform;
  const isDirty = isDevelopDirty(existing, defaultTransform);

  return (
    <div className="develop-layer-fields" data-testid="develop-layer-fields">
      <div className="color-pop-meta">
        <span className="field-label">{s.sourceFormat === 'raster' ? 'Photo Develop' : 'RAW / EXR Develop'}</span>
        <span className="muted" title={`Immutable source (${s.sourceHash.slice(0, 12)}…)`}>
          {s.sourceFormat.toUpperCase()} · {VIEW_TRANSFORM_CATALOG[s.viewTransform].label.split(' ')[0]}
        </span>
      </div>
      <div className="develop-quick-actions">
        <Button size="sm" variant="secondary" icon={SlidersHorizontal} disabled={busy || locked} onClick={() => void runAuto()} title="Local Auto-Develop ($0, reversible)">
          Auto-Develop
        </Button>
        {(existing || beforeAfter) && (
          <Button
            size="sm"
            variant={beforeAfter ? 'secondary' : 'ghost'}
            icon={Contrast}
            aria-pressed={beforeAfter}
            data-testid="develop-before-after-btn"
            disabled={busy}
            onClick={() => setUi({ designerBeforeAfter: !beforeAfter, ...(beforeAfter ? {} : { designerCropActive: false }) })}
            title="Compare original before Develop (\)"
          >
            Before / After
          </Button>
        )}
        {isDirty && (
          <Button size="sm" variant="ghost" icon={RotateCcw} disabled={busy || locked} onClick={reset} title="Reset develop adjustments">
            Reset
          </Button>
        )}
      </div>
      <fieldset className="layer-properties-lock form-stack" disabled={locked}>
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
      </fieldset>
    </div>
  );
}
