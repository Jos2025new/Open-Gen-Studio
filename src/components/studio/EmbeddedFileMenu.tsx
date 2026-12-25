import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Download, Ellipsis, FileText, Frame, Hand, ImagePlus, Library, Plus, Redo2, Undo2 } from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { IconButton, MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { AspectGlyph } from '../composer/MediaControls';
import { DOC_PRESETS } from '../../engine/design/doc';
import { pagesOf } from '../../engine/design/pages';
import { DocBackgroundChoice } from '../designer/DocBackgroundChoice';
import { newBlankDoc, redoDoc, undoDoc } from '../../engine/design/actions';
import { canRedo, canUndo, subscribeHistory } from '../../engine/design/history';
import { ExportPanel } from '../designer/ExportPanel';
import { DocumentChoices } from '../designer/DocumentPicker';
import { PagesModule } from '../designer/PagesModule';
import { ZoomPill } from '../designer/ZoomPill';
import { IMPORT_ACCEPT, importDesignFiles } from '../designer/designerFile';
import { NewKitItems } from '../gallery/newKit';
import { SaveDesignToLibrary } from '../gallery/SaveDesignToLibrary';
import { setUi, useStore } from '../../store/store';

/**
 * Compact icon-only top bar for the embedded Designer (following Full Designer's top bar logic):
 * Left: File/Docs | + (New)
 * Right: Pan | Undo | Redo | ZoomPill (topbar) | Pages | Download | More (Import, Save to Library)
 */
export function EmbeddedFileMenu({ sessionId, docs, doc }: { sessionId: string; docs: DesignDoc[]; doc?: DesignDoc }) {
  const tool = useStore((s) => s.ui.tool);
  const docsPop = usePopover();
  const newPop = usePopover();
  const pagesPop = usePopover();
  const exportPop = usePopover();
  const morePop = usePopover();
  const [moreView, setMoreView] = useState<'menu' | 'library'>('menu');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const undoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canUndo(doc.id));
  const redoReady = useSyncExternalStore(subscribeHistory, () => !!doc && canRedo(doc.id));
  const pageCount = doc ? pagesOf(doc).length : 0;

  const setExportOpen = exportPop.setOpen;
  useEffect(() => {
    if (!doc || busy) return;
    const onExport = () => setExportOpen(true);
    window.addEventListener('ogs:designer-export', onExport);
    return () => window.removeEventListener('ogs:designer-export', onExport);
  }, [doc?.id, busy, setExportOpen]);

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
        {doc ? (
          <>
            <IconButton
              ref={docsPop.ref}
              icon={FileText}
              label={`Documents (${doc.name})`}
              size="sm"
              active={docsPop.open}
              aria-haspopup="menu"
              aria-expanded={docsPop.open}
              onClick={docsPop.toggle}
            />
            <Popover open={docsPop.open} anchor={docsPop.ref} onClose={docsPop.close} placement="bottom-start" width={220} label="Documents">
              <div className="menu" role="menu">
                <DocumentChoices sessionId={sessionId} docs={docs} active={doc} />
              </div>
            </Popover>
          </>
        ) : null}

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
                onClick={() => { newBlankDoc(sessionId, p); newPop.close(); }}
              />
            ))}
            <NewKitItems sessionId={sessionId} space="studio" onDone={newPop.close} />
          </div>
        </Popover>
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
            <ExportPanel key={doc.id} sessionId={sessionId} doc={doc} />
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
