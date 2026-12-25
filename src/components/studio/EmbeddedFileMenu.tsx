import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUpFromLine, ChevronLeft, Download, Ellipsis, FilePlus2, FileText, FolderOpen, Frame, Hand, ImagePlus, Library, Pencil, Plus, Redo2, Settings, Undo2 } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { Button, IconButton, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { AspectGlyph } from '../composer/MediaControls';
import { DOC_PRESETS } from '../../engine/design/doc';
import { pagesOf } from '../../engine/design/pages';
import { DocBackgroundChoice } from '../designer/DocBackgroundChoice';
import { DocMetaForm } from '../designer/DocMetaForm';
import { newBlankDoc, redoDoc, renameDoc, undoDoc } from '../../engine/design/actions';
import { canRedo, canUndo, subscribeHistory } from '../../engine/design/history';
import { ExportPanel } from '../designer/ExportPanel';
import { DocumentChoices } from '../designer/DocumentPicker';
import { PagesModule } from '../designer/PagesModule';
import { ZoomPill } from '../designer/ZoomPill';
import { IMPORT_ACCEPT, importDesignFiles } from '../designer/designerFile';
import { NewKitItems } from '../gallery/newKit';
import { SaveDesignToLibrary } from '../gallery/SaveDesignToLibrary';
import { setUi, useStore } from '../../store/store';

type FileView = 'menu' | 'new' | 'open' | 'rename' | 'meta' | 'export' | 'library';
const FILE_TITLES: Record<FileView, string> = { menu: 'File', new: 'New design', open: 'Open design', rename: 'Rename design', meta: 'Document info', export: 'Export', library: 'Save to Library' };

/**
 * Compact icon-only top bar for the embedded Designer (following Full Designer's top bar logic):
 * Left: File (New, Open, Import, Save to Library, Export) | + (New design)
 * Right: Pan | Undo | Redo | ZoomPill (topbar) | Pages | Download | More (Import, Save to Library)
 */
export function EmbeddedFileMenu({ sessionId, docs, doc }: { sessionId: string; docs: DesignDoc[]; doc?: DesignDoc }) {
  const tool = useStore((s) => s.ui.tool);
  const filePop = usePopover();
  const [fileView, setFileView] = useState<FileView>('menu');
  const newPop = usePopover();
  const pagesPop = usePopover();
  const exportPop = usePopover();
  const morePop = usePopover();
  const [moreView, setMoreView] = useState<'menu' | 'library'>('menu');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const undoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canUndo(doc.id));
  const redoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canRedo(doc.id));
  const pageCount = doc ? pagesOf(doc).length : 0;
  const closeFile = () => { filePop.close(); setFileView('menu'); };
  const commitInlineRename = () => {
    const clean = draftName.trim();
    if (doc && clean && clean !== doc.name) renameDoc(sessionId, doc.id, clean);
    setRenaming(false);
  };
  const renderNewItems = (onDone: () => void) => (
    <>
      <DocBackgroundChoice />
      {DOC_PRESETS.map((p) => (
        <MenuItem
          key={p.id}
          label={
            <span className="preset-menu-label">
              <span className="preset-menu-glyph"><AspectGlyph value={`${p.width}:${p.height}`} size={16} /></span>
              {p.label}
            </span>
          }
          detail={`${p.width} × ${p.height}`}
          onClick={() => { newBlankDoc(sessionId, p); onDone(); }}
        />
      ))}
      <NewKitItems sessionId={sessionId} space="studio" onDone={onDone} />
    </>
  );

  useEffect(() => { setRenaming(false); }, [doc?.id]);

  const setExportOpen = exportPop.setOpen;
  useEffect(() => {
    if (!doc || busy) return;
    const onExport = () => setExportOpen(true);
    window.addEventListener('ogs:designer-export', onExport);
    return () => window.removeEventListener('ogs:designer-export', onExport);
  }, [doc, busy, setExportOpen]);

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={IMPORT_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void importDesignFiles(sessionId, doc?.id, files);
        }}
      />

      <div className="studio-designer-head-left">
        <IconButton
          ref={filePop.ref}
          icon={FileText}
          label="File"
          size="sm"
          active={filePop.open}
          aria-haspopup="menu"
          aria-expanded={filePop.open}
          onClick={() => { setFileView('menu'); filePop.toggle(); }}
        />
        <Popover
          open={filePop.open}
          anchor={filePop.ref}
          onClose={closeFile}
          placement="bottom-start"
          edge={fileView === 'export' ? 'slide' : 'narrow'}
          align={fileView === 'export' ? 'start' : 'end'}
          width={fileView === 'export' ? 350 : fileView === 'library' || fileView === 'meta' ? 290 : fileView === 'open' ? 220 : 240}
          label={FILE_TITLES[fileView]}
        >
          {fileView === 'export' && doc ? (
            <ExportPanel key={doc.id} sessionId={sessionId} doc={doc} onBack={() => setFileView('menu')} onClose={closeFile} />
          ) : fileView === 'rename' && doc ? (
            <div>
              <div className="menu" role="menu">
                <MenuItem icon={ChevronLeft} label={FILE_TITLES[fileView]} onClick={() => setFileView('menu')} />
              </div>
              <form
                className="subject-new"
                style={{ padding: '0.5rem' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = draftName.trim();
                  if (clean) { renameDoc(sessionId, doc.id, clean); closeFile(); }
                }}
              >
                <input autoFocus aria-label="Design name" maxLength={80} value={draftName} onChange={(e) => setDraftName(e.target.value)} />
                <Button size="sm" variant="primary" type="submit" disabled={!draftName.trim()}>Rename</Button>
              </form>
            </div>
          ) : fileView === 'meta' && doc ? (
            <div>
              <div className="menu" role="menu">
                <MenuItem icon={ChevronLeft} label={FILE_TITLES[fileView]} onClick={() => setFileView('menu')} />
              </div>
              <DocMetaForm key={doc.id} sessionId={sessionId} doc={doc} onDone={closeFile} />
            </div>
          ) : (
            <div className="menu" role="menu">
              {fileView !== 'menu' && <MenuItem icon={ChevronLeft} label={FILE_TITLES[fileView]} onClick={() => setFileView('menu')} />}
              {fileView === 'menu' && (
                <>
                  <MenuItem icon={FilePlus2} label="New…" onClick={() => setFileView('new')} />
                  {docs.length > 0 && doc && <MenuItem icon={FolderOpen} label="Open…" detail={doc.name} onClick={() => setFileView('open')} />}
                  {doc && <MenuItem icon={Pencil} label="Rename…" onClick={() => { setDraftName(doc.name); setFileView('rename'); }} />}
                  {doc && <MenuItem icon={Settings} label="Document info…" onClick={() => setFileView('meta')} />}
                  <MenuItem icon={ImagePlus} label="Import image / SVG" onClick={() => { closeFile(); input.current?.click(); }} />
                  {doc && <MenuItem icon={Library} label="Save to Library…" onClick={() => setFileView('library')} />}
                  {doc && <MenuItem icon={ArrowUpFromLine} label="Export…" onClick={() => setFileView('export')} />}
                </>
              )}
              {fileView === 'new' && renderNewItems(closeFile)}
              {fileView === 'open' && doc && <DocumentChoices sessionId={sessionId} docs={docs} active={doc} />}
              {fileView === 'library' && doc && (
                <SaveDesignToLibrary
                  key={doc.id}
                  space="studio"
                  sessionId={sessionId}
                  doc={doc}
                  busy={busy}
                  setBusy={setBusy}
                  onDone={closeFile}
                  onCancel={() => setFileView('menu')}
                />
              )}
            </div>
          )}
        </Popover>

        <IconButton
          ref={newPop.ref}
          icon={Plus}
          label="New design"
          size="sm"
          active={newPop.open}
          aria-haspopup="menu"
          aria-expanded={newPop.open}
          onClick={newPop.toggle}
        />
        <Popover open={newPop.open} anchor={newPop.ref} onClose={newPop.close} placement="bottom-start" width={250} label="New design">
          <div className="menu" role="menu">
            {renderNewItems(newPop.close)}
          </div>
        </Popover>
        {doc ? (
          renaming ? (
            <input
              autoFocus
              className="studio-designer-name-input"
              aria-label="Design name"
              maxLength={80}
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitInlineRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') setRenaming(false);
                e.stopPropagation();
              }}
            />
          ) : (
            <button
              type="button"
              className="studio-designer-name"
              title={`${doc.name} — Click to rename`}
              aria-label={`Rename ${doc.name}`}
              onClick={() => { setDraftName(doc.name); setRenaming(true); }}
            >
              {doc.name}
            </button>
          )
        ) : null}
      </div>

      {doc ? (
        <div className="studio-designer-head-right">
          <IconButton
            icon={Hand}
            label="Pan (or hold Space and drag)"
            size="sm"
            active={tool === 'hand'}
            aria-pressed={tool === 'hand'}
            onClick={() => setUi({ tool: tool === 'hand' ? 'move' : 'hand' })}
          />
          <IconButton icon={Undo2} label="Undo" size="sm" disabled={!undoReady} onClick={() => undoDoc(sessionId, doc.id)} />
          <IconButton icon={Redo2} label="Redo" size="sm" disabled={!redoReady} onClick={() => redoDoc(sessionId, doc.id)} />
          <ZoomPill docId={doc.id} variant="topbar" />
          <span className="studio-dock-sep" aria-hidden="true" />
          <IconButton
            ref={pagesPop.ref}
            icon={Frame}
            label={pageCount > 1 ? `Pages (${pageCount})` : 'Pages'}
            size="sm"
            active={pagesPop.open}
            aria-haspopup="dialog"
            aria-expanded={pagesPop.open}
            onClick={pagesPop.toggle}
          />
          <Popover open={pagesPop.open} anchor={pagesPop.ref} onClose={pagesPop.close} align="end" width={290} label="Pages">
            <PagesModule sessionId={sessionId} doc={doc} />
          </Popover>

          <IconButton
            ref={exportPop.ref}
            icon={Download}
            label="Download / Export"
            size="sm"
            active={exportPop.open}
            aria-haspopup="dialog"
            aria-expanded={exportPop.open}
            onClick={exportPop.toggle}
          />
          <Popover
            open={exportPop.open}
            anchor={exportPop.ref}
            onClose={exportPop.close}
            edge="slide"
            align="end"
            width={350}
            label="Export"
          >
            <ExportPanel key={doc.id} sessionId={sessionId} doc={doc} onClose={exportPop.close} />
          </Popover>

          <IconButton
            ref={morePop.ref}
            icon={Ellipsis}
            label="More actions"
            size="sm"
            active={morePop.open}
            aria-haspopup="menu"
            aria-expanded={morePop.open}
            onClick={() => { setMoreView('menu'); morePop.toggle(); }}
          />
          <Popover
            open={morePop.open}
            anchor={morePop.ref}
            onClose={() => { morePop.close(); setMoreView('menu'); }}
            align="end"
            width={moreView === 'library' ? 300 : 220}
            label={moreView === 'library' ? 'Save to Library' : 'More'}
          >
            {moreView === 'library' ? (
              <SaveDesignToLibrary
                key={doc.id}
                space="studio"
                sessionId={sessionId}
                doc={doc}
                busy={busy}
                setBusy={setBusy}
                onDone={() => { morePop.close(); setMoreView('menu'); }}
                onCancel={() => setMoreView('menu')}
              />
            ) : (
              <div className="menu" role="menu">
                <MenuItem
                  icon={ImagePlus}
                  label="Import image / SVG"
                  onClick={() => { morePop.close(); input.current?.click(); }}
                />
                <MenuItem icon={Library} label="Save to Library…" onClick={() => setMoreView('library')} />
              </div>
            )}
          </Popover>
        </div>
      ) : null}
    </>
  );
}
