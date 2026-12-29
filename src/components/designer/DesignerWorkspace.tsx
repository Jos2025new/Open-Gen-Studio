import { ToolHelpLine } from './ToolHelp';
import { DesignsButton } from './ToolPalette';
import { DrawingChoicePrompt } from './DrawingChoice';

import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { chatImagesNotInDesigner, chatToDesigner } from '../../engine/design/fromChat';
import { ImportFromChat } from '../ui/ImportFromChat';
import { AspectGlyph } from '../composer/MediaControls';
import { Download, Grid2X2, Redo2, Type, Undo2 } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { getDoc, newBlankDoc, redoDoc, restoreTrashedDoc, undoDoc } from '../../engine/design/actions';
import { isDesignerDoc } from '../../engine/design/docActions';
import { DOC_PRESETS } from '../../engine/design/doc';
import { DocBackgroundChoice } from './DocBackgroundChoice';
import { canRedo, canUndo, historyDepth, subscribeHistory } from '../../engine/design/history';
import { designerKey } from './designerKeys';
import { ValueNotice } from './ValueNotice';
import { BrandSyncNotice } from './BrandSyncNotice';
import { designerClipboard } from './designerClipboard';
import { IMPORT_ACCEPT, importDesignFiles } from './designerFile';
import { TopbarActions } from '../shell/TopBar';
import { useViewportTier } from '../../lib/breakpoints';
import { SaveIndicator } from '../shell/SaveIndicator';
import { IconButton } from '../ui/primitives';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useDialogFocus } from '../ui/useDialogFocus';
import { KIT_KIND_LIST } from '../../engine/libraryTypes';
import { KIT_META, useNewKit } from '../gallery/newKit';
import { ExportPanel } from './ExportPanel';
import { CodeStudioModal } from './CodeStudioModal';
import { FontStudioModal } from './FontStudioModal';
import { DocumentMenu } from './DocumentMenu';
import { SnapControl } from './SnapControl';
import { STABILIZER_TOOLS, StabilizerControl } from './StabilizerControl';
import { ViewportDisplayBar, ViewportDisplayMobileButton } from './ViewportDisplayBar';
import { Stage } from './Stage';
import { ToolPalette } from './ToolPalette';
import { DocumentPicker } from './DocumentPicker';
import { SelectionChip } from './ToolSettings';
import { LayersPanel } from './LayersPanel';
import { ThumbQuickRail } from './ThumbQuickRail';
import { ZoomPill, useZoomControlPlace } from './ZoomPill';

const DesignerChatImport = memo(function DesignerChatImport({
  sessionId,
  placedAssetsSig,
}: {
  sessionId: string;
  placedAssetsSig: string;
}) {
  const feed = useStore((s) => s.sessions[sessionId]?.feed);
  const nodes = useStore((s) => s.sessions[sessionId]?.graph.nodes);
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  // Chat images not in a design yet: one click (or "send it to the Designer" to the agent) opens each as a design.
  const items = useMemo(
    () => {
      void placedAssetsSig;
      void feed;
      void nodes;
      void assets;
      return chatImagesNotInDesigner(sessionId).map((a) => {
        const g = a.generationId ? generations[a.generationId] : undefined;
        return { id: a.id, assetId: a.id, label: g ? (g.op ? g.op.id.replace(/_/g, ' ') : g.prompt.split(/[.,\n]/)[0].slice(0, 60)) : 'Image' };
      });
    },
    [sessionId, placedAssetsSig, feed, nodes, assets, generations],
  );
  return (
    <ImportFromChat
      sessionId={sessionId}
      canvas="designer"
      items={items}
      noun="image"
      modes={[{ id: 'layers', label: 'As layers of one' }, { id: 'documents', label: 'Each as a design' }]}
      onImport={(ids, mode) => void chatToDesigner(sessionId, { assetIds: ids, as: mode === 'documents' ? 'documents' : 'layers' })}
    />
  );
});

const EMPTY_TRASH: ReturnType<typeof useStore.getState>['sessions'][string]['docs'] = [];

export function DesignerWorkspace() {
  const sessionId = useStore((s) => s.activeSessionId);
  const docs = useStore((s) => s.sessions[s.activeSessionId].docs);
  const rawTrashed = useStore((s) => s.sessions[s.activeSessionId].trashedDocs ?? EMPTY_TRASH);
  const trashedVisible = useMemo(() => rawTrashed.filter(isDesignerDoc), [rawTrashed]);
  const activeDocId = useStore((s) => s.sessions[s.activeSessionId].activeDocId);
  const visibleDocs = useMemo(() => docs.filter((d) => d.view !== 'studio' && d.library?.view !== 'studio'), [docs]);
  const doc = visibleDocs.find((d) => d.id === activeDocId) ?? visibleDocs[0];
  const docId = doc?.id;
  const newKit = useNewKit(sessionId, 'designer');
  const [exportOpen, setExportOpen] = useState(false);
  const [studioModal, setStudioModal] = useState<'codes' | 'fonts' | null>(null);
  const [editCodeLayerId, setEditCodeLayerId] = useState<string | undefined>(undefined);
  const studioDialogRef = useRef<HTMLDivElement>(null);
  const codesBtnRef = useRef<HTMLButtonElement>(null);
  const fontsBtnRef = useRef<HTMLButtonElement>(null);
  const docBtnRef = useRef<HTMLButtonElement | null>(null);
  const zoomPlace = useZoomControlPlace();
  const tool = useStore((s) => s.ui.tool);
  const [selectedCurve, setSelectedCurve] = useState<{ layerId: string; strokeId: string; handles: number[] } | null>(null);
  useEffect(() => {
    setSelectedCurve(null);
    const { designerCropActive, designerBeforeAfter } = useStore.getState().ui;
    if (designerCropActive || designerBeforeAfter) setUi({ designerCropActive: false, designerBeforeAfter: false });
  }, [docId, sessionId]);
  useEffect(() => () => {
    const { designerCropActive, designerBeforeAfter } = useStore.getState().ui;
    if (designerCropActive || designerBeforeAfter) setUi({ designerCropActive: false, designerBeforeAfter: false });
  }, []);
  const [busy, setBusy] = useState(false);
  const placedAssetsSig = useMemo(
    () => docs.flatMap((d) => d.layers.map((l) => ('sourceAssetId' in l && l.sourceAssetId ? l.sourceAssetId : ''))).filter(Boolean).sort().join(','),
    [docs],
  );
  const undoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canUndo(doc.id));
  const redoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canRedo(doc.id));
  // Steps the byte limit dropped (Paso 9): a small note next to undo, only when there are some.
  const trimmed = useSyncExternalStore(subscribeHistory, () => (doc ? historyDepth(doc.id).dropped : 0));
  const narrow = useViewportTier() === 'mobile';

  useEffect(() => designerClipboard(sessionId, () => (docId ? getDoc(sessionId, docId) : undefined)), [docId, sessionId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => designerKey(e, sessionId, docId ? getDoc(sessionId, docId) : undefined);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [docId, sessionId]);

  const exportOpenRef = useRef(exportOpen);
  exportOpenRef.current = exportOpen;
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const exportDialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(Boolean(doc && exportOpen), exportDialogRef, exportBtnRef);
  useDialogFocus(Boolean(doc && studioModal), studioDialogRef, studioModal === 'fonts' ? fontsBtnRef : codesBtnRef);
  useEffect(() => {
    if (!docId) return;
    const onCodes = (e: Event) => {
      const detail = (e as CustomEvent<{ layerId?: string }>).detail;
      setEditCodeLayerId(detail?.layerId);
      setStudioModal('codes');
    };
    const onFonts = () => setStudioModal('fonts');
    window.addEventListener('ogs:designer-codes', onCodes);
    window.addEventListener('ogs:designer-fonts', onFonts);
    return () => {
      window.removeEventListener('ogs:designer-codes', onCodes);
      window.removeEventListener('ogs:designer-fonts', onFonts);
    };
  }, [docId]);
  useEffect(() => {
    if (!doc || !studioModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.popover')) return;
      e.preventDefault();
      e.stopPropagation();
      setStudioModal(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [doc, studioModal]);
  useEffect(() => {
    if (!docId || busy) return;
    const open = () => {
      setExportOpen(true);
    };
    const close = (e: Event) => {
      if (exportOpenRef.current) {
        e.preventDefault();
        setExportOpen(false);
      }
    };
    window.addEventListener('ogs:designer-export', open);
    window.addEventListener('ogs:designer-export-close', close);
    return () => {
      window.removeEventListener('ogs:designer-export', open);
      window.removeEventListener('ogs:designer-export-close', close);
    };
  }, [docId, busy]);
  useEffect(() => {
    if (!doc || !exportOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.popover')) return;
      e.preventDefault();
      e.stopPropagation();
      setExportOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [doc, exportOpen]);

  const importRef = useRef<HTMLInputElement>(null);
  const importFiles = async (files: File[]) => { if (doc) await importDesignFiles(sessionId, doc.id, files); };
  useEffect(() => {
    if (useStore.getState().ui.designerDock === 'prompt') setUi({ designerDock: 'tools' });
  }, []);

  useEffect(() => {
    const open = () => importRef.current?.click();
    window.addEventListener('ogs:upload', open);
    return () => window.removeEventListener('ogs:upload', open);
  }, []);

  return <div className="designer">
    <input ref={importRef} type="file" accept={IMPORT_ACCEPT} multiple hidden onChange={(e) => { const files = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ''; void importFiles(files); }} />
    {/* Left (ultra-clean): Document ▾ (New, Import, Save, Library, Export, Page/Background, Color/Proof), Undo/Redo, silent SaveIndicator.
        Right (output): SelectionChip + ZoomPill. Far right: right panel toggle. */}
    <TopbarActions side="start">
      <span className="topbar-doc-group">
        <DocumentMenu sessionId={sessionId} doc={doc} busy={busy} setBusy={setBusy} triggerRef={docBtnRef} exportOpen={exportOpen} onCloseExport={() => setExportOpen(false)} iconOnly />
        {doc && <DesignsButton sessionId={sessionId} active={doc} size="sm" placement="bottom-start" />}
      </span>
      {doc && !narrow && (
        <>
          <span className="topbar-group-sep" aria-hidden="true" />
          <span className="topbar-history" role="toolbar" aria-label="Document history">
            <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(sessionId, doc.id)} />
            <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(sessionId, doc.id)} />
          </span>
        </>
      )}
      <SaveIndicator />
      {doc && trimmed > 0 && <span className="muted" title="Older undo steps were dropped to keep the history within its memory limit" style={{ fontSize: 'var(--fs-xs)', alignSelf: 'center' }}>History trimmed</span>}
    </TopbarActions>
    <TopbarActions>
      {doc && <SelectionChip docId={doc.id} />}
      {doc && narrow && (
        <span className="topbar-mobile-designer-right" role="toolbar" aria-label="History and viewport">
          <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(sessionId, doc.id)} />
          <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(sessionId, doc.id)} />
          <span className="topbar-mobile-sep" aria-hidden="true" />
          {tool === 'move' && <SnapControl variant="topbar" />}
          <StabilizerControl />
          <ViewportDisplayMobileButton />
        </span>
      )}
      {doc && !narrow && (
        <>
          {STABILIZER_TOOLS.has(tool) && <StabilizerControl />}
          {tool === 'move' && <SnapControl variant="topbar" />}
          <ViewportDisplayBar />
        </>
      )}
      {doc && !narrow && zoomPlace === 'topbar' && <ZoomPill docId={doc.id} variant="topbar" />}
      {doc && (
        <>
          <span className="topbar-group-sep" aria-hidden="true" />
          <button
            ref={codesBtnRef}
            type="button"
            className={`icon-btn is-sm${studioModal === 'codes' ? ' is-open' : ''}`}
            data-testid="designer-codes-btn"
            aria-label="QR & Barcodes"
            aria-haspopup="dialog"
            aria-expanded={studioModal === 'codes'}
            data-tip="QR & Barcodes"
            disabled={busy}
            onClick={() => {
              const cur = doc?.layers.find((l) => l.id === doc.activeLayerId);
              setEditCodeLayerId(cur?.type === 'vector' && cur.codeSpec ? cur.id : undefined);
              setStudioModal((m) => (m === 'codes' ? null : 'codes'));
            }}
          >
            <Grid2X2 size={15} aria-hidden="true" />
          </button>
          <button
            ref={fontsBtnRef}
            type="button"
            className={`icon-btn is-sm${studioModal === 'fonts' ? ' is-open' : ''}`}
            data-testid="designer-fonts-btn"
            aria-label="Parametric Type Studio"
            aria-haspopup="dialog"
            aria-expanded={studioModal === 'fonts'}
            data-tip="Type Studio"
            disabled={busy}
            onClick={() => setStudioModal((m) => (m === 'fonts' ? null : 'fonts'))}
          >
            <Type size={15} aria-hidden="true" />
          </button>
          <button
            ref={exportBtnRef}
            type="button"
            className={`icon-btn is-sm designer-export-btn${exportOpen ? ' is-open' : ''}`}
            aria-label="Export"
            aria-haspopup="dialog"
            aria-expanded={exportOpen}
            data-tip="Export"
            disabled={busy}
            onClick={() => setExportOpen((o) => !o)}
          >
            <Download size={15} aria-hidden="true" />
          </button>
          <span className="topbar-group-sep" aria-hidden="true" />
        </>
      )}
      {doc && studioModal && createPortal(
        <div
          className="new-doc-backdrop"
          role="presentation"
          onPointerDown={(e) => {
            if (document.querySelector('.popover')) return;
            if (e.target === e.currentTarget) setStudioModal(null);
          }}
        >
          <div
            ref={studioDialogRef}
            tabIndex={-1}
            className="new-doc-dialog pstudio-modal-shell"
            role="dialog"
            aria-modal="true"
            aria-label={studioModal === 'codes' ? 'QR & Barcode Studio' : 'Parametric Type Studio'}
          >
            <ErrorBoundary label={studioModal === 'codes' ? 'QR & Barcode Studio' : 'Parametric Type Studio'} onClose={() => setStudioModal(null)}>
              {studioModal === 'codes' ? (
                <CodeStudioModal
                  sessionId={sessionId}
                  docId={doc.id}
                  editLayerId={editCodeLayerId}
                  onClose={() => { setStudioModal(null); setEditCodeLayerId(undefined); }}
                />
              ) : (
                <FontStudioModal sessionId={sessionId} docId={doc.id} onClose={() => setStudioModal(null)} />
              )}
            </ErrorBoundary>
          </div>
        </div>,
        document.body,
      )}
      {doc && exportOpen && createPortal(
        <div
          className="new-doc-backdrop"
          role="presentation"
          onPointerDown={(e) => {
            if (document.querySelector('.popover')) return;
            if (e.target === e.currentTarget) setExportOpen(false);
          }}
        >
          <div
            ref={exportDialogRef}
            tabIndex={-1}
            className="new-doc-dialog export-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Export design"
          >
            <ErrorBoundary label="Export" onClose={() => setExportOpen(false)}>
              <ExportPanel
                key={doc.id}
                sessionId={sessionId}
                doc={doc}
                onClose={() => setExportOpen(false)}
              />
            </ErrorBoundary>
          </div>
        </div>,
        document.body,
      )}
    </TopbarActions>
    <DesignerChatImport sessionId={sessionId} placedAssetsSig={placedAssetsSig} />
    {doc ? <>
      <DocumentPicker sessionId={sessionId} docs={visibleDocs} active={doc} />
      <ToolPalette sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />
      <ToolHelpLine />
      <Stage key={doc.id} sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} setSelectedCurve={setSelectedCurve} />
      <ThumbQuickRail canUndo={undoReady} onUndo={() => undoDoc(sessionId, doc.id)} />
      {!narrow && zoomPlace === 'corner' && <ZoomPill docId={doc.id} variant="corner" />}
      <ValueNotice />
      <BrandSyncNotice sessionId={sessionId} />
      <DrawingChoicePrompt sessionId={sessionId} doc={doc} />
      <LayersPanel sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />
    </> :
      <div className="designer-empty"><h1>Start a design</h1><p className="muted">Choose a canvas, or open an image from Library.</p><div className="preset-grid">{DOC_PRESETS.map((p) => <button className="preset" key={p.id} onClick={() => newBlankDoc(sessionId, p)}><span className="preset-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={30} /></span><span className="preset-text"><strong>{p.label}</strong><span className="muted num">{p.width} × {p.height}</span></span></button>)}{KIT_KIND_LIST.map((k) => { const { icon: Icon, singular } = KIT_META[k]; return <button className="preset" key={k} disabled={newKit.busy} onClick={() => void newKit.create(k)}><span className="preset-glyph"><Icon size={24} /></span><span className="preset-text"><strong>{singular}</strong><span className="muted">Library</span></span></button>; })}</div><DocBackgroundChoice />{trashedVisible.length > 0 && <div style={{ marginTop: '1rem' }}><p className="muted">Trash ({trashedVisible.length})</p><div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', justifyContent: 'center' }}>{trashedVisible.map((td) => <button type="button" key={td.id} className="preset" onClick={() => restoreTrashedDoc(sessionId, td.id)}>Restore {td.name}</button>)}</div></div>}</div>}
  </div>;
}
