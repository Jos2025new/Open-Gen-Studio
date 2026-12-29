import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { RotateCcw, Trash2, Undo2 } from '../ui/icons';
import { Button } from '../ui/primitives';
import type { FontParams, FontPoint, GlyphDef, SkeletonStroke } from '../../engine/design/fonts/glyphModel';
import { buildGlyphOutline, contoursToSvgPath } from '../../engine/design/fonts/parametricOutline';

interface GlyphCanvasEditorProps {
  glyph: GlyphDef;
  params: FontParams;
  showGuides: boolean;
  onChangeGlyph: (next: GlyphDef) => void;
  onResetGlyph: () => void;
}

const VIEW_W = 1000;
const VIEW_H = 1100;
const PAD_X = 140;
const ASCENDER = 850;

export function GlyphCanvasEditor({ glyph, params, showGuides, onChangeGlyph, onResetGlyph }: GlyphCanvasEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<FontPoint[] | null>(null);

  const built = useMemo(() => buildGlyphOutline(glyph, params), [glyph, params]);
  const outlineD = useMemo(() => contoursToSvgPath(built.contours, ASCENDER, PAD_X, 1), [built.contours]);

  const clientToFont = (e: ReactPointerEvent<SVGSVGElement>): FontPoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W;
    const sy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * VIEW_H;
    // Invert slant/width so drawing aligns visually with guides
    const y = ASCENDER - sy;
    const xRaw = sx - PAD_X;
    const xUnslanted = params.slant !== 0 ? xRaw - y * Math.tan((params.slant * Math.PI) / 180) : xRaw;
    const x = xUnslanted / Math.max(0.2, params.width);
    return { x: Math.round(x), y: Math.round(y) };
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraft([clientToFont(e)]);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft) return;
    const pt = clientToFont(e);
    const last = draft[draft.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 14) {
      setDraft((prev) => (prev ? [...prev, pt] : [pt]));
    }
  };

  const finishStroke = () => {
    if (!draft) return;
    if (draft.length >= 2) {
      const closed = Math.hypot(draft[0].x - draft[draft.length - 1].x, draft[0].y - draft[draft.length - 1].y) < 42 && draft.length >= 5;
      const stroke: SkeletonStroke = { points: draft, ...(closed ? { closed: true } : {}) };
      onChangeGlyph({
        ...glyph,
        strokes: [...glyph.strokes, stroke],
        contours: undefined,
      });
    }
    setDraft(null);
  };

  const onUndoStroke = () => {
    if (glyph.strokes.length === 0) return;
    onChangeGlyph({ ...glyph, strokes: glyph.strokes.slice(0, -1) });
  };

  const onClearGlyph = () => {
    onChangeGlyph({ ...glyph, strokes: [], contours: undefined });
  };

  const guideY = (fy: number) => ASCENDER - fy;
  const xHeightY = Math.round(500 * params.xHeight);

  return (
    <div className="pstudio-glyph-editor">
      <div className="pstudio-row" style={{ justifyContent: 'space-between' }}>
        <div className="pstudio-head-sub">
          Glyph <strong>“{glyph.char}”</strong> (U+{glyph.unicode.toString(16).toUpperCase().padStart(4, '0')}) · Drag to draw skeleton strokes
        </div>
        <div className="pstudio-row">
          <Button size="sm" variant="ghost" disabled={glyph.strokes.length === 0} onClick={onUndoStroke} aria-label="Undo stroke">
            <Undo2 size={13} />
          </Button>
          <Button size="sm" variant="ghost" onClick={onClearGlyph} aria-label="Clear glyph">
            <Trash2 size={13} />
          </Button>
          <Button size="sm" variant="ghost" onClick={onResetGlyph} aria-label="Reset glyph">
            <RotateCcw size={13} />
          </Button>
        </div>
      </div>

      <svg
        ref={svgRef}
        className="pstudio-glyph-canvas"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
      >
        {showGuides && (
          <g stroke="currentColor" strokeOpacity="0.16" strokeWidth="2" fontSize="26" fill="currentColor" fillOpacity="0.45">
            <line x1="0" y1={guideY(700)} x2={VIEW_W} y2={guideY(700)} strokeDasharray="8 8" />
            <text x="16" y={guideY(700) - 8}>Cap 700</text>
            <line x1="0" y1={guideY(xHeightY)} x2={VIEW_W} y2={guideY(xHeightY)} strokeDasharray="6 6" />
            <text x="16" y={guideY(xHeightY) - 8}>x-H {xHeightY}</text>
            <line x1="0" y1={guideY(0)} x2={VIEW_W} y2={guideY(0)} strokeOpacity="0.35" strokeWidth="3" />
            <text x="16" y={guideY(0) - 8}>Base 0</text>
            <line x1="0" y1={guideY(-180)} x2={VIEW_W} y2={guideY(-180)} strokeDasharray="8 8" />
            <text x="16" y={guideY(-180) - 8}>Desc -180</text>
            <line x1={PAD_X} y1="0" x2={PAD_X} y2={VIEW_H} strokeDasharray="6 6" />
            <line x1={PAD_X + built.advanceWidth} y1="0" x2={PAD_X + built.advanceWidth} y2={VIEW_H} strokeDasharray="6 6" />
          </g>
        )}

        {outlineD && <path d={outlineD} fill="currentColor" fillRule="nonzero" />}

        {showGuides && glyph.strokes.map((s, idx) => (
          <polyline
            key={idx}
            points={s.points.map((p) => {
              const x = PAD_X + p.x * params.width + (params.slant ? p.y * Math.tan((params.slant * Math.PI) / 180) : 0);
              return `${x.toFixed(1)},${guideY(p.y).toFixed(1)}`;
            }).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="4"
            strokeOpacity="0.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {draft && draft.length > 1 && (
          <polyline
            points={draft.map((p) => {
              const x = PAD_X + p.x * params.width + (params.slant ? p.y * Math.tan((params.slant * Math.PI) / 180) : 0);
              return `${x.toFixed(1)},${guideY(p.y).toFixed(1)}`;
            }).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={Math.max(10, params.weight * 0.6)}
            strokeOpacity="0.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </div>
  );
}
