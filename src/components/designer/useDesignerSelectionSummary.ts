import type { DesignDoc, VectorShape } from '../../engine/types';
import { activeLayer } from '../../engine/design/doc';
import { pickGroups } from '../../engine/design/multiObjectOps';
import { useObjectSelection, useShapeEdit } from '../../engine/design/objectSelection';
import { layerSelection, useLayerSelection } from '../../engine/design/selection';
import { useStore } from '../../store/store';
import { useEditCount } from './EditCard';
import { usePickedShape } from './ShapeLookFields';

export function useDesignerSelectionSummary(doc: DesignDoc) {
  const tool = useStore((s) => s.ui.tool);
  const selectMode = useStore((s) => s.ui.selectMode ?? 'objects');
  const objectSelection = useObjectSelection((st) => st.byDoc[doc.id] ?? null);
  const layerPicks = useLayerSelection((st) => st.byDoc[doc.id]);
  const shapeEdit = useShapeEdit((st) => st.byDoc[doc.id]);
  const pickedShape = usePickedShape(doc);
  const editCount = useEditCount(doc);
  const active = activeLayer(doc);
  const pickedGroups = pickGroups(doc, objectSelection ?? []);
  const pickedShapes: VectorShape[] = pickedGroups.flatMap((g) => (g.layer.type === 'vector' ? g.layer.shapes.filter((s) => g.ids.includes(s.id)) : []));
  const multiLayerCount = layerSelection(doc.id, doc.activeLayerId, doc.layers.map((l) => l.id)).length;
  return {
    tool,
    selectMode,
    objectSelection,
    layerPicks,
    shapeEdit,
    pickedShape,
    editCount,
    active,
    pickedShapes,
    multiLayerCount,
  };
}
