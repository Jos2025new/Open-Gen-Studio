import type { Layer, LayerType, VisualMediaKind } from '../types';

/* What each layer type accepts. The whole app routes placement through these rules. */

export type PlaceableContent = VisualMediaKind | 'text' | 'shapes';

const ACCEPTS: Record<Layer['type'], PlaceableContent | null> = {
  raster: 'image',
  text: 'text',
  vector: 'shapes',
  // FX layers hold filters and effects, never content.
  fx: null,
};

export function layerAccepts(layerType: LayerType | Layer['type'], content: PlaceableContent): boolean {
  return ACCEPTS[layerType] === content;
}

export function placementError(layer: Pick<Layer, 'type' | 'name'>, content: PlaceableContent): string | null {
  if (layerAccepts(layer.type, content)) return null;
  if (content === 'video') return 'Designer layers cannot hold video. Extract a frame to place it as an image.';
  const need = content === 'image' ? 'raster' : content === 'text' ? 'text' : 'vector';
  return `"${layer.name}" is a ${layer.type} layer; ${content === 'shapes' ? 'shapes' : content === 'image' ? 'images' : 'text'} need a ${need} layer.`;
}

/** A placed/generated image that the paint tools must not touch. */
export function isProtectedImage(l: Layer | null | undefined): boolean {
  return !!l && l.type === 'raster' && !!l.sourceAssetId && !l.allowPaint;
}

export type DesignTool = 'move' | 'hand' | 'zoom' | 'select' | 'eyedropper' | 'brush' | 'fill' | 'gradient' | 'lineart' | 'bezier' | 'eraser' | 'rect' | 'ellipse' | 'polygon' | 'star' | 'sector' | 'arc' | 'chord' | 'line' | 'curve' | 'arrow' | 'text' | 'ruler' | 'shapeBuilder' | 'knife';

export const TOOL_LAYER: Partial<Record<DesignTool, LayerType>> = {
  brush: 'raster',
  lineart: 'vector',
  eraser: 'raster',
  rect: 'vector',
  ellipse: 'vector',
  line: 'vector',
  polygon: 'vector',
  curve: 'vector',
  arrow: 'vector',
  text: 'text',
};

/**
 * Whether a tool can act on the active layer. Shape and text tools create a
 * layer of their type when needed; paint tools only work on raster layers.
 */
export function toolBlockReason(tool: DesignTool, active: Layer | null): string | null {
  if (tool === 'hand' || tool === 'zoom' || tool === 'select' || tool === 'eyedropper' || tool === 'gradient') return null;
  if (tool === 'move') {
    if (!active) return 'Select a layer to move.';
    if (active.locked) return `"${active.name}" is locked.`;
    return null;
  }
  const needs = TOOL_LAYER[tool];
  // The brush paints on its own "Paint" layer when the active one cannot take strokes.
  if (tool === 'brush') return null;
  if (tool === 'eraser') {
    if (!active) return 'Select a raster layer to erase.';
    if (active.type !== 'raster') return `"${active.name}" is a ${active.type} layer. Erasing only works on raster layers.`;
    if (active.locked) return `"${active.name}" is locked.`;
    // D21: like painting (and Photoshop/Krita), a hidden layer is not erased unseen.
    if (!active.visible) return `"${active.name}" is hidden. Show it to erase.`;
    if (isProtectedImage(active)) return `"${active.name}" is a protected image. Enable "Allow painting" in its properties to erase it.`;
    return null;
  }
  if (needs && active && active.type === needs && active.locked) return `"${active.name}" is locked.`;
  return null;
}
