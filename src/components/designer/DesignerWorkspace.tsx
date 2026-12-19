import { ToolHelpLine } from './ToolHelp';
import { DesignsButton } from './ToolPalette';
import { CornerButtons } from '../node/NodeSide';
import { DrawingChoicePrompt } from './DrawingChoice';

import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { chatImagesNotInDesigner, chatToDesigner } from '../../engine/design/fromChat';
import { ImportFromChat } from '../ui/ImportFromChat';
import { AspectGlyph } from '../composer/MediaControls';
import { Redo2, Undo2 } from '../ui/icons';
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
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { KIT_KIND_LIST } from '../../engine/libraryTypes';
import { KIT_META, useNewKit } from '../gallery/newKit';
import { ExportPanel } from './ExportPanel';
import { DocumentMenu } from './DocumentMenu';
import { GuidesMenuButton } from './GuidesCard';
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
  const exportMenu = usePopover();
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

  const setExportOpen = exportMenu.setOpen;
  const exportOpenRef = useRef(exportMenu.open);
  exportOpenRef.current = exportMenu.open;
  const exportAnchorRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!docId || busy) return;
    const open = () => {
      exportAnchorRef.current = docBtnRef.current ?? document.querySelector<HTMLElement>('.topbar-more-btn');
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
  }, [docId, busy, setExportOpen]);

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
      <span className="topbar-slash" aria-hidden="true">/</span>
      <DocumentMenu sessionId={sessionId} doc={doc} busy={busy} setBusy={setBusy} triggerRef={docBtnRef} exportOpen={exportMenu.open} onCloseExport={exportMenu.close} iconOnly={narrow} />
      {doc && narrow && (
        <span className="topbar-mobile-designer-nav" role="toolbar" aria-label="Designs, Create, and Chat">
          <span className="topbar-mobile-sep" aria-hidden="true" />
          <DesignsButton sessionId={sessionId} active={doc} size="sm" placement="bottom-start" />
          <CornerButtons sessionId={sessionId} space="designer" size="sm" />
        </span>
      )}
      {doc && !narrow && (
        <span className="topbar-history" role="toolbar" aria-label="Document history">
          <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(sessionId, doc.id)} />
          <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(sessionId, doc.id)} />
        </span>
      )}
      <SaveIndicator />
      {doc && trimmed > 0 && <span className="muted" title="Older undo steps were dropped to keep the history within its memory limit" style={{ fontSize: 'var(--fs-xs)', alignSelf: 'center' }}>History trimmed</span>}
    </TopbarActions>
    <TopbarActions>
      {doc && <SelectionChip docId={doc.id} />}
      {doc && !narrow && (
        <>
          {STABILIZER_TOOLS.has(tool) && (
            <span className="viewport-snap-pill">
              <StabilizerControl />
            </span>
          )}
          <span className={`viewport-snap-pill${tool !== 'move' ? ' is-inactive-tool' : ''}`}>
            <SnapControl variant="topbar" />
          </span>
          <ViewportDisplayBar guidesSlot={<GuidesMenuButton sessionId={sessionId} doc={doc} />} />
        </>
      )}
      {doc && !narrow && zoomPlace === 'topbar' && <ZoomPill docId={doc.id} variant="topbar" />}
      {doc && (
        <Popover
          open={exportMenu.open}
          anchor={exportAnchorRef}
          onClose={exportMenu.close}
          width={350}
          align="start"
          edge="slide"
          placement="bottom-start"
          label="Export design"
        >
          <PopoverHeader title="Export design" />
          <ExportPanel key={doc.id} sessionId={sessionId} doc={doc} />
        </Popover>
      )}
    </TopbarActions>
    <DesignerChatImport sessionId={sessionId} placedAssetsSig={placedAssetsSig} />
    {doc ? <>
      <DocumentPicker sessionId={sessionId} docs={visibleDocs} active={doc} />
      <ToolPalette sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />
      <ToolHelpLine />
      {doc && narrow && (
        <div className="designer-mobile-history-pill" role="toolbar" aria-label="History and viewport">
          <div className="designer-mobile-history-left">
            <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(sessionId, doc.id)} />
            <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(sessionId, doc.id)} />
          </div>
          <div className="designer-mobile-history-right">
            {tool === 'move' && <SnapControl variant="topbar" />}
            <StabilizerControl />
            <ViewportDisplayMobileButton />
          </div>
        </div>
      )}
      {doc && !narrow && (
        <div className="designer-desktop-corner-bar" role="toolbar" aria-label="Designs, Create, and Conversation">
          <DesignsButton sessionId={sessionId} active={doc} size="md" placement="bottom-start" />
          <CornerButtons sessionId={sessionId} space="designer" size="md" />
        </div>
      )}
      <Stage key={doc.id} sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} setSelectedCurve={setSelectedCurve} />
      <ThumbQuickRail canUndo={undoReady} onUndo={() => undoDoc(sessionId, doc.id)} />
      {zoomPlace === 'corner' && <ZoomPill docId={doc.id} variant="corner" />}
      <ValueNotice />
      <BrandSyncNotice sessionId={sessionId} />
      <DrawingChoicePrompt sessionId={sessionId} doc={doc} />
      <LayersPanel sessionId={sessionId} doc={doc} selectedCurve={selectedCurve} />
    </> :
      <div className="designer-empty"><h1>Start a design</h1><p className="muted">Choose a canvas, or open an image from Library.</p><div className="preset-grid">{DOC_PRESETS.map((p) => <button className="preset" key={p.id} onClick={() => newBlankDoc(sessionId, p)}><span className="preset-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={30} /></span><span className="preset-text"><strong>{p.label}</strong><span className="muted num">{p.width} × {p.height}</span></span></button>)}{KIT_KIND_LIST.map((k) => { const { icon: Icon, singular } = KIT_META[k]; return <button className="preset" key={k} disabled={newKit.busy} onClick={() => void newKit.create(k)}><span className="preset-glyph"><Icon size={24} /></span><span className="preset-text"><strong>{singular}</strong><span className="muted">Library</span></span></button>; })}</div><DocBackgroundChoice />{trashedVisible.length > 0 && <div style={{ marginTop: '1rem' }}><p className="muted">Trash ({trashedVisible.length})</p><div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', justifyContent: 'center' }}>{trashedVisible.map((td) => <button type="button" key={td.id} className="preset" onClick={() => restoreTrashedDoc(sessionId, td.id)}>Restore {td.name}</button>)}</div></div>}</div>}
  </div>;
}
