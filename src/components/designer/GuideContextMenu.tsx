import { useState } from 'react';
import { LayoutTemplate, Ruler, Trash } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { clearGuides, guideCount, removeGuide, type GuideAxis } from '../../engine/design/guides';
import { toast, useStore } from '../../store/store';
import { MenuItem } from '../ui/primitives';
import { focusGuidesInPanel, GuideTemplateForm } from './GuidesCard';
import { ContextMenuShell } from './ContextMenuShell';

/**
 * Right-click on a ruler or on a guide: Guide properties (opens the Guides & rulers card), Save guides as template
 * (name asked inline), Delete guide (only on a guide) and Clear all guides (both off while guides are locked). Same shell as StageContextMenu.
 */
export function GuideContextMenu({ sessionId, doc, at, guide, onClose }: {
  sessionId: string; doc: DesignDoc; at: { x: number; y: number }; guide: { axis: GuideAxis; index: number } | null; onClose: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const count = guideCount(doc), locked = useStore((st) => !!st.ui.lockGuides), lockTip = locked ? 'Guides are locked' : undefined;
  return (
    <ContextMenuShell at={at} label="Guide actions" onClose={onClose} reclamp={naming}>
      {({ run }) => <>
        <MenuItem icon={Ruler} label="Guide properties…" onClick={() => run(focusGuidesInPanel)} />
        {naming
          ? <GuideTemplateForm sessionId={sessionId} doc={doc} className="confirm-pop" saveLabel="Save" onSaved={() => { toast('Guides saved as template', 'info'); onClose(); }} onCancel={() => setNaming(false)} />
          : <MenuItem icon={LayoutTemplate} label="Save guides as template" disabled={!count} onClick={() => setNaming(true)} />}
        {guide && <MenuItem icon={Trash} label="Delete guide" danger disabled={locked} tip={lockTip} onClick={() => run(() => removeGuide(sessionId, doc.id, guide.axis, guide.index))} />}
        <MenuItem icon={Trash} label="Clear all guides" danger disabled={!count || locked} tip={lockTip} onClick={() => run(() => { clearGuides(sessionId, doc.id); toast('Guides cleared', 'info'); })} />
      </>}
    </ContextMenuShell>
  );
}
