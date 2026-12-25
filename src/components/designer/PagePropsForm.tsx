import type { DesignDoc, Page, PageRole } from '../../engine/types';
import { PAGE_ROLE_LABELS, PAGE_ROLES } from '../../engine/design/pages';
import { setPagePropsAction } from '../../engine/design/pageOps';

/** Compact semantic properties editor for a page (shared by DocPageActions and PagesModule). */
export function PagePropsForm({
  sessionId,
  doc,
  page,
}: {
  sessionId: string;
  doc: DesignDoc;
  page: Page;
}) {
  return (
    <div className="page-props-form">
      <label className="page-props-field">
        <span>Role</span>
        <select
          aria-label="Page role"
          value={page.role ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            setPagePropsAction(sessionId, doc.id, page.id, { role: val ? (val as PageRole) : null });
          }}
        >
          <option value="">None</option>
          {PAGE_ROLES.map((r) => (
            <option key={r} value={r}>{PAGE_ROLE_LABELS[r]}</option>
          ))}
        </select>
      </label>
      <label className="check-row page-props-check">
        <input
          type="checkbox"
          checked={Boolean(page.excludeFromOutline)}
          onChange={(e) => setPagePropsAction(sessionId, doc.id, page.id, { excludeFromOutline: e.target.checked })}
        />
        Exclude from outline &amp; PDF bookmarks
      </label>
      <label className="check-row page-props-check">
        <input
          type="checkbox"
          checked={Boolean(page.excludeFromNumbering)}
          onChange={(e) => setPagePropsAction(sessionId, doc.id, page.id, { excludeFromNumbering: e.target.checked })}
        />
        Exclude from page numbering
      </label>
    </div>
  );
}
