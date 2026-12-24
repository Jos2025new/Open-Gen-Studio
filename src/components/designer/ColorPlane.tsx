import { useRef, useState, type PointerEvent } from 'react';
import { useDragCommit } from './InlineControls';

function hsv(hexStr: string) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hexStr)) return { h: 0, s: 0, v: 0 };
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hexStr.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = d === 0 ? 0 : ((v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  return { h, s: v === 0 ? 0 : d / v, v };
}

function hex(h: number, s: number, v: number) {
  const nh = Number.isFinite(h) ? ((h % 360) + 360) % 360 : 0;
  const ns = Number.isFinite(s) ? Math.min(1, Math.max(0, s)) : 0;
  const nv = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  const c = nv * ns, x = c * (1 - Math.abs((nh / 60) % 2 - 1)), m = nv - c;
  const rgb = nh < 60 ? [c, x, 0] : nh < 120 ? [x, c, 0] : nh < 180 ? [0, c, x] : nh < 240 ? [0, x, c] : nh < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + rgb.map((n) => Math.max(0, Math.min(255, Math.round((n + m) * 255))).toString(16).padStart(2, '0')).join('');
}

export function ColorPlane({ value, hue, onHueChange, onDragStart, onCommit, onChange }: { value: string; hue: number; onHueChange?: (hue: number) => void; onDragStart?: () => void; onCommit?: () => void; onChange: (color: string) => void }) {
  const parsed = hsv(value);
  // Keep exact (s, v) locally when the hex matches our own output so low-brightness 8-bit quantization never snaps the dot left.
  const [exact, setExact] = useState<{ s: number; v: number; hex: string } | null>(null);
  const draggingPlane = useRef(false);
  const draggingHue = useRef(false);
  const planeDrag = useDragCommit(onDragStart, onCommit);
  const hueDrag = useDragCommit(onDragStart, onCommit);
  const activeS = exact && exact.hex === value.toLowerCase() ? exact.s : parsed.s;
  const activeV = exact && exact.hex === value.toLowerCase() ? exact.v : parsed.v;

  const commitSV = (s: number, v: number, h = hue) => {
    const next = hex(h, s, v);
    setExact({ s, v, hex: next });
    onChange(next);
  };

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    commitSV(s, v);
  };

  const pickHue = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0) return;
    const nextHue = Math.round(Math.min(359, Math.max(0, ((e.clientX - r.left) / r.width) * 359)));
    onHueChange?.(nextHue);
    commitSV(activeS, activeV, nextHue);
  };

  return <div className="color-plane-controls">
    <div className="color-plane" role="group" tabIndex={0} aria-roledescription="Two-axis color control" aria-label={`Color saturation and brightness, ${Math.round(activeS * 100)} and ${Math.round(activeV * 100)} percent. Use left and right arrows for saturation, up and down for brightness.`} style={{ backgroundColor: `hsl(${hue} 100% 50%)` }}
      onPointerDown={(e) => { if (e.button !== 0) return; draggingPlane.current = true; e.currentTarget.focus(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} planeDrag.begin(e); point(e); }}
      onPointerMove={(e) => { if (draggingPlane.current) point(e); }}
      onPointerUp={() => { draggingPlane.current = false; planeDrag.finish(); }}
      onPointerCancel={() => { draggingPlane.current = false; planeDrag.finish(); }}
      onLostPointerCapture={() => { draggingPlane.current = false; planeDrag.finish(); }}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.1 : 0.01;
        const s = Math.min(1, Math.max(0, activeS + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0)));
        const v = Math.min(1, Math.max(0, activeV + (e.key === 'ArrowDown' ? -step : e.key === 'ArrowUp' ? step : 0)));
        commitSV(s, v);
      }}>
      <span className="color-plane-point" style={{ left: `${activeS * 100}%`, top: `${(1 - activeV) * 100}%` }} />
    </div>
    {onHueChange && (
      <div
        className="color-hue-bar"
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(hue)}
        onPointerDown={(e) => { if (e.button !== 0) return; draggingHue.current = true; e.currentTarget.focus(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch {} hueDrag.begin(e); pickHue(e); }}
        onPointerMove={(e) => { if (draggingHue.current) pickHue(e); }}
        onPointerUp={() => { draggingHue.current = false; hueDrag.finish(); }}
        onPointerCancel={() => { draggingHue.current = false; hueDrag.finish(); }}
        onLostPointerCapture={() => { draggingHue.current = false; hueDrag.finish(); }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const nextHue = (Math.round(hue) + (e.key === 'ArrowRight' ? step : -step) + 360) % 360;
          onHueChange(nextHue);
          commitSV(activeS, activeV, nextHue);
        }}
      >
        <span className="color-hue-thumb" style={{ left: `${(Math.min(360, Math.max(0, hue)) / 360) * 100}%`, backgroundColor: `hsl(${hue} 100% 50%)` }} />
      </div>
    )}
  </div>;
}
