import { Brush as BrushIcon, Circle, Contrast, Eraser, Layers as LayersIcon, MousePointer2, PenTool, Shapes, Type } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import type { DesignTool } from '../../engine/design/rules';
import { patchLayer } from '../../engine/design/actions';
import { IconButton } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { ElementsCard } from '../designer/ElementsCard';
import type { TokenRef } from '../../engine/libraryTypes';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import { InlineColor, InlineSlider } from '../designer/InlineControls';
import { setUi, useStore } from '../../store/store';
import { EmbeddedLayers } from './EmbeddedLayers';

/** Tools the embedded whiteboard Designer offers. */
export const EMBEDDED_TOOLS: ReadonlySet<DesignTool> = new Set<DesignTool>([
  'move', 'hand', 'lineart', 'eraser', 'text',
  'rect', 'ellipse', 'line', 'curve', 'arrow', 'polygon', 'star', 'sector', 'arc', 'chord',
]);

const SHAPE_TOOLS: DesignTool[] = ['rect', 'ellipse', 'line', 'curve', 'arrow', 'polygon', 'star', 'sector', 'arc', 'chord'];

/** Contextual color, size and opacity: edits the active layer when in Select mode, or the active drawing tool otherwise. */
function useEmbeddedControls(sessionId: string, doc: DesignDoc, tool: DesignTool) {
  const ui = useStore((s) => s.ui);
  const activeLayer = doc.layers.find((l) => l.id === doc.activeLayerId);

  if (tool === 'text') {
    return {
      color: ui.text.color,
      token: tokenOf(ui.text, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        setUi({ text: { ...useStore.getState().ui.text, ...tokenPatch('color', c, t, p) }, textColorCustom: true }),
      size: {
        label: 'Text size', unit: 'px', min: 8, max: 500, value: ui.text.fontSize,
        set: (fontSize: number) => setUi({ text: { ...useStore.getState().ui.text, fontSize } }),
      },
      opacity: {
        value: Math.round((activeLayer?.opacity ?? 1) * 100),
        set: (pct: number) => { if (activeLayer) patchLayer(sessionId, doc.id, activeLayer.id, { opacity: pct / 100 }); },
        disabled: !activeLayer,
      },
    };
  }

  if (SHAPE_TOOLS.includes(tool)) {
    return {
      color: ui.shape.fill ?? '#d4f25a',
      token: tokenOf(ui.shape, 'fill'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) => setUi({ shape: { ...ui.shape, ...tokenPatch('fill', c, t, p) } }),
      size: {
        label: 'Stroke', unit: 'px', min: 1, max: 40, value: ui.shape.strokeWidth,
        set: (strokeWidth: number) => setUi({ shape: { ...ui.shape, strokeWidth } }),
      },
      opacity: {
        value: Math.round((activeLayer?.opacity ?? 1) * 100),
        set: (pct: number) => { if (activeLayer) patchLayer(sessionId, doc.id, activeLayer.id, { opacity: pct / 100 }); },
        disabled: !activeLayer,
      },
    };
  }

  if (tool === 'eraser') {
    return {
      color: null,
      token: undefined,
      onColor: () => undefined,
      size: {
        label: 'Eraser', unit: 'px', min: 1, max: 240, value: ui.brush.size,
        set: (size: number) => setUi({ brush: { ...ui.brush, size } }),
      },
      opacity: { value: 100, set: () => undefined, disabled: true },
    };
  }

  if (tool === 'lineart') {
    return {
      color: ui.lineart.color,
      token: tokenOf(ui.lineart, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        setUi({ lineart: { ...ui.lineart, ...tokenPatch('color', c, t, p, 'opacity') } }),
      size: {
        label: 'Line size', unit: 'px', min: 1, max: 120, value: ui.lineart.size,
        set: (size: number) => setUi({ lineart: { ...ui.lineart, size } }),
      },
      opacity: {
        value: Math.round((ui.lineart.opacity ?? 1) * 100),
        set: (pct: number) => setUi({ lineart: { ...useStore.getState().ui.lineart, opacity: pct / 100 } }),
        disabled: false,
      },
    };
  }

  // Select / Hand: edit selected layer's opacity, text color/size or vector fill/stroke when available.
  if (activeLayer?.type === 'text') {
    return {
      color: activeLayer.color,
      token: tokenOf(activeLayer, 'color'),
      onColor: (c: string, t?: TokenRef, p?: TokenRef) =>
        patchLayer(sessionId, doc.id, activeLayer.id, tokenPatch('color', c, t, p)),
      size: {
        label: 'Text size', unit: 'px', min: 8, max: 500, value: activeLayer.fontSize,
        set: (fontSize: number) => patchLayer(sessionId, doc.id, activeLayer.id, { fontSize }),
      },
      opacity: {
        value: Math.round(activeLayer.opacity * 100),
        set: (pct: number) => patchLayer(sessionId, doc.id, activeLayer.id, { opacity: pct / 100 }),
        disabled: false,
      },
    };
  }

  const firstShape = activeLayer?.type === 'vector' ? activeLayer.shapes?.[0] : undefined;
  return {
    color: firstShape?.fill ?? ui.shape.fill ?? '#d4f25a',
    token: undefined,
    onColor: (c: string) => {
      if (activeLayer?.type === 'vector' && activeLayer.shapes?.length) {
        patchLayer(sessionId, doc.id, activeLayer.id, {
          shapes: activeLayer.shapes.map((s) => ({ ...s, fill: c })),
        });
      } else {
        setUi({ shape: { ...ui.shape, fill: c } });
      }
    },
    size: {
      label: 'Stroke', unit: 'px', min: 1, max: 40, value: firstShape?.strokeWidth ?? ui.shape.strokeWidth,
      set: (strokeWidth: number) => {
        if (activeLayer?.type === 'vector' && activeLayer.shapes?.length) {
          patchLayer(sessionId, doc.id, activeLayer.id, {
            shapes: activeLayer.shapes.map((s) => ({ ...s, strokeWidth })),
          });
        } else {
          setUi({ shape: { ...ui.shape, strokeWidth } });
        }
      },
    },
    opacity: {
      value: Math.round((activeLayer?.opacity ?? 1) * 100),
      set: (pct: number) => { if (activeLayer) patchLayer(sessionId, doc.id, activeLayer.id, { opacity: pct / 100 }); },
      disabled: !activeLayer,
    },
  };
}

/**
 * Compact whiteboard bottom bar:
 * Select | Elements | Lineart | Eraser | Text  |  Size · Transparency · Color · Layers
 */
export function EmbeddedDesignerBar({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const tool = useStore((s) => s.ui.tool);
  const elementsPop = usePopover();
  const sizePop = usePopover();
  const opacityPop = usePopover();
  const layersPop = usePopover();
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
          active={sizePop.open}
          aria-haspopup="dialog"
          aria-expanded={sizePop.open}
          onClick={sizePop.toggle}
        />
        <Popover open={sizePop.open} anchor={sizePop.ref} onClose={sizePop.close} width={240} label={ctrl.size.label}>
          <div className="studio-size-pop">
            <InlineSlider
              label={ctrl.size.label}
              unit={ctrl.size.unit}
              min={ctrl.size.min}
              max={ctrl.size.max}
              value={ctrl.size.value}
              onChange={ctrl.size.set}
            />
          </div>
        </Popover>

        <IconButton
          ref={opacityPop.ref}
          icon={Contrast}
          label="Transparency"
          size="md"
          disabled={ctrl.opacity.disabled}
          active={opacityPop.open}
          aria-haspopup="dialog"
          aria-expanded={opacityPop.open}
          onClick={opacityPop.toggle}
        />
        <Popover open={opacityPop.open} anchor={opacityPop.ref} onClose={opacityPop.close} width={240} label="Transparency">
          <div className="studio-size-pop">
            <InlineSlider
              label="Opacity"
              unit="%"
              min={0}
              max={100}
              value={ctrl.opacity.value}
              onChange={ctrl.opacity.set}
            />
          </div>
        </Popover>

        {ctrl.color === null ? (
          <IconButton icon={BrushIcon} label="Color" size="md" disabled data-tip="The eraser has no color" />
        ) : (
          <InlineColor label="Color" iconOnly value={ctrl.color} token={ctrl.token} onChange={ctrl.onColor} />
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
