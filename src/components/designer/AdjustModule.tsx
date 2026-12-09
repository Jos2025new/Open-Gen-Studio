import { Crop } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { activeLayer } from '../../engine/design/doc';
import { setUi, useStore } from '../../store/store';
import { Button } from '../ui/primitives';
import { DevelopLayerFields } from './DevelopPanel';

/**
 * Adjust module (Fotor / Darktable / DaVinci style):
 * Dedicated image adjustments (tone, white balance, exposure, view transform, live crop),
 * kept strictly separate from object/layer Properties (text, vector, geometry, tokens).
 */
export function AdjustModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const layer = activeLayer(doc);
  const cropActive = useStore((s) => Boolean(s.ui.designerCropActive));

  if (!layer || layer.type !== 'raster') {
    return (
      <div className="panel-extra-pad">
        <p className="empty-block">Select a photo or raster layer to adjust exposure, white balance, tone, and crop.</p>
      </div>
    );
  }

  return (
    <div className="panel-adjust-module">
      <div className="adjust-quick-row">
        <Button
          size="sm"
          variant={cropActive ? 'secondary' : 'ghost'}
          icon={Crop}
          aria-pressed={cropActive}
          title="Live crop on canvas (C)"
          onClick={() => setUi({ designerCropActive: !cropActive, designerBeforeAfter: false })}
        >
          Crop &amp; straight
        </Button>
        <span className="muted num" aria-hidden="true" style={{ fontSize: 'var(--fs-xs)' }}>C</span>
      </div>
      <div className="layer-properties form-stack" aria-label="Image adjustments">
        <DevelopLayerFields sessionId={sessionId} doc={doc} layer={layer} allowInit locked={layer.locked} />
      </div>
    </div>
  );
}
