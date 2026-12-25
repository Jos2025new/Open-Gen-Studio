import { CopyPlus, Eye, EyeOff, Lock, Plus, Trash, Unlock } from '../ui/icons';
import { IconButton } from '../ui/primitives';
import { addEmptyLayer, deleteLayers, duplicateLayer, patchLayer, setActiveLayer } from '../../engine/design/actions';
import { layerSelection, pickLayer, pickLayerRange, useLayerSelection } from '../../engine/design/selection';
import type { DesignDoc } from '../../engine/types';

/** Compact layers popover for the embedded Designer: add, visibility, pick, duplicate, lock and delete. */
export function EmbeddedLayers({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  useLayerSelection((st) => st.byDoc[doc.id]);
  const picked = new Set(layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id)));

  return (
    <div className="studio-layers-wrap">
      <div className="studio-layers-head">
        <span>Layers</span>
        <IconButton icon={Plus} label="New layer" size="sm" onClick={() => addEmptyLayer(sessionId, doc.id, 'vector')} />
      </div>
      {!doc.layers.length ? (
        <p className="studio-layers muted">No layers yet.</p>
      ) : (
        <ul className="studio-layers" aria-label="Layers">
          {[...doc.layers].reverse().map((l) => (
            <li key={l.id} className={`studio-layer ${picked.has(l.id) ? 'is-active' : ''} ${l.visible ? '' : 'is-hidden'}`}>
              <IconButton
                icon={l.visible ? Eye : EyeOff}
                label={`${l.visible ? 'Hide' : 'Show'} ${l.name}`}
                size="sm"
                onClick={() => patchLayer(sessionId, doc.id, l.id, { visible: !l.visible })}
              />
              <button
                type="button"
                className="studio-layer-name"
                aria-pressed={l.id === doc.activeLayerId}
                onClick={(e) => {
                  if (e.shiftKey && !(e.ctrlKey || e.metaKey)) {
                    pickLayerRange(doc.id, doc.activeLayerId, l.id, doc.layers.map((x) => x.id));
                    return;
                  }
                  pickLayer(doc.id, l.id, e.ctrlKey || e.metaKey, [...picked]);
                  setActiveLayer(sessionId, doc.id, l.id);
                }}
              >
                {l.name}
              </button>
              <span className="studio-layer-actions">
                <IconButton icon={CopyPlus} label={`Duplicate ${l.name}`} size="sm" onClick={() => duplicateLayer(sessionId, doc.id, l.id)} />
                <IconButton
                  icon={l.locked ? Lock : Unlock}
                  label={`${l.locked ? 'Unlock' : 'Lock'} ${l.name}`}
                  size="sm"
                  active={Boolean(l.locked)}
                  onClick={() => patchLayer(sessionId, doc.id, l.id, { locked: !l.locked })}
                />
                <IconButton icon={Trash} label={`Delete ${l.name}`} size="sm" disabled={Boolean(l.locked)} onClick={() => deleteLayers(sessionId, doc.id, [l.id])} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
