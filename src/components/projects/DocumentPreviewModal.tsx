import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Paperclip, PenTool, Save, X } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { useDialogFocus } from '../ui/useDialogFocus';
import { setComposer, toast, useStore } from '../../store/store';
import type { ProjectDocument } from '../../store/documents';
import { downloadDocument, readFullDocumentText, saveTextDocumentContent } from '../../engine/documentFiles';
import { openDocumentInDesigner } from '../../engine/design/importDocument';
import { PdfPreviewPane, type PdfDesignerOpenConfig } from './PdfPreviewPane';

export function DocumentPreviewModal({
  doc,
  onClose,
}: {
  doc: ProjectDocument | null;
  onClose: () => void;
}) {
  const sessionId = useStore((s) => s.activeSessionId);
  const [draft, setDraft] = useState(doc?.text ?? '');
  const [loadedText, setLoadedText] = useState(doc?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [pdfOpenConfig, setPdfOpenConfig] = useState<PdfDesignerOpenConfig>({
    mode: 'editable',
    startPage: 1,
    endPage: Math.min(doc?.pageCount || 1, 50),
  });
  const dialogRef = useRef<HTMLDivElement>(null);
  const docId = doc?.id ?? null;

  useDialogFocus(Boolean(doc), dialogRef);

  useEffect(() => {
    if (!doc) {
      setDraft('');
      setLoadedText('');
      return;
    }
    let alive = true;
    setDraft(doc.text);
    setLoadedText(doc.text);
    if (doc.format === 'pdf') {
      setPdfOpenConfig({ mode: 'editable', startPage: 1, endPage: Math.min(doc.pageCount || 1, 50) });
    }
    void readFullDocumentText(doc).then((full) => {
      if (alive) {
        setDraft(full);
        setLoadedText(full);
      }
    }).catch(() => undefined);
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-load when switching document id
  }, [docId]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('.popover, .cmd-palette')) return;
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc) return null;

  const editable = doc.format === 'md' || doc.format === 'txt';
  const dirty = editable && draft !== loadedText;

  const attachToChat = () => {
    setComposer((c) => ({
      attachments: c.attachments.includes(doc.id) ? c.attachments : [...c.attachments, doc.id],
    }));
    toast(`Attached “${doc.name}” to chat.`, 'success');
    onClose();
  };

  const openDesigner = async () => {
    setBusy(true);
    try {
      if (dirty) {
        await saveTextDocumentContent(doc.id, draft);
        setLoadedText(draft);
      }
      await openDocumentInDesigner(
        sessionId,
        { ...doc, text: dirty ? draft : doc.text },
        doc.format === 'pdf'
          ? { mode: pdfOpenConfig.mode, startPage: pdfOpenConfig.startPage, endPage: pdfOpenConfig.endPage }
          : undefined,
      );
      onClose();
    } catch (e) {
      toast((e as Error).message || 'Could not open document in Designer.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await saveTextDocumentContent(doc.id, draft);
      setLoadedText(draft);
      toast(`Saved “${doc.name}”.`, 'success');
    } catch (e) {
      toast((e as Error).message || 'Could not save document.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="prj-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="prj-modal prj-doc-modal"
        role="dialog"
        aria-modal="true"
        aria-label={doc.name}
        tabIndex={-1}
      >
        <header className="prj-modal-head">
          <div className="prj-doc-modal-title">
            <span className={`prj-doc-badge fmt-${doc.format}`}>{doc.format.toUpperCase()}</span>
            <h3 className="truncate" title={doc.name}>{doc.name}</h3>
            {doc.pageCount > 1 ? <span className="faint num">{doc.pageCount} pages</span> : null}
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </header>

        <div className="prj-modal-body">
          {doc.format === 'pdf' ? (
            <PdfPreviewPane doc={doc} openConfig={pdfOpenConfig} onChangeOpenConfig={setPdfOpenConfig} />
          ) : editable ? (
            <textarea
              className="prj-doc-editor"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={14}
              aria-label="Document content"
            />
          ) : (
            <pre className="prj-doc-readonly">{loadedText || doc.text || 'No extractable text in this file. You can still open it in Designer or download it.'}</pre>
          )}
        </div>

        <footer className="prj-modal-foot prj-doc-modal-foot">
          <div className="prj-doc-modal-left">
            <Button size="sm" variant="ghost" icon={Download} onClick={() => void downloadDocument(doc.id)}>
              Download
            </Button>
            <Button size="sm" variant="secondary" icon={Paperclip} onClick={attachToChat}>
              Attach to chat
            </Button>
          </div>
          <div className="prj-doc-modal-right">
            {dirty ? (
              <Button size="sm" variant="secondary" icon={Save} onClick={() => void saveEdit()}>
                Save
              </Button>
            ) : null}
            <Button size="sm" variant="primary" icon={PenTool} disabled={busy} onClick={() => void openDesigner()}>
              {busy ? 'Opening…' : 'Open in Designer'}
            </Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
