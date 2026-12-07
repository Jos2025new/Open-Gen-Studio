import { ToolHelpLine } from './ToolHelp';
import { DrawingChoicePrompt } from './DrawingChoice';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { chatImagesNotInDesigner, chatToDesigner } from '../../engine/design/fromChat';
import { ImportFromChat } from '../ui/ImportFromChat';
import { AspectGlyph } from '../composer/MediaControls';
import { Redo2, Undo2 } from '../ui/icons';
import { setUi, useStore } from '../../store/store';
import { newBlankDoc, redoDoc, undoDoc } from '../../engine/design/actions';
import { DOC_PRESETS } from '../../engine/design/doc';
import { DocBackgroundChoice } from './DocBackgroundChoice';
import { canRedo, canUndo, historyDepth, subscribeHistory } from '../../engine/design/history';
import { designerKey } from './designerKeys';
import { ValueNotice } from './ValueNotice';
import { BrandSyncNotice } from './BrandSyncNotice';
import { designerClipboard } from './designerClipboard';
import { IMPORT_ACCEPT, importDesignFiles } from './designerFile';
import { TopbarActions } from '../shell/TopBar';
import { SaveIndicator } from '../shell/SaveIndicator';
import { IconButton } from '../ui/primitives';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { KIT_KIND_LIST } from '../../engine/libraryTypes';
import { KIT_META, useNewKit } from '../gallery/newKit';
import { ExportPanel } from './ExportPanel';
import { DocumentMenu } from './DocumentMenu';
import { GuidesMenuButton } from './GuidesCard';
import { Stage } from './Stage';
import { ToolPalette } from './ToolPalette';
import { DocumentPicker } from './DocumentPicker';
import { SelectionChip } from './ToolSettings';
import { LayersPanel } from './LayersPanel';
import { ThumbQuickRail } from './ThumbQuickRail';
import { ZoomPill, useZoomControlPlace } from './ZoomPill';

export function DesignerWorkspace() {
  const session = useStore((s) => s.sessions[s.activeSessionId]);
  const visibleDocs = session.docs.filter((d) => d.view !== 'studio' && d.library?.view !== 'studio');
  const doc = visibleDocs.find((d) => d.id === session.activeDocId) ?? visibleDocs[0];
  const newKit = useNewKit(session.id, 'designer');
  const exportMenu = usePopover();
  const zoomPlace = useZoomControlPlace();
  const [selectedCurve, setSelectedCurve] = useState<{ layerId: string; strokeId: string; handles: number[] } | null>(null);
  useEffect(() => {
    setSelectedCurve(null);
    const { designerCropActive, designerBeforeAfter } = useStore.getState().ui;
    if (designerCropActive || designerBeforeAfter) setUi({ designerCropActive: false, designerBeforeAfter: false });
  }, [doc?.id, session.id]);
  useEffect(() => () => {
    const { designerCropActive, designerBeforeAfter } = useStore.getState().ui;
    if (designerCropActive || designerBeforeAfter) setUi({ designerCropActive: false, designerBeforeAfter: false });
  }, []);
  const [busy, setBusy] = useState(false);
  const assets = useStore((s) => s.assets);
  const generations = useStore((s) => s.generations);
  // Chat images not in a design yet: one click (or "send it to the Designer" to the agent) opens each as a design.
  const fromChat = useMemo(
    () => chatImagesNotInDesigner(session.id).map((a) => {
      const g = a.generationId ? generations[a.generationId] : undefined;
      return { id: a.id, assetId: a.id, label: g ? (g.op ? g.op.id.replace(/_/g, ' ') : g.prompt.split(/[.,\n]/)[0].slice(0, 60)) : 'Image' };
    }),
    [session, assets, generations],
  );
  const undoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canUndo(doc.id));
  const redoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canRedo(doc.id));
  // Steps the byte limit dropped (Paso 9): a small note next to undo, only when there are some.
  const trimmed = useSyncExternalStore(subscribeHistory, () => (doc ? historyDepth(doc.id).dropped : 0));

  useEffect(() => designerClipboard(session.id, doc), [doc, session.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => designerKey(e, session.id, doc);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, session.id]);

  const setExportOpen = exportMenu.setOpen;
  const exportOpenRef = useRef(exportMenu.open);
  exportOpenRef.current = exportMenu.open;
  const exportAnchorRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!doc || busy) return;
    const open = () => {
      exportAnchorRef.current = document.querySelector<HTMLElement>('.topbar-doc-btn') ?? document.querySelector<HTMLElement>('.topbar-more-btn');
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
  }, [doc?.id, busy, setExportOpen]);

  const importRef = useRef<HTMLInputElement>(null);
  const importFiles = async (files: File[]) => { if (doc) await importDesignFiles(session.id, doc.id, files); };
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
      <DocumentMenu sessionId={session.id} doc={doc} busy={busy} setBusy={setBusy} />
      {doc && (
        <span className="topbar-history" role="toolbar" aria-label="Document history">
          <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(session.id, doc.id)} />
          <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(session.id, doc.id)} />
        </span>
      )}
      <SaveIndicator />
      {doc && trimmed > 0 && <span className="muted" title="Older undo steps were dropped to keep the history within its memory limit" style={{ fontSize: 'var(--fs-xs)', alignSelf: 'center' }}>History trimmed</span>}
    </TopbarActions>
    <TopbarActions>
      {doc && <SelectionChip docId={doc.id} />}
      {doc && <GuidesMenuButton sessionId={session.id} doc={doc} />}
      {doc && zoomPlace === 'topbar' && <ZoomPill docId={doc.id} variant="topbar" />}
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
          <ExportPanel key={doc.id} sessionId={session.id} doc={doc} />
        </Popover>
      )}
    </TopbarActions>
    <ImportFromChat
      sessionId={session.id}
      canvas="designer"
      items={fromChat}
      noun="image"
      modes={[{ id: 'layers', label: 'As layers of one' }, { id: 'documents', label: 'Each as a design' }]}
      onImport={(ids, mode) => void chatToDesigner(session.id, { assetIds: ids, as: mode === 'documents' ? 'documents' : 'layers' })}
    />
    {doc ? <>
      <DocumentPicker sessionId={session.id} docs={visibleDocs} active={doc} />
      <ToolPalette sessionId={session.id} doc={doc} selectedCurve={selectedCurve}
        history={null}
        view={null} />
      <ToolHelpLine />
      <Stage key={doc.id} sessionId={session.id} doc={doc} selectedCurve={selectedCurve} setSelectedCurve={setSelectedCurve} />
      <ThumbQuickRail canUndo={undoReady} onUndo={() => undoDoc(session.id, doc.id)} />
      {zoomPlace === 'corner' && <ZoomPill docId={doc.id} variant="corner" />}
      <ValueNotice />
      <BrandSyncNotice sessionId={session.id} />
      <DrawingChoicePrompt sessionId={session.id} doc={doc} />
      <LayersPanel sessionId={session.id} doc={doc} selectedCurve={selectedCurve} />
    </> :
      <div className="designer-empty"><h1>Start a design</h1><p className="muted">Choose a canvas, or open an image from Library.</p><div className="preset-grid">{DOC_PRESETS.map((p) => <button className="preset" key={p.id} onClick={() => newBlankDoc(session.id, p)}><span className="preset-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={30} /></span><span className="preset-text"><strong>{p.label}</strong><span className="muted num">{p.width} × {p.height}</span></span></button>)}{KIT_KIND_LIST.map((k) => { const { icon: Icon, singular } = KIT_META[k]; return <button className="preset" key={k} disabled={newKit.busy} onClick={() => void newKit.create(k)}><span className="preset-glyph"><Icon size={24} /></span><span className="preset-text"><strong>{singular}</strong><span className="muted">Library</span></span></button>; })}</div><DocBackgroundChoice /></div>}
  </div>;
}
