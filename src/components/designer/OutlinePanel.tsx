import type { DesignDoc } from '../../engine/types';
import { setActiveLayer } from '../../engine/design/actions';
import { selectPageAction } from '../../engine/design/pageOps';
import { activePageOf, hasMultiplePages } from '../../engine/design/pages';
import { extractDocumentOutline, type OutlineEntry } from '../../engine/design/richText';
import { dispatchStageCommand } from './stageViewBus';
import './OutlinePanel.css';

/** Navigable document Outline built from semantic heading text layers (H1–H6). */
export function OutlinePanel({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const entries = extractDocumentOutline(doc);
  const multi = hasMultiplePages(doc);
  const currentPageId = activePageOf(doc).id;

  const jumpTo = (entry: OutlineEntry) => {
    if (multi && entry.pageId !== currentPageId) {
      selectPageAction(sessionId, doc.id, entry.pageId);
    }
    setActiveLayer(sessionId, doc.id, entry.layerId);
    dispatchStageCommand({ kind: 'centerOn', x: entry.x, y: entry.y });
  };

  if (entries.length === 0) {
    return (
      <div className="outline-empty">
        <p className="outline-empty-title">No headings yet</p>
        <p className="outline-empty-hint">
          Select a text layer and pick <strong>H1–H4</strong> in the Text bar, or type <code># </code> at the start of a text box. Headings also export as PDF bookmarks.
        </p>
      </div>
    );
  }

  return (
    <nav className="outline-list" aria-label="Document outline">
      {entries.map((entry) => {
        const active = doc.activeLayerId === entry.layerId;
        return (
          <button
            key={entry.layerId}
            type="button"
            className={`outline-row${active ? ' is-active' : ''}`}
            style={{ paddingLeft: `${0.5 + (entry.level - 1) * 0.75}rem` }}
            aria-current={active ? 'location' : undefined}
            onClick={() => jumpTo(entry)}
          >
            <span className="outline-badge">H{entry.level}</span>
            <span className="outline-title">{entry.title}</span>
            {multi && <span className="outline-page">{entry.pageName}</span>}
          </button>
        );
      })}
    </nav>
  );
}
