import { useEffect, useRef, useState } from 'react';
import { Crop, Sparkles } from '../ui/icons';
import type { DesignDoc, Layer, OpId } from '../../engine/types';
import type { RelativeTo } from '../../engine/design/transform';
import { activeLayer } from '../../engine/design/doc';
import { setActiveLayer } from '../../engine/design/actions';
import { guideCount } from '../../engine/design/guides';
import { OPS } from '../../engine/ops';
import { setUi, useStore } from '../../store/store';
import { Button, MenuItem } from '../ui/primitives';
import { OpForm } from '../assets/OpForm';
import { CanvasSize } from './CanvasSize';
import { GuidesCard } from './GuidesCard';
import { consumeInspectorIntent, subscribeInspectorIntent } from './inspectorBus';
import { LayerGeometry } from './LayerGeometry';
import { FxCatalogList, FxEditor, fxIcon } from './FxPanel';
import { EditOps, ToolSettings } from './ToolSettings';

export function ToolModule({
  sessionId,
  doc,
  selectedCurve,
}: {
  sessionId: string;
  doc: DesignDoc;
  selectedCurve: { layerId: string; strokeId: string } | null;
}) {
  const tool = useStore((s) => s.ui.tool);
  const [alignPrefs, setAlignPrefs] = useState<{ relativeTo: RelativeTo | null; alignAsGroup: boolean }>({
    relativeTo: null,
    alignAsGroup: false,
  });

  return (
    <section className={`sidebar-tool-settings settings-${tool}`} aria-label="Active tool settings">
      {tool === 'move' && (
        <section id="designer-align-panel" className="sidebar-align-settings" aria-label="Align settings">
          <h3>Align</h3>
          <EditOps
            sessionId={sessionId}
            doc={doc}
            panelOnly
            alignPanel={{
              ...alignPrefs,
              setRelativeTo: (relativeTo) => setAlignPrefs((v) => ({ ...v, relativeTo })),
              setAlignAsGroup: (alignAsGroup) => setAlignPrefs((v) => ({ ...v, alignAsGroup })),
            }}
          />
        </section>
      )}
      {tool === 'hand' ? (
        <p className="field-hint">Pan has no additional settings.</p>
      ) : tool === 'zoom' ? (
        <p className="field-hint">Drag up or right to zoom in, down or left to zoom out · click zooms in · Alt-click zooms out.</p>
      ) : (
        <ToolSettings sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />
      )}
    </section>
  );
}

export function TransformModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const layer = activeLayer(doc);
  const cropActive = useStore((s) => Boolean(s.ui.designerCropActive));
  const [alignPrefs, setAlignPrefs] = useState<{ relativeTo: RelativeTo | null; alignAsGroup: boolean }>({ relativeTo: null, alignAsGroup: false });
  const guidesRef = useRef<HTMLDetailsElement>(null);
  const [guidesOpen, setGuidesOpen] = useState(true);
  const count = guideCount(doc);

  useEffect(() => {
    const focusGuides = () => {
      setGuidesOpen(true);
      requestAnimationFrame(() => guidesRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }));
    };
    if (consumeInspectorIntent('transform')?.section === 'guides') focusGuides();
    return subscribeInspectorIntent('transform', (intent) => {
      if (intent.section === 'guides') focusGuides();
    });
  }, []);

  return (
    <div className="panel-extra-stack">
      <details className="layer-details" open>
        <summary>Align</summary>
        <div className="panel-extra-pad"><EditOps sessionId={sessionId} doc={doc} panelOnly alignPanel={{ ...alignPrefs, setRelativeTo: (relativeTo) => setAlignPrefs((v) => ({ ...v, relativeTo })), setAlignAsGroup: (alignAsGroup) => setAlignPrefs((v) => ({ ...v, alignAsGroup })) }} /></div>
      </details>
      {layer && layer.type !== 'fx' && (
        <details className="layer-details" open>
          <summary>Layer transform · {layer.name}</summary>
          <fieldset className="layer-properties form-stack" disabled={layer.locked}>
            <LayerGeometry sessionId={sessionId} doc={doc} layer={layer} />
          </fieldset>
        </details>
      )}
      <details className="layer-details" open>
        <summary>Page &amp; crop</summary>
        <div className="panel-extra-pad">
          <div className="transform-live-crop-row">
            <Button
              size="sm"
              variant={cropActive ? 'secondary' : 'ghost'}
              icon={Crop}
              aria-pressed={cropActive}
              data-testid="live-crop-btn"
              title="Live crop on canvas (C)"
              onClick={() => setUi({ designerCropActive: !cropActive, designerBeforeAfter: false })}
            >
              Live crop
            </Button>
            <span className="muted num" aria-hidden="true" style={{ fontSize: 'var(--fs-xs)' }}>C</span>
          </div>
          <CanvasSize sessionId={sessionId} doc={doc} inline />
        </div>
      </details>
      <details
        ref={guidesRef}
        className="layer-details"
        data-section="guides"
        open={guidesOpen}
        onToggle={(e) => setGuidesOpen(e.currentTarget.open)}
      >
        <summary>Guides &amp; rulers{count > 0 ? ` · ${count}` : ''}</summary>
        <div className="panel-extra-pad">
          <GuidesCard sessionId={sessionId} doc={doc} />
        </div>
      </details>
    </div>
  );
}

export function AiOpsModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const layer = activeLayer(doc);
  const [op, setOp] = useState<OpId | null>(null);
  const prevLayerId = useRef(layer?.id);
  useEffect(() => {
    if (prevLayerId.current !== layer?.id) {
      prevLayerId.current = layer?.id;
      setOp(null);
    }
  }, [layer?.id]);
  useEffect(() => {
    const apply = (next?: OpId) => {
      if (next && OPS[next]) setOp(next);
    };
    apply(consumeInspectorIntent('ai')?.aiOp);
    return subscribeInspectorIntent('ai', (intent) => apply(intent.aiOp));
  }, []);
  const imageOps = Object.values(OPS).filter((o) => o.input === 'image' && o.output === 'image' && o.id !== 'fx');

  if (!layer || layer.type !== 'raster') {
    return (
      <div className="panel-extra-pad">
        <p className="empty-block">Select a raster image layer to run AI operations (relight, upscale, remove background…).</p>
      </div>
    );
  }
  if (layer.locked) {
    return (
      <div className="panel-extra-pad">
        <p className="empty-block">Unlock &ldquo;{layer.name}&rdquo; to run AI operations.</p>
      </div>
    );
  }
  if (op) {
    return (
      <div className="panel-extra-pad">
        <OpForm
          key={`${layer.id}:${op}`}
          op={op}
          target={{ kind: 'layer', sessionId, docId: doc.id, layerId: layer.id }}
          onClose={() => setOp(null)}
          onBack={() => setOp(null)}
        />
      </div>
    );
  }
  return (
    <div className="panel-ai-list">
      <p className="muted panel-ai-caption">Target: <strong>{layer.name}</strong> · result lands on a new layer</p>
      <div className="menu" role="menu">
        {imageOps.map((o) => (
          <MenuItem key={o.id} icon={Sparkles} label={o.label} detail={o.description} onClick={() => setOp(o.id)} />
        ))}
      </div>
    </div>
  );
}

export function FxModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const layer = activeLayer(doc);
  const fxLayers = doc.layers.filter((l): l is Extract<Layer, { type: 'fx' }> => l.type === 'fx');
  const activeFx = layer?.type === 'fx' ? layer : null;
  const [adding, setAdding] = useState(false);
  useEffect(() => { setAdding(false); }, [doc.id, activeFx?.id]);
  const showCatalog = adding || !activeFx;

  return (
    <div className="panel-extra-stack">
      {fxLayers.length > 0 && (
        <div className="panel-fx-chips" role="list" aria-label="FX layers in document">
          {fxLayers.map((fx) => {
            const Icon = fxIcon(fx.group);
            const selected = !adding && activeFx?.id === fx.id;
            return (
              <button
                key={fx.id}
                type="button"
                className={`panel-fx-chip${selected ? ' is-active' : ''}`}
                onClick={() => { setAdding(false); setActiveLayer(sessionId, doc.id, fx.id); }}
              >
                <Icon size={12} />
                <span>{fx.name}</span>
              </button>
            );
          })}
          {activeFx && (
            <button
              type="button"
              className={`panel-fx-chip${adding ? ' is-active' : ''}`}
              onClick={() => setAdding((v) => !v)}
            >
              <span>{adding ? 'Back to editor' : '+ Add FX'}</span>
            </button>
          )}
        </div>
      )}
      {showCatalog ? (
        <div className="panel-ai-list">
          <FxCatalogList sessionId={sessionId} doc={doc} layer={layer} onAdded={() => setAdding(false)} />
        </div>
      ) : (
        <div className="panel-extra-pad">
          <FxEditor key={activeFx.id} sessionId={sessionId} doc={doc} layer={activeFx} />
        </div>
      )}
    </div>
  );
}
