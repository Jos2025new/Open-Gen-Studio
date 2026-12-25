import { useEffect, useRef } from 'react';
import { Stage } from '../designer/Stage';
import { designerKey } from '../designer/designerKeys';
import { ValueNotice } from '../designer/ValueNotice';
import { designerClipboard } from '../designer/designerClipboard';
import { setUi, useStore } from '../../store/store';
import { useBoardFocus } from './useBoardFocus';
import { EmbeddedDesignerBar, EMBEDDED_TOOLS } from './EmbeddedDesignerBar';
import { EmbeddedFileMenu } from './EmbeddedFileMenu';

export { EMBEDDED_TOOLS };
/** Room the fit leaves under the picture: the bottom bar floats over the stage's lower edge. */
export const EMBEDDED_FIT_BOTTOM = 68;

/**
 * The Designer inside Studio's board (whiteboard-first):
 * Top bar: File | + --- Pan | Undo | Redo | ZoomPill | Pages | Download | More
 * Stage: infinite Inkscape-style pasteboard + forced auto-select
 * Bottom bar: Select | Elements | Lineart | Eraser | Text --- Size/Stroke · Opacity · Color · Layers
 */
export function EmbeddedDesigner() {
  const session = useStore((s) => s.sessions[s.activeSessionId]);
  const tool = useStore((s) => s.ui.tool);
  const doc = session.docs.find((d) => d.id === session.activeDocId) ?? session.docs[0];
  const root = useRef<HTMLDivElement>(null);
  const inside = useBoardFocus(root);

  useEffect(() => { if (!EMBEDDED_TOOLS.has(tool)) setUi({ tool: 'move' }); }, [tool]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (inside.current) designerKey(e, session.id, doc, EMBEDDED_TOOLS); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, session.id, inside]);
  useEffect(() => designerClipboard(session.id, doc, () => inside.current), [doc, session.id, inside]);

  return (
    <div ref={root} tabIndex={-1} className={`designer studio-designer ${doc ? '' : 'is-empty'}`}>
      <div className="studio-designer-bar">
        <EmbeddedFileMenu sessionId={session.id} docs={session.docs} doc={doc} />
      </div>
      {doc ? (
        <div className="studio-designer-stage-wrap">
          <Stage
            key={doc.id}
            sessionId={session.id}
            doc={doc}
            selectedCurve={null}
            setSelectedCurve={() => undefined}
            board={{ scope: root, bottom: EMBEDDED_FIT_BOTTOM }}
          />
          <ValueNotice />
          <EmbeddedDesignerBar sessionId={session.id} doc={doc} />
        </div>
      ) : (
        <p className="muted studio-designer-none">
          No design in this session yet. Click <strong>+</strong> above to start, or ask the agent to send images to the Designer.
        </p>
      )}
    </div>
  );
}
