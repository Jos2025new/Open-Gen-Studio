import type { ShapeSpec, VectorShape } from '../types';
import type { ElementCollection, ElementItem } from './elementPacks';

const FILL = '#64748b';
const STROKE = '#334155';

const mk = (
  id: string,
  spec: Omit<ShapeSpec, 'fill' | 'stroke' | 'strokeWidth' | 'radius'> &
    Partial<Pick<ShapeSpec, 'fill' | 'stroke' | 'strokeWidth' | 'radius'>>,
): VectorShape => ({
  fill: FILL,
  stroke: null,
  strokeWidth: 0,
  radius: 0,
  ...spec,
  id,
});

const item = (id: string, name: string, shapes: VectorShape[], viewBox = { w: 100, h: 100 }): ElementItem => ({
  id,
  name,
  shapes,
  viewBox,
});

const pathShape = (
  id: string,
  d: string,
  box: { x: number; y: number; w: number; h: number },
  extra: Partial<Pick<ShapeSpec, 'fill' | 'stroke' | 'strokeWidth' | 'cap' | 'join'>> = {},
) => mk(id, { type: 'path', d, box0: box, ...box, ...extra });

export const FLOWCHART_ELEMENTS: readonly ElementItem[] = [
  item('fc-process', 'Process', [
    mk('s1', { type: 'rect', x: 8, y: 24, w: 84, h: 52, radius: 6, rx: 6, ry: 6, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
  item('fc-decision', 'Decision', [
    pathShape('s1', 'M 50 10 L 92 50 L 50 90 L 8 50 Z', { x: 8, y: 10, w: 84, h: 80 }, { fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
  item('fc-terminator', 'Start / End', [
    mk('s1', { type: 'rect', x: 8, y: 26, w: 84, h: 48, radius: 24, rx: 24, ry: 24, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
  item('fc-io', 'Input / Output', [
    pathShape('s1', 'M 22 24 L 92 24 L 78 76 L 8 76 Z', { x: 8, y: 24, w: 84, h: 52 }, { fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
  item('fc-database', 'Database', [
    mk('s1', { type: 'ellipse', x: 16, y: 14, w: 68, h: 20, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
    pathShape('s2', 'M 16 24 L 16 74 C 16 82 31 86 50 86 C 69 86 84 82 84 74 L 84 24', { x: 16, y: 24, w: 68, h: 62 }, { fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
  item('fc-document', 'Document', [
    pathShape('s1', 'M 14 16 L 86 16 L 86 72 C 68 62 50 88 14 76 Z', { x: 14, y: 16, w: 72, h: 66 }, { fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
];

export const BLOCK_DIAGRAM_ELEMENTS: readonly ElementItem[] = [
  item('bd-block', 'Block', [
    mk('s1', { type: 'rect', x: 10, y: 20, w: 80, h: 60, radius: 8, rx: 8, ry: 8, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
    mk('s2', { type: 'line', x: 10, y: 36, w: 80, h: 0, fill: null, stroke: STROKE, strokeWidth: 2.5 }),
  ]),
  item('bd-subprocess', 'Module', [
    mk('s1', { type: 'rect', x: 10, y: 22, w: 80, h: 56, radius: 4, rx: 4, ry: 4, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
    mk('s2', { type: 'line', x: 22, y: 22, w: 0, h: 56, fill: null, stroke: STROKE, strokeWidth: 2.5 }),
    mk('s3', { type: 'line', x: 78, y: 22, w: 0, h: 56, fill: null, stroke: STROKE, strokeWidth: 2.5 }),
  ]),
  item('bd-container', 'Container', [
    mk('s1', { type: 'rect', x: 8, y: 16, w: 84, h: 72, radius: 10, rx: 10, ry: 10, fill: null, stroke: STROKE, strokeWidth: 2.5, dash: [6, 5] }),
    mk('s2', { type: 'rect', x: 16, y: 10, w: 34, h: 12, radius: 6, rx: 6, ry: 6, fill: FILL }),
  ]),
  item('bd-stack', 'Stack', [
    mk('s1', { type: 'rect', x: 22, y: 14, w: 66, h: 48, radius: 6, rx: 6, ry: 6, fill: null, stroke: STROKE, strokeWidth: 2.5 }),
    mk('s2', { type: 'rect', x: 12, y: 28, w: 66, h: 48, radius: 6, rx: 6, ry: 6, fill: FILL }),
  ]),
  item('bd-node', 'Hub node', [
    mk('s1', { type: 'ellipse', x: 14, y: 14, w: 72, h: 72, fill: null, stroke: STROKE, strokeWidth: 3.5 }),
    mk('s2', { type: 'ellipse', x: 34, y: 34, w: 32, h: 32, fill: FILL }),
  ]),
  item('bd-callout', 'Callout', [
    pathShape('s1', 'M 14 18 L 86 18 L 86 64 L 58 64 L 50 82 L 42 64 L 14 64 Z', { x: 14, y: 18, w: 72, h: 64 }, { fill: null, stroke: STROKE, strokeWidth: 3.5 }),
  ]),
];

export const ARROW_ELEMENTS: readonly ElementItem[] = [
  item('arr-right', 'Right arrow', [
    pathShape('s1', 'M 10 38 L 58 38 L 58 20 L 90 50 L 58 80 L 58 62 L 10 62 Z', { x: 10, y: 20, w: 80, h: 60 }),
  ]),
  item('arr-double', 'Double arrow', [
    pathShape('s1', 'M 10 50 L 32 26 L 32 40 L 68 40 L 68 26 L 90 50 L 68 74 L 68 60 L 32 60 L 32 74 Z', { x: 10, y: 26, w: 80, h: 48 }),
  ]),
  item('arr-down', 'Down arrow', [
    pathShape('s1', 'M 38 10 L 62 10 L 62 58 L 80 58 L 50 90 L 20 58 L 38 58 Z', { x: 20, y: 10, w: 60, h: 80 }),
  ]),
  item('arr-curved', 'Curved arrow', [
    pathShape('s1', 'M 16 74 C 16 34 44 24 80 28', { x: 16, y: 24, w: 64, h: 50 }, { fill: null, stroke: STROKE, strokeWidth: 4.5, cap: 'round' }),
    pathShape('s2', 'M 66 16 L 86 29 L 64 42 Z', { x: 64, y: 16, w: 22, h: 26 }),
  ]),
  item('arr-elbow', 'Elbow arrow', [
    pathShape('s1', 'M 16 24 L 50 24 L 50 74 L 76 74', { x: 16, y: 24, w: 60, h: 50 }, { fill: null, stroke: STROKE, strokeWidth: 4.5, cap: 'round', join: 'round' }),
    pathShape('s2', 'M 68 62 L 88 74 L 68 86 Z', { x: 68, y: 62, w: 20, h: 24 }),
  ]),
  item('arr-loop', 'Loop arrow', [
    pathShape('s1', 'M 22 30 L 68 30 C 82 30 82 70 68 70 L 30 70', { x: 22, y: 30, w: 60, h: 40 }, { fill: null, stroke: STROKE, strokeWidth: 4.5, cap: 'round' }),
    pathShape('s2', 'M 36 58 L 16 70 L 36 82 Z', { x: 16, y: 58, w: 20, h: 24 }),
  ]),
];

export const DIAGRAM_COLLECTIONS: readonly ElementCollection[] = [
  { id: 'builtin-flowchart', name: 'Flowchart', items: [...FLOWCHART_ELEMENTS] },
  { id: 'builtin-blocks', name: 'Block diagrams', items: [...BLOCK_DIAGRAM_ELEMENTS] },
  { id: 'builtin-arrows', name: 'Arrows', items: [...ARROW_ELEMENTS] },
];
