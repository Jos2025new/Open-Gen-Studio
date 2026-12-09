import type { DesignDoc, Layer, VectorShape } from '../../engine/types';
import { activeLayer } from '../../engine/design/doc';
import { patchLayer } from '../../engine/design/actions';
import { paintOpacity, paintOpacityPatch } from '../../engine/design/shapeLook';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import { pickedIn, useObjectSelection } from '../../engine/design/objectSelection';
import { FxEditor } from './FxPanel';
import { InlineColor, InlineSlider, InlineToggle } from './InlineControls';
import { LayerGeometry } from './LayerGeometry';
import { ShapeLookFields, ShapeSizeFields } from './ShapeLookFields';
import { StrokeStyleFields } from './StrokeStyleFields';
import { TextLayerFields, TokenModeField } from './TokenFields';

function focusModule(id: 'fx' | 'transform' | 'adjust') {
  const el = document.querySelector<HTMLElement>(`.dock-module[data-module="${id}"], .floating-module[data-floating-module="${id}"]`);
  if (!el) {
    window.dispatchEvent(new CustomEvent('ogs:panel-focus-module', { detail: id }));
    return;
  }
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  el.querySelector<HTMLElement>('button, input, select, [tabindex="0"]')?.focus();
}

export function PropertiesModule({
  sessionId,
  doc,
  fxOpen = false,
  transformOpen = false,
}: {
  sessionId: string;
  doc: DesignDoc;
  fxOpen?: boolean;
  transformOpen?: boolean;
}) {
  const layer = activeLayer(doc);
  const objPick = useObjectSelection((st) => st.byDoc[doc.id]);
  const patch = (value: Partial<Layer>) => {
    if (layer && !layer.locked) patchLayer(sessionId, doc.id, layer.id, value);
  };

  if (!layer) return <p className="empty-block">Select a layer to see its properties.</p>;

  const delegatedFx = layer.type === 'fx' && fxOpen;
  const delegatedTransform = layer.type !== 'fx' && transformOpen;

  return (
    <div className="panel-props-module">
      <TokenModeField sessionId={sessionId} doc={doc} />
      {delegatedFx && (
        <div className="panel-props-delegated">
          <span>Editing in Effects (FX)</span>
          <button type="button" className="link" onClick={() => focusModule('fx')}>Focus FX</button>
        </div>
      )}
      {delegatedTransform && (
        <div className="panel-props-delegated">
          <span>Geometry in Transform &amp; Page</span>
          <button type="button" className="link" onClick={() => focusModule('transform')}>Focus Transform</button>
        </div>
      )}
      <div className="layer-properties form-stack" aria-label="Layer properties">
          {layer.type === 'raster' && (
            <div className="panel-props-delegated">
              <span>Tone &amp; color live in Adjust</span>
              <button type="button" className="link" onClick={() => focusModule('adjust')}>Open Adjust</button>
            </div>
          )}
          <fieldset className="layer-properties-lock form-stack" disabled={layer.locked}>
          {layer.type === 'fx' ? (
            !delegatedFx && <FxEditor key={layer.id} sessionId={sessionId} doc={doc} layer={layer} />
          ) : !delegatedTransform ? (
            <LayerGeometry sessionId={sessionId} doc={doc} layer={layer} />
          ) : null}
          {layer.type === 'raster' && layer.sourceAssetId && (
            <InlineToggle label="Allow painting on this image" checked={!!layer.allowPaint} onChange={(v) => patch({ allowPaint: v })} />
          )}
          {layer.type === 'text' && <TextLayerFields layer={layer} onChange={patch} />}
          {layer.type === 'vector' && layer.strokes?.length ? (() => {
            const pickedHere = layer.strokes.filter((st) => pickedIn(objPick, layer.id).includes(st.id));
            const targets = pickedHere.length ? pickedHere : layer.strokes;
            const ids = new Set(targets.map((st) => st.id));
            return (
              <>
                <p className="muted">
                  {pickedHere.length
                    ? `Styling ${pickedHere.length} picked stroke${pickedHere.length === 1 ? '' : 's'} of ${layer.strokes.length}.`
                    : `No stroke picked: changes apply to all ${layer.strokes.length} strokes. Pick one with Edit (click; Ctrl-click for more) to style it alone.`}
                </p>
                <StrokeStyleFields
                  value={targets[targets.length - 1]}
                  onChange={(p) => patch({ strokes: layer.strokes!.map((st) => (ids.has(st.id) ? { ...st, ...p } : st)) })}
                />
              </>
            );
          })() : null}
          {layer.type === 'vector' && (layer.shapes.length > 0 || !layer.strokes?.length) && (() => {
            const pickedShapes = layer.shapes.filter((s) => pickedIn(objPick, layer.id).includes(s.id));
            const set = (id: string, p: Partial<VectorShape>) =>
              patch({ shapes: layer.shapes.map((x) => (x.id === id ? { ...x, ...p } : x)) });
            return (
              <>
                <p className="muted">
                  {pickedShapes.length
                    ? `Picked shape ${pickedShapes.length === 1 ? '' : `(${pickedShapes.length}) `}of ${layer.shapes.length}.`
                    : `${layer.shapes.length} shapes · draw on the canvas to add more.`}
                </p>
                {(pickedShapes.length ? pickedShapes : layer.shapes).map((s) => (
                  <div className="shape-properties" key={s.id}>
                    <strong>{s.type} {layer.shapes.indexOf(s) + 1}</strong>
                    <InlineColor
                      label="Fill"
                      value={s.fill ?? '#d4f25a'}
                      token={tokenOf(s, 'fill')}
                      showValue
                      onChange={(c, t, p) => set(s.id, tokenPatch('fill', c, t, p))}
                      alpha={{ value: paintOpacity(s, 'fill'), onChange: (o) => set(s.id, paintOpacityPatch('fill', o)) }}
                    />
                    <InlineColor
                      label="Stroke"
                      value={s.stroke ?? '#ffffff'}
                      token={tokenOf(s, 'stroke')}
                      showValue
                      onChange={(c, t, p) => set(s.id, tokenPatch('stroke', c, t, p))}
                      alpha={{ value: paintOpacity(s, 'stroke'), onChange: (o) => set(s.id, paintOpacityPatch('stroke', o)) }}
                    />
                    <InlineSlider
                      label="Stroke width"
                      unit="px"
                      min={0}
                      max={40}
                      allowManualOverflow
                      value={s.strokeWidth}
                      onChange={(strokeWidth) => set(s.id, { strokeWidth })}
                    />
                    <ShapeSizeFields sessionId={sessionId} docId={doc.id} layerId={layer.id} shape={s} />
                    <ShapeLookFields value={s} corners={s.type === 'rect'} smoothing blur onChange={(p) => set(s.id, p)} />
                  </div>
                ))}
              </>
            );
          })()}
          </fieldset>
      </div>
    </div>
  );
}
