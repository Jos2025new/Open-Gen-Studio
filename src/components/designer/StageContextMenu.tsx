import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Layers as LayersIcon,
  Lock,
  SlidersHorizontal,
  Sun,
  Trash,
  Unlock,
  Upload,
} from '../ui/icons';
import type { DesignDoc, Layer } from '../../engine/types';
import { deleteLayer, duplicateLayer, moveLayer, patchLayer, reorderLayer } from '../../engine/design/actions';
import { MenuItem } from '../ui/primitives';
import { requestInspectorFocus } from './inspectorBus';
import { ObjectMenuItems } from './ObjectContextMenu';
import { ContextMenuShell } from './ContextMenuShell';
import { MenuSub } from './MenuSub';

/**
 * Right-click canvas context menu for the active layer (or, on a picked shape, the object menu: ObjectContextMenu.tsx) (Photoroom-inspired):
 * Duplicate, Delete, Layers order (Front/Back/Forward/Backward), Replace, Remove BG, Adjust & Fx.
 */
export function StageContextMenu({
  sessionId,
  doc,
  layer,
  at,
  object = false,
  board = false,
  onClose,
}: {
  sessionId: string;
  doc: DesignDoc;
  layer: Layer;
  at: { x: number; y: number };
  /** The right-click landed on a picked object: show the object menu instead of the layer one. */
  object?: boolean;
  /** Embedded Studio board mode: hides full-Designer inspector shortcuts. */
  board?: boolean;
  onClose: () => void;
}) {
  const idx = doc.layers.findIndex((l) => l.id === layer.id);
  const canForward = idx >= 0 && idx < doc.layers.length - 1;
  const canBackward = idx > 0;

  return (
    <ContextMenuShell at={at} label={object ? 'Object actions' : `Layer actions for ${layer.name}`} onClose={onClose}>
      {({ subLeft, run }) => <>
        {object ? <ObjectMenuItems sessionId={sessionId} doc={doc} subLeft={subLeft} run={run} /> : <>
        <MenuItem
          icon={Copy}
          label="Duplicate"
          disabled={layer.locked}
          onClick={() => run(() => duplicateLayer(sessionId, doc.id, layer.id))}
        />
        <MenuItem
          icon={Trash}
          label="Delete"
          danger
          disabled={layer.locked}
          onClick={() => run(() => deleteLayer(sessionId, doc.id, layer.id))}
        />
        <MenuItem
          icon={layer.visible ? EyeOff : Eye}
          label={layer.visible ? 'Hide layer' : 'Show layer'}
          onClick={() => run(() => patchLayer(sessionId, doc.id, layer.id, { visible: !layer.visible }))}
        />
        <MenuItem
          icon={layer.locked ? Unlock : Lock}
          label={layer.locked ? 'Unlock layer' : 'Lock layer'}
          onClick={() => run(() => patchLayer(sessionId, doc.id, layer.id, { locked: !layer.locked }))}
        />
        <hr className="pc-menu-sep" />
        <MenuSub icon={LayersIcon} label="Layers order" left={subLeft} disabled={doc.layers.length < 2}>
          <MenuItem icon={ArrowUp} label="Bring to front" disabled={!canForward} onClick={() => run(() => reorderLayer(sessionId, doc.id, layer.id, doc.layers.length - 1))} />
          <MenuItem icon={ArrowUp} label="Bring forward" disabled={!canForward} onClick={() => run(() => moveLayer(sessionId, doc.id, layer.id, 1))} />
          <MenuItem icon={ArrowDown} label="Send backward" disabled={!canBackward} onClick={() => run(() => moveLayer(sessionId, doc.id, layer.id, -1))} />
          <MenuItem icon={ArrowDown} label="Send to back" disabled={!canBackward} onClick={() => run(() => reorderLayer(sessionId, doc.id, layer.id, 0))} />
        </MenuSub>
        {layer.type === 'raster' && !board && (
          <>
            <hr className="pc-menu-sep" />
            <MenuItem
              icon={Upload}
              label="Replace / Insert image"
              onClick={() => run(() => requestInspectorFocus('uploads'))}
            />
            <MenuItem
              icon={Eraser}
              label="Remove background"
              disabled={layer.locked}
              onClick={() => run(() => requestInspectorFocus('ai', { aiOp: 'remove_bg' }))}
            />
            <MenuItem
              icon={SlidersHorizontal}
              label="Adjust"
              onClick={() => run(() => requestInspectorFocus('adjust'))}
            />
            <MenuItem
              icon={Sun}
              label="Effects (Fx)"
              onClick={() => run(() => requestInspectorFocus('fx'))}
            />
          </>
        )}
        </>}
      </>}
    </ContextMenuShell>
  );
}
