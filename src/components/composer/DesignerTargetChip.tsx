import { activeDoc } from '../../engine/design/actions';
import { activeLayer } from '../../engine/design/doc';
import { setComposer, useStore } from '../../store/store';
import { Layers } from '../ui/icons';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Chip } from '../ui/primitives';

export function DesignerTargetChip({ checkbox = false }: { checkbox?: boolean } = {}) {
  const sessionId = useStore((s) => s.activeSessionId);
  const target = useStore((s) => s.composer.designerTarget);
  const doc = useStore(() => activeDoc(sessionId));
  const layer = activeLayer(doc);
  const pop = usePopover();
  const canReplace = layer?.type === 'raster' && !layer.locked;
  const effective = target === 'replace' && canReplace ? 'replace' : 'new';
  if (checkbox) {
    return (
      <label
        className={`side-new-layer-check${!canReplace ? ' is-disabled' : ''}`}
        data-tip={!doc?.layers.length ? 'Becomes layer 1' : canReplace ? `Uncheck to replace “${layer!.name}”` : `“${layer?.name ?? 'Active'}” cannot be replaced`}
      >
        <input
          type="checkbox"
          checked={effective === 'new'}
          disabled={!canReplace}
          onChange={(e) => setComposer({ designerTarget: e.target.checked ? 'new' : 'replace' })}
        />
        <span>New layer</span>
      </label>
    );
  }
  return (
    <>
      <Chip ref={pop.ref} icon={Layers} active={pop.open} onClick={pop.toggle} data-tip="Where the generated image goes">
        {!doc?.layers.length ? 'Layer 1' : effective === 'replace' ? `Replace “${layer?.name}”` : 'New layer'}
      </Chip>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={280} label="Target layer">
        <PopoverHeader title="Target" sub="Generated images only go on raster layers." />
        <div className="menu">
          <button
            type="button"
            className={`menu-item ${effective === 'new' ? 'is-active' : ''}`}
            onClick={() => {
              setComposer({ designerTarget: 'new' });
              pop.close();
            }}
          >
            <span className="menu-text">
              <span className="menu-label">New raster layer</span>
              <span className="menu-detail">{doc?.layers.length ? 'Above the active layer' : 'Becomes layer 1'}</span>
            </span>
          </button>
          <button
            type="button"
            className={`menu-item ${effective === 'replace' ? 'is-active' : ''}`}
            disabled={!canReplace}
            onClick={() => {
              setComposer({ designerTarget: 'replace' });
              pop.close();
            }}
          >
            <span className="menu-text">
              <span className="menu-label">Replace active layer</span>
              <span className="menu-detail">
                {canReplace ? `Pixels of “${layer!.name}”` : layer ? `“${layer.name}” is a ${layer.locked ? 'locked' : layer.type} layer` : 'No active layer'}
              </span>
            </span>
          </button>
        </div>
      </Popover>
    </>
  );
}
