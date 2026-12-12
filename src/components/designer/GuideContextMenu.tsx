import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LayoutTemplate, Ruler, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { clearGuides, guideCount, removeGuide, saveGuideSet, type GuideAxis } from '../../engine/design/guides';
import { toast } from '../../store/store';
import { MenuItem, Button } from '../ui/primitives';
import { focusGuidesInPanel } from './GuidesCard';

/**
 * Right-click on a ruler or on a guide: Guide properties (opens the Guides & rulers card), Save guides as template
 * (name asked inline), Delete guide (only on a guide) and Clear all guides. Same shell as StageContextMenu.
 */
export function GuideContextMenu({ sessionId, doc, at, guide, onClose }: {
  sessionId: string; doc: DesignDoc; at: { x: number; y: number }; guide: { axis: GuideAxis; index: number } | null; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const count = guideCount(doc);

  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.min(Math.max(8, at.x), Math.max(8, window.innerWidth - r.width - 8)), y: Math.min(Math.max(8, at.y), Math.max(8, window.innerHeight - r.height - 8)) });
  }, [at, naming]);

  useEffect(() => {
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose]);

  const run = (fn: () => void) => { fn(); onClose(); };
  const save = () => { if (saveGuideSet(doc, name)) { toast('Guides saved as template', 'info'); onClose(); } };

  return (
    <div ref={ref} className="stage-ctx-menu" role="menu" aria-label="Guide actions" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu">
        <MenuItem icon={Ruler} label="Guide properties…" onClick={() => run(focusGuidesInPanel)} />
        {naming ? (
          <div className="confirm-pop">
            <input autoFocus aria-label="Guide template name" placeholder="Template name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
            <div className="confirm-pop-actions">
              <Button size="sm" variant="primary" disabled={!name.trim()} onClick={save}>Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setNaming(false)}>Cancel</Button>
            </div>
          </div>
        ) : <MenuItem icon={LayoutTemplate} label="Save guides as template" disabled={!count} onClick={() => setNaming(true)} />}
        {guide && <MenuItem icon={Trash} label="Delete guide" danger onClick={() => run(() => removeGuide(sessionId, doc.id, guide.axis, guide.index))} />}
        <MenuItem icon={Trash} label="Clear all guides" danger disabled={!count} onClick={() => run(() => { clearGuides(sessionId, doc.id); toast('Guides cleared', 'info'); })} />
      </div>
    </div>
  );
}
