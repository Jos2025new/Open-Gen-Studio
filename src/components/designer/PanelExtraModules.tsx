import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crop, Sparkles } from '../ui/icons';
import type { DesignDoc, Layer, OpId } from '../../engine/types';
import type { RelativeTo } from '../../engine/design/transform';
import { activeLayer } from '../../engine/design/doc';
import { patchLayer, setActiveLayer } from '../../engine/design/actions';
import { guideCount } from '../../engine/design/guides';
import { FX_DEFS, fxKindsOf } from '../../engine/fx/defs';
import { runFx } from '../../engine/design/fx';
import { OPS } from '../../engine/ops';
import { setUi, toast, useStore } from '../../store/store';
import { Button, Toggle } from '../ui/primitives';
import { OpForm } from '../assets/OpForm';
import { CanvasSize } from './CanvasSize';
import { GuidesCard } from './GuidesCard';
import { consumeInspectorIntent, subscribeInspectorIntent } from './inspectorBus';
import { LayerGeometry } from './LayerGeometry';
import { FxEditor, fxIcon } from './FxPanel';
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
      <div className="fx-quick-group" role="menu">
        {imageOps.map((o) => (
          <button key={o.id} type="button" role="menuitem" className="fx-quick-row fx-quick-btn" onClick={() => setOp(o.id)}>
            <Sparkles size={14} className="fx-quick-icon" aria-hidden="true" />
            <span className="fx-quick-text">
              <span className="fx-quick-name">{o.label}</span>
              {o.description ? <span className="fx-quick-desc">{o.description}</span> : null}
            </span>
            <ChevronRight size={14} className="fx-quick-chev" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function FxModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const layer = activeLayer(doc);
  const fxLayers = doc.layers.filter((l): l is Extract<Layer, { type: 'fx' }> => l.type === 'fx');
  const activeFx = layer?.type === 'fx' ? layer : null;
  const [editing, setEditing] = useState(false);
  useEffect(() => { setEditing(false); }, [doc.id]);
  useEffect(() => { if (!activeFx) setEditing(false); }, [activeFx]);
  const locked = Boolean(layer?.locked);

  // Match an existing FX layer by kind so the quick toggle controls it in-place.
  const findFxByKind = (kind: string) => fxLayers.find((fx) => fx.ops.some((op) => op.kind === kind));

  const toggleKind = (group: 'effect' | 'filter', kind: Parameters<typeof fxKindsOf>[0] extends never ? never : (typeof FX_DEFS)[keyof typeof FX_DEFS] extends never ? never : keyof typeof FX_DEFS, on: boolean) => {
    if (locked) return;
    const existing = findFxByKind(kind);
    if (existing) {
      patchLayer(sessionId, doc.id, existing.id, { visible: on });
      return;
    }
    if (!on) return;
    const placement = !layer
      ? { scope: 'below' as const }
      : { scope: layer.type === 'fx' ? layer.scope : ('layer' as const), above: layer.id };
    const r = runFx(sessionId, doc.id, [{ do: 'add', group, ...placement, ops: [{ kind }], simple: true }]);
    if (r?.error) toast(r.error, 'error');
  };

  const openKind = (group: 'effect' | 'filter', kind: keyof typeof FX_DEFS) => {
    const existing = findFxByKind(kind);
    if (existing) {
      if (!existing.visible) patchLayer(sessionId, doc.id, existing.id, { visible: true });
      setActiveLayer(sessionId, doc.id, existing.id);
      setEditing(true);
      return;
    }
    if (locked) return;
    const placement = !layer
      ? { scope: 'below' as const }
      : { scope: layer.type === 'fx' ? layer.scope : ('layer' as const), above: layer.id };
    const r = runFx(sessionId, doc.id, [{ do: 'add', group, ...placement, ops: [{ kind }], simple: true }]);
    if (r?.error) toast(r.error, 'error');
    else setEditing(true);
  };

  if (editing && activeFx) {
    return (
      <div className="panel-extra-stack">
        <div className="fx-drill-head">
          <button type="button" className="fx-drill-back" onClick={() => setEditing(false)}>
            <ChevronLeft size={14} />
            <span>All Fx</span>
          </button>
          <span className="fx-drill-title">{activeFx.name}</span>
        </div>
        <div className="panel-extra-pad">
          <FxEditor key={activeFx.id} sessionId={sessionId} doc={doc} layer={activeFx} />
        </div>
      </div>
    );
  }

  const customFxLayers = fxLayers.filter((fx) => !fx.simple || fx.ops.length !== 1);

  return (
    <div className="panel-extra-stack panel-fx-quick">
      {customFxLayers.length > 0 && (
        <div className="panel-fx-chips" role="list" aria-label="Custom FX layers in document">
          {customFxLayers.map((fx) => {
            const Icon = fxIcon(fx.group);
            return (
              <button
                key={fx.id}
                type="button"
                className={`panel-fx-chip${activeFx?.id === fx.id ? ' is-active' : ''}`}
                onClick={() => { setActiveLayer(sessionId, doc.id, fx.id); setEditing(true); }}
              >
                <Icon size={12} />
                <span>{fx.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {locked && <p className="field-hint" style={{ padding: '0 var(--sp-2)' }}>Unlock &ldquo;{layer!.name}&rdquo; to add FX.</p>}
      {(['effect', 'filter'] as const).map((group) => (
        <div key={group} className="fx-quick-section">
          <div className="fx-quick-label">{group === 'effect' ? 'Effects' : 'Filters'}</div>
          <div className="fx-quick-group">
            {fxKindsOf(group).map((kind) => {
              const existing = findFxByKind(kind);
              const isOn = Boolean(existing?.visible);
              return (
                <div key={kind} className={`fx-quick-row${isOn ? ' is-on' : ''}`}>
                  <button
                    type="button"
                    className="fx-quick-main"
                    disabled={locked && !existing}
                    title={FX_DEFS[kind].description}
                    onClick={() => openKind(group, kind)}
                  >
                    <span className="fx-quick-name">{FX_DEFS[kind].label}</span>
                  </button>
                  <Toggle
                    checked={isOn}
                    label={`${isOn ? 'Turn off' : 'Turn on'} ${FX_DEFS[kind].label}`}
                    onChange={(on) => toggleKind(group, kind, on)}
                  />
                  <button
                    type="button"
                    className="fx-quick-open"
                    aria-label={`Configure ${FX_DEFS[kind].label}`}
                    disabled={locked && !existing}
                    onClick={() => openKind(group, kind)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
