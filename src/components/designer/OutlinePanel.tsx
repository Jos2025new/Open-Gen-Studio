import type { DesignDoc } from '../../engine/types';
import { setActiveLayer } from '../../engine/design/actions';
import { selectPageAction } from '../../engine/design/pageOps';
import { activePageOf, hasMultiplePages, PAGE_ROLE_LABELS } from '../../engine/design/pages';
import { extractDocumentOutlineTree, type OutlineEntry, type OutlinePageGroup } from '../../engine/design/richText';
import { dispatchStageCommand } from './stageViewBus';
import './OutlinePanel.css';

/** Navigable document Outline structured by pages (name, semantic role, logical number) + H1–H6 headings. */
export function OutlinePanel({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const groups = extractDocumentOutlineTree(doc);
  const multi = hasMultiplePages(doc);
  const currentPageId = activePageOf(doc).id;
  const totalHeadings = groups.reduce((acc, g) => acc + g.headings.length, 0);
  const showPages = multi || groups.some((g) => Boolean(g.role));
  const metaLine = [doc.meta?.subtitle, doc.meta?.author].filter(Boolean).join(' · ');

  const jumpToPage = (group: OutlinePageGroup) => {
    if (group.pageId !== currentPageId) selectPageAction(sessionId, doc.id, group.pageId);
    dispatchStageCommand({ kind: 'fitBox', box: { x: group.x, y: group.y, w: group.width, h: group.height } });
  };

  const jumpToHeading = (entry: OutlineEntry) => {
    if (multi && entry.pageId !== currentPageId) {
      selectPageAction(sessionId, doc.id, entry.pageId);
    }
    setActiveLayer(sessionId, doc.id, entry.layerId);
    dispatchStageCommand({ kind: 'centerOn', x: entry.x, y: entry.y });
  };

  if (groups.length === 0 || (!showPages && totalHeadings === 0)) {
    const allExcluded = groups.length === 0;
    return (
      <div className="outline-empty">
        {metaLine && <p className="outline-doc-meta">{metaLine}</p>}
        <p className="outline-empty-title">{allExcluded ? 'All pages excluded from outline' : 'No headings yet'}</p>
        <p className="outline-empty-hint">
          {allExcluded
            ? 'Uncheck “Exclude from outline” in a page’s properties to show it here and in PDF bookmarks.'
            : <>Select a text layer and pick <strong>H1–H4</strong> in the Text bar, type <code># </code> at the start of a text box, or assign semantic page roles. Pages and headings export as PDF bookmarks.</>}
        </p>
      </div>
    );
  }

  return (
    <nav className="outline-list" aria-label="Document outline">
      {metaLine && (
        <div className="outline-doc-head" title={metaLine}>
          <span className="outline-doc-title">{doc.name}</span>
          <span className="outline-doc-meta">{metaLine}</span>
        </div>
      )}
      {groups.map((group) => {
        const pageActive = group.pageId === currentPageId;
        return (
          <div key={group.pageId} className="outline-group">
            {showPages && (
              <button
                type="button"
                className={`outline-row outline-page-row${pageActive ? ' is-page-active' : ''}`}
                aria-current={pageActive ? 'page' : undefined}
                onClick={() => jumpToPage(group)}
              >
                <span className="outline-page-num num">{group.pageNumber ?? '—'}</span>
                <span className="outline-title">{group.pageName}</span>
                {group.role && <span className="outline-role-badge">{PAGE_ROLE_LABELS[group.role]}</span>}
              </button>
            )}
            {group.headings.map((entry) => {
              const active = doc.activeLayerId === entry.layerId;
              const basePad = showPages ? 1.125 : 0.5;
              return (
                <button
                  key={entry.layerId}
                  type="button"
                  className={`outline-row${active ? ' is-active' : ''}`}
                  style={{ paddingLeft: `${basePad + (entry.level - 1) * 0.625}rem` }}
                  aria-current={active ? 'location' : undefined}
                  onClick={() => jumpToHeading(entry)}
                >
                  <span className="outline-badge">H{entry.level}</span>
                  <span className="outline-title">{entry.title}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
