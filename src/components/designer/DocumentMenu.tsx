import { useState, type RefObject } from 'react';
import {
  ChevronDown, ChevronRight, Copy, CopyPlus, Eye, Frame, ImagePlus, LayoutTemplate, Library, Palette, Pencil, Plus, Save, Settings, Trash,
} from '../ui/icons';
import type { DesignDoc } from '../../engine/types';
import { deleteDoc, renameDoc } from '../../engine/design/actions';
import { guideCount } from '../../engine/design/guides';
import { sliceGridToLayout, sliceGuidesToLayout } from '../../engine/design/layoutTemplates';
import { listPlaceholders } from '../../engine/design/placeholders';
import { copyDocImage, duplicateDoc, newArtboardLike } from '../../engine/design/docPages';
import { requestInspectorFocus } from './inspectorBus';
import { activePageOf } from '../../engine/design/pages';
import { profileSummaryOf, resolveDocColor } from '../../engine/color/profiles';
import { useProofView } from '../../engine/color/proofStore';
import type { ColorPrecision } from '../../engine/color/types';
import { saveNow, toast } from '../../store/store';
import { saveStatus } from '../../store/saveStatus';
import { SaveDesignToLibrary } from '../gallery/SaveDesignToLibrary';
import { MenuConfirm } from '../ui/PanelControls';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { CanvasSize } from './CanvasSize';
import { ColorSetupPanel, shortProfileLabel } from './ColorSetupControl';
import { DocMetaForm } from './DocMetaForm';
import { SaveTemplateForm } from './DocTemplates';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { NewDocumentDialog } from './NewDocumentDialog';

type DocSubPanel = 'new' | 'library' | 'template' | 'page' | 'color' | 'rename' | 'meta' | 'delete' | null;

const SHORT_PREC: Record<ColorPrecision, string> = {
  '8-bit': '8b',
  '16-bit': '16b',
  '32-bit-float': '32b',
};

function BlankDocIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
    </svg>
  );
}

interface DocumentMenuProps {
  sessionId: string;
  doc: DesignDoc | undefined;
  busy: boolean;
  setBusy: (v: boolean) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  exportOpen?: boolean;
  onCloseExport?: () => void;
  iconOnly?: boolean;
}

/**
 * Unified "Document ▾" menu for Designer's left top bar:
 * groups file actions (Import image / SVG, Save now, Save to Library, Save as Template) and Document setup
 * (Page & background, Color & Soft-Proof). New document has its own + button; Export sits beside Zoom.
 */
export function DocumentMenu({ sessionId, doc, busy, setBusy, triggerRef, exportOpen, onCloseExport, iconOnly = false }: DocumentMenuProps) {
  const menuPop = usePopover();
  const triggerBtnRef = triggerRef ?? menuPop.ref;
  const [sub, setSub] = useState<DocSubPanel>(null);
  const [docName, setDocName] = useState('');

  const phase = saveStatus((s) => s.phase);
  const conflict = saveStatus((s) => s.conflict);
  const proof = useProofView(doc?.id ?? '').view;
  const proofActive = Boolean(doc && (proof.enabled || proof.gamutWarning));

  const color = doc ? resolveDocColor(doc) : null;
  const working = color ? profileSummaryOf(color.workingProfile, color.profileDeps) : null;
  const colorMeta = color
    ? `${shortProfileLabel(working?.name ?? color.workingProfile)}·${SHORT_PREC[color.precision]}${proofActive ? ' · Proof' : ''}`
    : '';
  const saveMeta = conflict ? 'Conflict' : phase === 'error' ? 'Retry' : phase === 'saving' ? 'Saving…' : phase === 'unsaved' ? 'Unsaved' : 'Ctrl+S';

  const closeAll = () => {
    menuPop.close();
    setSub(null);
  };

  const openSub = (next: Exclude<DocSubPanel, null>) => {
    menuPop.close();
    setSub(next);
  };

  const backToMenu = () => {
    setSub(null);
    menuPop.setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        className="icon-btn is-sm designer-new-document"
        aria-label="New document"
        data-tip="New document"
        onClick={() => openSub('new')}
      >
        <Plus size={15} aria-hidden="true" />
      </button>

      <span className="topbar-group-sep" aria-hidden="true" />

      <button
        ref={triggerBtnRef}
        type="button"
        className={`${iconOnly ? 'icon-btn is-sm' : 'topbar-menu'} topbar-doc-btn ${menuPop.open || sub ? 'is-open' : ''} ${proofActive ? 'has-proof' : ''}`}
        aria-label={proofActive ? 'Document menu · Soft-Proof active' : 'Document menu'}
        aria-haspopup="menu"
        aria-expanded={menuPop.open || Boolean(sub)}
        title={proofActive ? `Document · ${colorMeta}` : 'Document properties & actions'}
        onClick={() => {
          if (onCloseExport) {
            if (exportOpen) {
              onCloseExport();
              return;
            }
          } else {
            const ev = new CustomEvent('ogs:designer-export-close', { cancelable: true });
            window.dispatchEvent(ev);
            if (ev.defaultPrevented) return;
          }
          if (menuPop.open || sub) closeAll();
          else menuPop.setOpen(true);
        }}
      >
        {iconOnly ? (
          <>
            <BlankDocIcon />
            {proof.gamutWarning && doc ? <span className="color-pill-gamut-dot" aria-hidden="true" /> : null}
          </>
        ) : (
          <>
            {proofActive ? <Eye size={14} className="topbar-doc-proof-icon" aria-hidden="true" /> : null}
            <span>Document</span>
            {proof.gamutWarning && doc ? <span className="color-pill-gamut-dot" aria-hidden="true" /> : null}
            <ChevronDown size={13} aria-hidden="true" />
          </>
        )}
      </button>

      <Popover
        open={menuPop.open}
        anchor={triggerBtnRef}
        onClose={closeAll}
        width={268}
        align="start"
        placement="bottom-start"
        className="pc-menu-pop topbar-touch-menu-pop"
        label="Document menu"
      >
        <div className="pc-menu topbar-touch-menu" role="menu">
          {!doc && (
            <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" onClick={() => openSub('new')}>
              <Plus size={15} aria-hidden="true" />
              <span>New document…</span>
            </button>
          )}
          {doc && (
            <>
              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status"
                disabled={busy}
                onClick={() => {
                  closeAll();
                  newArtboardLike(sessionId, doc.id);
                }}
              >
                <Plus size={15} aria-hidden="true" />
                <span>New document like this</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status designer-doc-import"
                disabled={busy}
                onClick={() => {
                  closeAll();
                  window.dispatchEvent(new Event('ogs:upload'));
                }}
              >
                <ImagePlus size={15} aria-hidden="true" />
                <span>Import image / SVG…</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status"
                onClick={() => {
                  closeAll();
                  void saveNow().catch(() => undefined);
                }}
              >
                <Save size={15} aria-hidden="true" />
                <span>Save now</span>
                <span className="topbar-menu-meta num">{saveMeta}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status designer-save-library"
                disabled={busy}
                onClick={() => openSub('library')}
              >
                <Library size={15} aria-hidden="true" />
                <span>Save to Library…</span>
                <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
              </button>

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status designer-save-template"
                disabled={busy}
                onClick={() => openSub('template')}
              >
                <LayoutTemplate size={15} aria-hidden="true" />
                <span>Save as Template…</span>
                <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
              </button>

              <hr className="pc-menu-sep" />
              <div className="pc-menu-label" role="presentation">Document setup</div>

              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" onClick={() => openSub('page')}>
                <Frame size={15} aria-hidden="true" />
                <span>Page &amp; background</span>
                <span className="topbar-menu-meta num">{activePageOf(doc).width}×{activePageOf(doc).height}</span>
                <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
              </button>

              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" onClick={() => openSub('color')}>
                {proofActive ? <Eye size={15} aria-hidden="true" /> : <Palette size={15} aria-hidden="true" />}
                <span>Color &amp; Soft-Proof</span>
                <span className="topbar-menu-meta num">{colorMeta}</span>
                <ChevronRight size={14} className="topbar-menu-chev" aria-hidden="true" />
              </button>

              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status"
                onClick={() => {
                  closeAll();
                  requestInspectorFocus('props', { mode: 'focus' });
                }}
              >
                <Settings size={15} aria-hidden="true" />
                <span>Properties</span>
              </button>
              {((doc.layoutGrids?.length ?? 0) > 0 || guideCount(doc) > 0) && (
                <button
                  type="button"
                  role="menuitem"
                  className="pc-menu-item topbar-menu-status"
                  onClick={() => {
                    closeAll();
                    const ok = (doc.layoutGrids?.length ?? 0) > 0 ? sliceGridToLayout(sessionId, doc.id) : sliceGuidesToLayout(sessionId, doc.id);
                    toast(ok ? 'Sliced to layout.' : 'Nothing visible to slice.', ok ? 'info' : 'error');
                  }}
                >
                  <LayoutTemplate size={15} aria-hidden="true" />
                  <span>Slice grid/guides to layout</span>
                </button>
              )}
              {listPlaceholders(doc).length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  className="pc-menu-item topbar-menu-status"
                  onClick={() => {
                    closeAll();
                    requestInspectorFocus('frames', { mode: 'focus' });
                  }}
                >
                  <Save size={15} aria-hidden="true" />
                  <span>Save cuts as layout…</span>
                </button>
              )}

              <hr className="pc-menu-sep" />
              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" onClick={() => { setDocName(doc.name); openSub('rename'); }}>
                <Pencil size={15} aria-hidden="true" />
                <span>Rename document…</span>
              </button>
              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" onClick={() => openSub('meta')}>
                <Settings size={15} aria-hidden="true" />
                <span>Document info…</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="pc-menu-item topbar-menu-status"
                disabled={busy}
                onClick={() => {
                  closeAll();
                  void copyDocImage(sessionId, doc.id).then(
                    () => toast('Document image copied.', 'success'),
                    (e) => toast((e as Error).message || 'Could not copy image.', 'error'),
                  );
                }}
              >
                <Copy size={15} aria-hidden="true" />
                <span>Copy document</span>
              </button>
              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status" disabled={busy} onClick={() => { closeAll(); void duplicateDoc(sessionId, doc.id).then(() => toast('Document duplicated.', 'success'), (e) => toast((e as Error).message, 'error')); }}>
                <CopyPlus size={15} aria-hidden="true" />
                <span>Duplicate document</span>
              </button>
              <hr className="pc-menu-sep" />
              <button type="button" role="menuitem" className="pc-menu-item topbar-menu-status is-danger" disabled={busy} onClick={() => openSub('delete')}>
                <Trash size={15} aria-hidden="true" />
                <span>Delete document</span>
              </button>
            </>
          )}
        </div>
      </Popover>

      <ErrorBoundary label="New Document" onClose={closeAll}>
        <NewDocumentDialog open={sub === 'new'} sessionId={sessionId} onClose={closeAll} />
      </ErrorBoundary>

      {doc && (
        <Popover open={sub === 'template'} anchor={triggerBtnRef} onClose={closeAll} width={300} align="start" placement="bottom-start" label="Save as Template">
          <PopoverHeader title="Save as Template" onBack={backToMenu} backLabel="Back to Document menu" />
          <div className="confirm-pop"><SaveTemplateForm key={doc.id} sessionId={sessionId} doc={doc} onDone={closeAll} /></div>
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'library'} anchor={triggerBtnRef} onClose={closeAll} width={300} align="start" placement="bottom-start" label="Save to Library">
          <PopoverHeader title="Save to Library" onBack={backToMenu} backLabel="Back to Document menu" />
          <SaveDesignToLibrary key={doc.id} space="designer" sessionId={sessionId} doc={doc} busy={busy} setBusy={setBusy} onDone={closeAll} onCancel={backToMenu} />
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'page'} anchor={triggerBtnRef} onClose={closeAll} width={320} align="start" placement="bottom-start" label="Page & background">
          <PopoverHeader title="Page & background" sub={`${activePageOf(doc).width} × ${activePageOf(doc).height} px`} onBack={backToMenu} backLabel="Back to Document menu" />
          <div className="doc-subpanel-body">
            <CanvasSize key={doc.id} sessionId={sessionId} doc={doc} inline />
          </div>
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'rename'} anchor={triggerBtnRef} onClose={closeAll} width={280} align="start" placement="bottom-start" label="Rename document">
          <PopoverHeader title="Rename document" onBack={backToMenu} backLabel="Back to Document menu" />
          <form className="subject-new" style={{ padding: '0.5rem' }} onSubmit={(e) => { e.preventDefault(); if (docName.trim()) { renameDoc(sessionId, doc.id, docName.trim()); closeAll(); } }}>
            <input autoFocus aria-label="Document name" value={docName} onChange={(e) => setDocName(e.target.value)} />
            <Button size="sm" variant="primary" type="submit" disabled={!docName.trim()}>Rename</Button>
          </form>
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'meta'} anchor={triggerBtnRef} onClose={closeAll} width={290} align="start" placement="bottom-start" label="Document info">
          <PopoverHeader title="Document info" sub="Outline & PDF metadata" onBack={backToMenu} backLabel="Back to Document menu" />
          <DocMetaForm key={doc.id} sessionId={sessionId} doc={doc} onDone={closeAll} />
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'delete'} anchor={triggerBtnRef} onClose={closeAll} width={280} align="start" placement="bottom-start" label="Delete document">
          <PopoverHeader title="Delete document" onBack={backToMenu} backLabel="Back to Document menu" />
          <MenuConfirm
            text={`Move “${doc.name}” to Trash? You can restore it from Trash.`}
            action="Move to Trash"
            onCancel={backToMenu}
            onConfirm={() => { closeAll(); deleteDoc(sessionId, doc.id); toast('Document moved to Trash.', 'info'); }}
          />
        </Popover>
      )}

      {doc && (
        <Popover open={sub === 'color'} anchor={triggerBtnRef} onClose={closeAll} width={340} align="start" placement="bottom-start" label="Document color setup">
          <PopoverHeader title="Color & Soft-Proof" sub={colorMeta} onBack={backToMenu} backLabel="Back to Document menu" />
          <ColorSetupPanel key={doc.id} sessionId={sessionId} doc={doc} />
        </Popover>
      )}
    </>
  );
}
