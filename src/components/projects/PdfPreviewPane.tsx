import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, FileText, Layers, Scissors, Search, ZoomIn, ZoomOut } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import type { ProjectDocument } from '../../store/documents';
import { toast } from '../../store/store';
import { getDocumentBlob, loadPdfJs, storePdfBytes } from '../../engine/documentFiles';
import { detectPdfSections, inspectPdf, type PdfInspectionReport, type PdfOutlineNode } from '../../engine/pdf/pdfInspect';
import { splitPdf } from '../../engine/pdf/pdfOps';
import type { PdfImportMode } from '../../engine/pdf/pdfEditableImport';
import './PdfPreviewPane.css';

export interface PdfDesignerOpenConfig {
  mode: PdfImportMode;
  startPage: number;
  endPage: number;
}

export function PdfPreviewPane({
  doc,
  openConfig,
  onChangeOpenConfig,
}: {
  doc: ProjectDocument;
  openConfig: PdfDesignerOpenConfig;
  onChangeOpenConfig: (next: PdfDesignerOpenConfig) => void;
}) {
  const [tab, setTab] = useState<'view' | 'text' | 'outline'>('view');
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pageCount, setPageCount] = useState(Math.max(1, doc.pageCount || 1));
  const [pageText, setPageText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [report, setReport] = useState<PdfInspectionReport | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bytesRef = useRef<Uint8Array | null>(null);

  useEffect(() => {
    let alive = true;
    setPageNum(1);
    setZoom(1);
    setError(null);
    setReport(null);
    bytesRef.current = null;

    void (async () => {
      try {
        const blob = await getDocumentBlob(doc.id);
        if (!blob) {
          if (alive) setError('PDF bytes are not available locally.');
          return;
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (!alive) return;
        bytesRef.current = bytes;
        const info = await inspectPdf(bytes, { includeTextStats: false, startPage: 1, endPage: Math.min(200, doc.pageCount || 200) });
        if (!alive) return;
        setReport(info);
        setPageCount(info.pageCount);
        onChangeOpenConfig({
          ...openConfig,
          startPage: 1,
          endPage: Math.min(info.pageCount, 50),
        });
      } catch (e) {
        if (alive) setError((e as Error).message || 'Could not read PDF.');
      }
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when document id changes
  }, [doc.id]);

  useEffect(() => {
    let alive = true;
    const bytes = bytesRef.current;
    if (!bytes) return;

    void (async () => {
      const pdfjs = await loadPdfJs();
      const task = pdfjs.getDocument({ data: bytes.slice() });
      try {
        const pdf = await task.promise;
        const clamped = Math.max(1, Math.min(pdf.numPages, pageNum));
        const page = await pdf.getPage(clamped);
        if (!alive) return;

        const content = await page.getTextContent();
        if (!alive) return;
        const text = content.items
          .map((it) => ('str' in it ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        setPageText(text);

        if (tab === 'view' && canvasRef.current) {
          const baseVp = page.getViewport({ scale: 1 });
          const fitScale = Math.min(540 / Math.max(1, baseVp.width), 520 / Math.max(1, baseVp.height), 1.5);
          const vp = page.getViewport({ scale: fitScale * zoom * (window.devicePixelRatio || 1) });
          const canvas = canvasRef.current;
          canvas.width = Math.max(1, Math.round(vp.width));
          canvas.height = Math.max(1, Math.round(vp.height));
          canvas.style.width = `${Math.round(vp.width / (window.devicePixelRatio || 1))}px`;
          canvas.style.height = `${Math.round(vp.height / (window.devicePixelRatio || 1))}px`;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          }
        }
      } catch (e) {
        if (alive) setError((e as Error).message || 'Failed to render PDF page.');
      } finally {
        await task.destroy();
      }
    })();
    return () => { alive = false; };
  }, [doc.id, pageNum, zoom, tab, report]);

  const handleSplitSections = async () => {
    const bytes = bytesRef.current;
    if (!bytes || splitting) return;
    setSplitting(true);
    try {
      const detected = await detectPdfSections(bytes);
      if (detected.sections.length < 2) {
        toast('Only 1 section detected in this PDF. Use the agent or Designer to split by custom page ranges.', 'info');
        return;
      }
      const outputs = await splitPdf(
        bytes,
        detected.sections.map((s) => ({ startPage: s.startPage, endPage: s.endPage, title: s.title })),
        { baseName: doc.name.replace(/\.pdf$/i, '') },
      );
      for (const out of outputs) {
        await storePdfBytes({ name: out.filename, bytes: out.bytes, projectId: doc.projectId });
      }
      toast(`Split into ${outputs.length} lossless PDFs (${detected.source}).`, 'success');
    } catch (e) {
      toast((e as Error).message || 'Could not split PDF.', 'error');
    } finally {
      setSplitting(false);
    }
  };

  const renderOutline = (nodes: PdfOutlineNode[], depth = 0) => (
    <ul className="pdf-pane-outline-list" style={{ paddingLeft: depth ? '0.85rem' : 0 }}>
      {nodes.map((node, i) => (
        <li key={`${depth}-${i}-${node.title}`}>
          <button
            type="button"
            className="pdf-pane-outline-btn"
            disabled={!node.pageNumber}
            onClick={() => {
              if (node.pageNumber) {
                setPageNum(node.pageNumber);
                setTab('view');
              }
            }}
          >
            <span className="truncate">{node.title}</span>
            {node.pageNumber ? <span className="faint num">p. {node.pageNumber}</span> : null}
          </button>
          {node.children.length > 0 ? renderOutline(node.children, depth + 1) : null}
        </li>
      ))}
    </ul>
  );

  const filteredText = searchQuery.trim()
    ? pageText
        .split(/(?<=[.!?])\s+/)
        .filter((s) => s.toLowerCase().includes(searchQuery.trim().toLowerCase()))
        .join('\n\n')
    : pageText;

  return (
    <div className="pdf-pane">
      <div className="pdf-pane-bar">
        <div className="pdf-pane-tabs" role="tablist" aria-label="PDF view mode">
          <button type="button" role="tab" aria-selected={tab === 'view'} className={tab === 'view' ? 'active' : ''} onClick={() => setTab('view')}>
            <Layers size={13} /> Page
          </button>
          <button type="button" role="tab" aria-selected={tab === 'text'} className={tab === 'text' ? 'active' : ''} onClick={() => setTab('text')}>
            <FileText size={13} /> Text
          </button>
          <button type="button" role="tab" aria-selected={tab === 'outline'} className={tab === 'outline' ? 'active' : ''} onClick={() => setTab('outline')}>
            <Search size={13} /> Info &amp; Outline
          </button>
        </div>

        <div className="pdf-pane-nav">
          <IconButton icon={ArrowLeft} label="Previous page" size="sm" disabled={pageNum <= 1} onClick={() => setPageNum((p) => Math.max(1, p - 1))} />
          <span className="num pdf-pane-page">{pageNum} / {pageCount}</span>
          <IconButton icon={ArrowRight} label="Next page" size="sm" disabled={pageNum >= pageCount} onClick={() => setPageNum((p) => Math.min(pageCount, p + 1))} />
          {tab === 'view' ? (
            <>
              <IconButton icon={ZoomOut} label="Zoom out" size="sm" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))} />
              <span className="num pdf-pane-zoom">{Math.round(zoom * 100)}%</span>
              <IconButton icon={ZoomIn} label="Zoom in" size="sm" disabled={zoom >= 2.5} onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))} />
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="pdf-pane-empty">{error}</div>
      ) : tab === 'view' ? (
        <div className="pdf-pane-canvas-wrap">
          <canvas ref={canvasRef} className="pdf-pane-canvas" />
        </div>
      ) : tab === 'text' ? (
        <div className="pdf-pane-text-wrap">
          <input
            type="search"
            className="pdf-pane-search"
            placeholder="Filter text on this page…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Filter page text"
          />
          <pre className="prj-doc-readonly pdf-pane-pre">{filteredText || 'No extractable text on this page.'}</pre>
        </div>
      ) : (
        <div className="pdf-pane-info">
          <div className="pdf-pane-meta">
            <div><span className="faint">Title:</span> {report?.metadata.title || '—'}</div>
            <div><span className="faint">Author:</span> {report?.metadata.author || '—'}</div>
            <div><span className="faint">Creator:</span> {report?.metadata.creator || '—'}</div>
            <div><span className="faint">Pages:</span> <span className="num">{pageCount}</span></div>
          </div>
          <div className="pdf-pane-outline-head">
            <span>Bookmarks / Outline</span>
            {pageCount > 1 ? (
              <Button size="sm" variant="ghost" icon={Scissors} disabled={splitting} onClick={() => void handleSplitSections()}>
                {splitting ? 'Splitting…' : 'Split sections'}
              </Button>
            ) : null}
          </div>
          {report?.outline.length ? renderOutline(report.outline) : (
            <p className="faint pdf-pane-empty-note">No embedded bookmarks in this PDF. Split sections will auto-detect divider pages.</p>
          )}
        </div>
      )}

      <div className="pdf-pane-import-row">
        <label className="pdf-pane-field">
          <span className="faint">Designer import</span>
          <select
            value={openConfig.mode}
            onChange={(e) => onChangeOpenConfig({ ...openConfig, mode: e.target.value as PdfImportMode })}
            aria-label="PDF import mode"
          >
            <option value="editable">Editable text layers</option>
            <option value="hybrid">Hybrid (reference + text)</option>
            <option value="raster">Flat raster pages</option>
          </select>
        </label>
        {pageCount > 1 ? (
          <label className="pdf-pane-field">
            <span className="faint">Pages</span>
            <input
              type="number"
              min={1}
              max={pageCount}
              value={openConfig.startPage}
              onChange={(e) => {
                const v = Math.max(1, Math.min(pageCount, Number(e.target.value) || 1));
                onChangeOpenConfig({ ...openConfig, startPage: v, endPage: Math.max(v, openConfig.endPage) });
              }}
              aria-label="Start page"
            />
            <span className="faint">–</span>
            <input
              type="number"
              min={openConfig.startPage}
              max={pageCount}
              value={openConfig.endPage}
              onChange={(e) => {
                const v = Math.max(openConfig.startPage, Math.min(pageCount, Number(e.target.value) || pageCount));
                onChangeOpenConfig({ ...openConfig, endPage: v });
              }}
              aria-label="End page"
            />
          </label>
        ) : null}
      </div>
    </div>
  );
}
