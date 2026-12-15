import { useEffect, useRef, useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { activePageOf, pagesOf } from '../../engine/design/pages';
import { buildObjectsExportDoc, exportAllPages, exportSinglePage } from '../../engine/design/pagesExport';
import { deliverDesignExport } from '../../engine/design/exportDesign';
import { exportDownloadFile } from '../../engine/design/exportJob';
import { useObjectSelection } from '../../engine/design/objectSelection';
import { Button } from '../ui/primitives';
import { InlineSelect, InlineToggle } from './InlineControls';

type PageExportScope = 'active' | 'all' | 'objects';
type PageFormat = 'png' | 'jpg' | 'webp' | 'svg';

/**
 * Multi-page & unclamped-objects export section inside ExportPanel:
 * export one page, all pages (ZIP or single file), or picked objects ignoring page bounds, with/without background.
 */
export function PagesExportSection({ doc }: { doc: DesignDoc }) {
  const pages = pagesOf(doc);
  const active = activePageOf(doc);
  const picks = useObjectSelection((st) => st.byDoc[doc.id]);
  const [scope, setScope] = useState<PageExportScope>(pages.length > 1 ? 'all' : 'active');
  const [pageId, setPageId] = useState<string>(active.id);
  const [withBg, setWithBg] = useState(true);
  const [format, setFormat] = useState<PageFormat>('png');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const activeRun = useRef<string | null>(null);
  useEffect(() => {
    activeRun.current = doc.id;
    return () => { activeRun.current = null; };
  }, [doc.id]);

  const hasPicks = Boolean(picks?.length);
  const selectedPageId = pages.some((p) => p.id === pageId) ? pageId : active.id;

  async function runExport() {
    if (busy) return;
    const runDocId = doc.id;
    setBusy(true);
    setNote(null);
    try {
      if (scope === 'all') {
        const files = await exportAllPages(doc, { withBackground: withBg, format });
        if (activeRun.current !== runDocId) return;
        const packed = await exportDownloadFile(`${doc.name}-pages`, files);
        if (activeRun.current !== runDocId) return;
        setNote(`Downloaded ${deliverDesignExport(packed)} (${files.length} pages).`);
      } else if (scope === 'objects') {
        if (!picks?.length) { setNote('Pick objects on the canvas first.'); return; }
        const built = buildObjectsExportDoc(doc, picks, withBg ? active.background : null);
        if (!built) { setNote('No visible objects selected.'); return; }
        const file = await exportSinglePage(built.doc, undefined, { withBackground: withBg, format });
        if (activeRun.current !== runDocId) return;
        setNote(`Downloaded ${deliverDesignExport(file)}.`);
      } else {
        const file = await exportSinglePage(doc, selectedPageId, { withBackground: withBg, format });
        if (activeRun.current !== runDocId) return;
        setNote(`Downloaded ${deliverDesignExport(file)}.`);
      }
    } catch (err) {
      if (activeRun.current === runDocId) setNote((err as Error).message || 'Export failed.');
    } finally {
      if (activeRun.current === runDocId) setBusy(false);
    }
  }

  return (
    <div className="pages-export-section" style={{ borderTop: '1px solid var(--border, rgba(255,255,255,0.1))', paddingTop: '0.5rem', marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
      <span className="field-label design-export-title">Pages &amp; Objects Export ({pages.length} {pages.length === 1 ? 'page' : 'pages'})</span>
      <InlineSelect
        label="Target"
        value={scope}
        onChange={(v) => setScope(v as PageExportScope)}
        options={[
          { value: 'active', label: 'Single page' },
          { value: 'all', label: `All pages (${pages.length})` },
          { value: 'objects', label: hasPicks ? 'Selected objects (unclamped)' : 'Selected objects (none)' },
        ]}
      />
      {scope === 'active' && pages.length > 1 && (
        <InlineSelect
          label="Page"
          value={selectedPageId}
          onChange={setPageId}
          options={pages.map((p) => ({ value: p.id, label: `${p.name} (${p.width}×${p.height})` }))}
        />
      )}
      <InlineSelect
        label="Format"
        value={format}
        onChange={(v) => setFormat(v as PageFormat)}
        options={[
          { value: 'png', label: 'PNG' },
          { value: 'jpg', label: 'JPG' },
          { value: 'webp', label: 'WebP' },
          { value: 'svg', label: 'SVG' },
        ]}
      />
      <InlineToggle label="Include background" checked={withBg} onChange={setWithBg} />
      <Button size="sm" variant="secondary" disabled={busy || (scope === 'objects' && !hasPicks)} onClick={() => void runExport()}>
        {busy ? 'Downloading…' : scope === 'all' ? `Download all ${pages.length} pages` : scope === 'objects' ? 'Download objects' : 'Download page'}
      </Button>
      {note && <p className="opt-hint" role="status">{note}</p>}
    </div>
  );
}
