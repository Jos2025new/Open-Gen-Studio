import { Brush as BrushIcon, Circle, Droplet, Eraser, Layers as LayersIcon, MousePointer2, PenTool, Shapes, Type } from '../ui/icons';
import type { DesignDoc, VectorShape } from '../../engine/types';
import type { Stroke } from '../../engine/strokeTypes';
import type { DesignTool } from '../../engine/design/rules';
import { patchLayer } from '../../engine/design/actions';
import { patchPickedShapes, patchPickedStrokes } from '../../engine/design/multiObjectOps';
import { objectPicks, useObjectSelection } from '../../engine/design/objectSelection';
import { paintOpacity, paintOpacityPatch } from '../../engine/design/shapeLook';
import { IconButton } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ElementsCard } from '../designer/ElementsCard';
import { strokePageScale } from '../designer/StrokeEditBar';
import type { TokenRef } from '../../engine/libraryTypes';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import { InlineColor, InlineSlider, useHistoryDrag } from '../designer/InlineControls';
import { setUi, useStore } from '../../store/store';
import { EmbeddedLayers } from './EmbeddedLayers';

/** Tools the embedded whiteboard Designer offers. */
export const EMBEDDED_TOOLS: ReadonlySet<DesignTool> = new Set<DesignTool>([
  'move', 'hand', 'lineart', 'eraser', 'text',
  'rect', 'ellipse', 'line', 'curve', 'arrow', 'polygon', 'star', 'sector', 'arc', 'chord',
]);

const SHAPE_TOOLS: DesignTool[] = ['rect', 'ellipse', 'line', 'curve', 'arrow', 'polygon', 'star', 'sector', 'arc', 'chord'];

interface StrokeControl {
  color: string | null;
  token?: TokenRef;
  onColor: (c: string, t?: TokenRef, p?: TokenRef) => void;
  onClear?: () => void;
}

/** Contextual color, size/stroke and opacity: edits picked shapes/strokes (before active layer), active unlocked layer, or the active tool. */
function useEmbeddedControls(sessionId: string, doc: DesignDoc, tool: DesignTool) {
  const uiText = useStore((s) => s.ui.text);
  const uiShape = useStore((s) => s.ui.shape);
  const uiLineart = useStore((s) => s.ui.lineart);
  const uiBrushSize = useStore((s) => s.ui.brush.size);
  useObjectSelection((st) => st.byDoc[doc.id]);

  const activeLayer = doc.layers.find((l) => l.id === doc.activeLayerId);
  const editableLayer = activeLayer && !activeLayer.locked ? activeLayer : undefined;
  const picks = objectPicks(doc.id);

  if (tool === 'text') {
    return {
      color: uiText.color,
      token: tokenOf(uiText, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        setUi({ text: { ...useStore.getState().ui.text, ...tokenPatch('color', c, t, p) }, textColorCustom: true }),
      size: {
        label: 'Text size', unit: 'px', min: 8, max: 500, value: uiText.fontSize,
        set: (fontSize: number) => setUi({ text: { ...useStore.getState().ui.text, fontSize } }),
        disabled: false,
      },
      stroke: null as StrokeControl | null,
      opacity: {
        value: Math.round((uiText.colorOpacity ?? 1) * 100),
        set: (pct: number) => setUi({ text: { ...useStore.getState().ui.text, colorOpacity: pct < 100 ? pct / 100 : undefined } }),
        disabled: false,
      },
    };
  }

  if (SHAPE_TOOLS.includes(tool)) {
    return {
      color: uiShape.fill ?? '#d4f25a',
      token: tokenOf(uiShape, 'fill'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        setUi({ shape: { ...useStore.getState().ui.shape, ...tokenPatch('fill', c, t, p) } }),
      size: {
        label: 'Stroke', unit: 'px', min: 0, max: 40, value: uiShape.strokeWidth,
        set: (strokeWidth: number) => setUi({ shape: { ...useStore.getState().ui.shape, strokeWidth } }),
        disabled: false,
      },
      stroke: {
        color: uiShape.stroke,
        token: tokenOf(uiShape, 'stroke'),
        onColor: (c: string, t?: TokenRef, p?: TokenRef) => {
          const cur = useStore.getState().ui.shape;
          setUi({ shape: { ...cur, ...tokenPatch('stroke', c, t, p), strokeWidth: cur.strokeWidth > 0 ? cur.strokeWidth : 2 } });
        },
        onClear: () => setUi({ shape: { ...useStore.getState().ui.shape, stroke: null, strokeToken: undefined, strokeWidth: 0 } }),
      } as StrokeControl,
      opacity: {
        value: Math.round(paintOpacity(uiShape, 'fill') * 100),
        set: (pct: number) => {
          const v = pct / 100;
          setUi({ shape: { ...useStore.getState().ui.shape, ...paintOpacityPatch('fill', v), ...paintOpacityPatch('stroke', v) } });
        },
        disabled: false,
      },
    };
  }

  if (tool === 'eraser') {
    return {
      color: null,
      token: undefined,
      onColor: () => undefined,
      size: {
        label: 'Eraser size', unit: 'px', min: 1, max: 240, value: uiBrushSize,
        set: (size: number) => setUi({ brush: { ...useStore.getState().ui.brush, size } }),
        disabled: false,
      },
      stroke: null as StrokeControl | null,
      opacity: { value: 100, set: () => undefined, disabled: true },
    };
  }

  if (tool === 'lineart') {
    return {
      color: uiLineart.color,
      token: tokenOf(uiLineart, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        setUi({ lineart: { ...useStore.getState().ui.lineart, ...tokenPatch('color', c, t, p, 'opacity') } }),
      size: {
        label: 'Line size', unit: 'px', min: 1, max: 120, value: uiLineart.size,
        set: (size: number) => setUi({ lineart: { ...useStore.getState().ui.lineart, size } }),
        disabled: false,
      },
      stroke: null as StrokeControl | null,
      opacity: {
        value: Math.round((uiLineart.opacity ?? 1) * 100),
        set: (pct: number) => setUi({ lineart: { ...useStore.getState().ui.lineart, opacity: pct / 100 } }),
        disabled: false,
      },
    };
  }

  // Select / Hand: picked objects (shapes or Lineart strokes) take priority over active layer.
  const pickedShapes: VectorShape[] = [];
  const pickedStrokeGroups: Array<{ layerId: string; strokes: Stroke[] }> = [];
  for (const pk of picks) {
    const l = doc.layers.find((x) => x.id === pk.layerId && x.type === 'vector' && !x.locked && x.visible);
    if (l?.type === 'vector') {
      const idSet = new Set(pk.ids);
      for (const s of l.shapes) if (idSet.has(s.id)) pickedShapes.push(s);
      const strokes = (l.strokes ?? []).filter((st) => idSet.has(st.id));
      if (strokes.length) pickedStrokeGroups.push({ layerId: l.id, strokes });
    }
  }

  const refShape = pickedShapes[0];
  if (refShape) {
    const colorKey = !refShape.fill && refShape.stroke ? 'stroke' : 'fill';
    return {
      color: (colorKey === 'stroke' ? refShape.stroke : refShape.fill) ?? '#d4f25a',
      token: tokenOf(refShape, colorKey),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        patchPickedShapes(sessionId, doc.id, doc, picks, tokenPatch(colorKey, c, t, p)),
      size: {
        label: 'Stroke', unit: 'px', min: 0, max: 40, value: refShape.strokeWidth,
        set: (strokeWidth: number) => {
          const fallbackColor = useStore.getState().ui.shape.stroke ?? '#ffffff';
          patchPickedShapes(sessionId, doc.id, doc, picks, (s) => (
            strokeWidth > 0 && !s.stroke ? { strokeWidth, stroke: fallbackColor } : { strokeWidth }
          ));
        },
        disabled: false,
      },
      stroke: {
        color: refShape.stroke,
        token: tokenOf(refShape, 'stroke'),
        onColor: (c: string, t?: TokenRef, p?: TokenRef) => {
          const colorPatch = tokenPatch('stroke', c, t, p);
          patchPickedShapes(sessionId, doc.id, doc, picks, (s) => ({
            ...colorPatch,
            ...(s.strokeWidth > 0 ? {} : { strokeWidth: 2 }),
          }));
        },
        onClear: () => patchPickedShapes(sessionId, doc.id, doc, picks, { stroke: null, strokeToken: undefined, strokeWidth: 0 }),
      } as StrokeControl,
      opacity: {
        value: Math.round(paintOpacity(refShape, colorKey) * 100),
        set: (pct: number) => {
          const v = pct / 100;
          patchPickedShapes(sessionId, doc.id, doc, picks, { ...paintOpacityPatch('fill', v), ...paintOpacityPatch('stroke', v) });
        },
        disabled: false,
      },
    };
  }

  const refStroke = pickedStrokeGroups[0]?.strokes[0];
  if (refStroke) {
    const applyStrokes = (patch: Partial<Stroke>) => {
      patchPickedStrokes(sessionId, doc.id, doc, picks, (s) => ({
        ...patch,
        ...(patch.size !== undefined ? { size: patch.size / strokePageScale(s) } : {}),
      }));
    };
    return {
      color: refStroke.color,
      token: tokenOf(refStroke, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) => applyStrokes(tokenPatch('color', c, t, p, 'opacity')),
      size: {
        label: 'Line size', unit: 'px', min: 1, max: 120, value: Math.round(refStroke.size * strokePageScale(refStroke) * 10) / 10,
        set: (size: number) => applyStrokes({ size }),
        disabled: false,
      },
      stroke: null as StrokeControl | null,
      opacity: {
        value: Math.round((refStroke.opacity ?? 1) * 100),
        set: (pct: number) => applyStrokes({ opacity: pct / 100 }),
        disabled: false,
      },
    };
  }

  if (editableLayer?.type === 'text') {
    return {
      color: editableLayer.color,
      token: tokenOf(editableLayer, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        patchLayer(sessionId, doc.id, editableLayer.id, tokenPatch('color', c, t, p)),
      size: {
        label: 'Text size', unit: 'px', min: 8, max: 500, value: editableLayer.fontSize,
        set: (fontSize: number) => patchLayer(sessionId, doc.id, editableLayer.id, { fontSize }),
        disabled: false,
      },
      stroke: null as StrokeControl | null,
      opacity: {
        value: Math.round(editableLayer.opacity * 100),
        set: (pct: number) => patchLayer(sessionId, doc.id, editableLayer.id, { opacity: pct / 100 }),
        disabled: false,
      },
    };
  }

  return {
    color: null,
    token: undefined,
    onColor: () => undefined,
    size: { label: 'Stroke', unit: 'px', min: 0, max: 40, value: uiShape.strokeWidth, set: () => undefined, disabled: true },
    stroke: null as StrokeControl | null,
    opacity: {
      value: Math.round((editableLayer?.opacity ?? 1) * 100),
      set: (pct: number) => { if (editableLayer && editableLayer.type === 'raster') patchLayer(sessionId, doc.id, editableLayer.id, { opacity: pct / 100 }); },
      disabled: !editableLayer || editableLayer.type !== 'raster',
    },
  };
}

/**
 * Compact whiteboard bottom bar:
 * Select | Elements | Lineart | Eraser | Text  |  Size/Stroke · Opacity · Color · Layers
 */
export function EmbeddedDesignerBar({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const tool = useStore((s) => s.ui.tool);
  const elementsPop = usePopover();
  const sizePop = usePopover();
  const opacityPop = usePopover();
  const layersPop = usePopover();
  const historyDrag = useHistoryDrag(doc.id);
  const ctrl = useEmbeddedControls(sessionId, doc, tool);
  const isShapeTool = SHAPE_TOOLS.includes(tool);

  return (
    <div className="designer-palette is-docked studio-palette" role="toolbar" aria-label="Whiteboard tools">
      <div className="studio-dock-row">
        <IconButton
          icon={MousePointer2}
          label="Select (Auto-select)"
          size="md"
          active={tool === 'move'}
          aria-pressed={tool === 'move'}
          onClick={() => setUi({ tool: 'move' })}
        />

        <IconButton
          ref={elementsPop.ref}
          icon={Shapes}
          label="Elements & shapes"
          size="md"
          active={elementsPop.open || isShapeTool}
          aria-haspopup="dialog"
          aria-expanded={elementsPop.open}
          onClick={elementsPop.toggle}
        />
        <Popover open={elementsPop.open} anchor={elementsPop.ref} onClose={elementsPop.close} placement="top-start" width={310} label="Elements">
          <ElementsCard sessionId={sessionId} doc={doc} onDone={elementsPop.close} />
        </Popover>

        <IconButton
          icon={PenTool}
          label="Lineart"
          size="md"
          active={tool === 'lineart'}
          aria-pressed={tool === 'lineart'}
          onClick={() => setUi({ tool: 'lineart' })}
        />

        <IconButton
          icon={Eraser}
          label="Eraser"
          size="md"
          active={tool === 'eraser'}
          aria-pressed={tool === 'eraser'}
          onClick={() => setUi({ tool: 'eraser' })}
        />

        <IconButton
          icon={Type}
          label="Text"
          size="md"
          active={tool === 'text'}
          aria-pressed={tool === 'text'}
          onClick={() => setUi({ tool: 'text' })}
        />

        <span className="studio-dock-sep" aria-hidden="true" />

        <IconButton
          ref={sizePop.ref}
          icon={Circle}
          label={ctrl.size.label}
          size="md"
          disabled={ctrl.size.disabled}
          active={sizePop.open}
          aria-haspopup="dialog"
          aria-expanded={sizePop.open}
          onClick={sizePop.toggle}
        />
        <Popover open={sizePop.open} anchor={sizePop.ref} onClose={sizePop.close} width={250} label={ctrl.size.label}>
          <div className="studio-size-pop">
            {ctrl.stroke ? (
              <div className="studio-stroke-row">
                <InlineColor
                  label="Stroke color"
                  value={ctrl.stroke.color ?? '#ffffff'}
                  token={ctrl.stroke.token}
                  {...historyDrag}
                  onChange={ctrl.stroke.onColor}
                />
                {ctrl.stroke.color && ctrl.stroke.onClear ? (
                  <button type="button" className="studio-stroke-clear" onClick={ctrl.stroke.onClear}>None</button>
                ) : null}
              </div>
            ) : null}
            <InlineSlider
              label={ctrl.size.label}
              unit={ctrl.size.unit}
              min={ctrl.size.min}
              max={ctrl.size.max}
              value={ctrl.size.value}
              onChange={ctrl.size.set}
              {...historyDrag}
            />
          </div>
        </Popover>

        <IconButton
          ref={opacityPop.ref}
          icon={Droplet}
          label="Opacity"
          size="md"
          disabled={ctrl.opacity.disabled}
          active={opacityPop.open}
          aria-haspopup="dialog"
          aria-expanded={opacityPop.open}
          onClick={opacityPop.toggle}
        />
        <Popover open={opacityPop.open} anchor={opacityPop.ref} onClose={opacityPop.close} width={240} label="Opacity">
          <div className="studio-size-pop">
            <InlineSlider
              label="Opacity"
              unit="%"
              min={0}
              max={100}
              value={ctrl.opacity.value}
              onChange={ctrl.opacity.set}
              {...historyDrag}
            />
          </div>
        </Popover>

        {ctrl.color === null ? (
          <IconButton icon={BrushIcon} label="Color" size="md" disabled data-tip={tool === 'eraser' ? 'The eraser has no color' : 'Select a shape, stroke or text to edit its color'} />
        ) : (
          <InlineColor label="Color" iconOnly value={ctrl.color} token={ctrl.token} {...historyDrag} onChange={ctrl.onColor} />
        )}

        <IconButton
          ref={layersPop.ref}
          icon={LayersIcon}
          label="Layers"
          size="md"
          active={layersPop.open}
          aria-haspopup="dialog"
          aria-expanded={layersPop.open}
          onClick={layersPop.toggle}
        />
        <Popover open={layersPop.open} anchor={layersPop.ref} onClose={layersPop.close} width={270} label="Layers">
          <EmbeddedLayers sessionId={sessionId} doc={doc} />
        </Popover>
      </div>
    </div>
  );
}
