import { useMemo, useRef, useState } from 'react';
import { Check, FilePlus2, Images, MessageSquare, Plus, Search, Upload, X } from '../ui/icons';
import { toast, useStore } from '../../store/store';
import { visibleSessions } from '../../store/spaceSession';
import { isListed } from '../../lib/assetFilter';
import { PICTURE_ACCEPT } from '../../lib/imports';
import { uploadFiles } from '../../engine/assetActions';
import {
  assignAssetsToProject,
  assignLibraryItemsToProject,
  assignSessionsToProject,
  type Project,
} from '../../store/projects';
import { assignDocumentsToProject, type ProjectDocument } from '../../store/documents';
import {
  createTextDocument,
  detectDocumentFormat,
  DOC_AND_SVG_ACCEPT,
  storeDocuments,
} from '../../engine/documentFiles';
import { Button, Segmented } from '../ui/primitives';
import { AssetMedia } from '../ui/AssetMedia';

type AddTab = 'library' | 'device' | 'sessions';

const DEVICE_ACCEPT = `${DOC_AND_SVG_ACCEPT},${PICTURE_ACCEPT},video/mp4,video/webm,audio/*,.glb,model/gltf-binary`;

/** Popover to link items from Library, upload from Device (or create a note), or link existing Sessions. */
export function AddProjectItemsPopover({
  project,
  onClose,
  onOpenDoc,
}: {
  project: Project;
  onClose: () => void;
  onOpenDoc: (doc: ProjectDocument) => void;
}) {
  const sessions = useStore((s) => s.sessions);
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const documents = useStore((s) => s.documents);
  const [tab, setTab] = useState<AddTab>('library');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [noteName, setNoteName] = useState('');
  const [noteFmt, setNoteFmt] = useState<'md' | 'txt'>('md');
  const fileRef = useRef<HTMLInputElement>(null);
  const needle = q.trim().toLowerCase();

  const availSessions = useMemo(
    () =>
      visibleSessions(sessions)
        .filter((s) => !s.archived && !s.userHidden && s.projectId !== project.id)
        .filter((s) => !needle || s.title.toLowerCase().includes(needle))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30),
    [sessions, project.id, needle],
  );

  const availAssets = useMemo(
    () =>
      Object.values(assets)
        .filter((a) => isListed(a) && !a.userHidden && a.projectId !== project.id)
        .filter((a) => !needle || (a.name ?? a.kind).toLowerCase().includes(needle))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 30),
    [assets, project.id, needle],
  );

  const availLibrary = useMemo(
    () =>
      library
        .filter((item) => !item.userHidden && item.projectId !== project.id)
        .filter((item) => !needle || item.name.toLowerCase().includes(needle))
        .slice(0, 20),
    [library, project.id, needle],
  );

  const availDocs = useMemo(
    () =>
      Object.values(documents)
        .filter((d) => d.projectId !== project.id)
        .filter((d) => !needle || d.name.toLowerCase().includes(needle))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20),
    [documents, project.id, needle],
  );

  const handleDeviceFiles = async (fileList: FileList | null) => {
    if (!fileList?.length || busy) return;
    setBusy(true);
    try {
      const all = Array.from(fileList);
      const docFiles = all.filter((f) => detectDocumentFormat(f) !== null);
      const mediaFiles = all.filter((f) => detectDocumentFormat(f) === null);
      if (docFiles.length) {
        const docs = await storeDocuments(docFiles, { projectId: project.id });
        toast(`Imported ${docs.length} ${docs.length === 1 ? 'document' : 'documents'} into “${project.name}”.`, 'success');
      }
      if (mediaFiles.length) {
        const ids = await uploadFiles(mediaFiles);
        if (ids.length) assignAssetsToProject(ids, project.id);
      }
    } catch (e) {
      toast((e as Error).message || 'Could not import files.', 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = noteName.trim() || 'Project notes';
    setBusy(true);
    try {
      const doc = await createTextDocument({
        name: trimmed,
        format: noteFmt,
        text: noteFmt === 'md' ? `# ${trimmed}\n\n` : '',
        projectId: project.id,
      });
      setNoteName('');
      toast(`Created “${doc.name}”.`, 'success');
      onClose();
      onOpenDoc(doc);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="prj-add-pop">
      <Segmented
        value={tab}
        size="sm"
        onChange={setTab}
        options={[
          { value: 'library', label: 'Library' },
          { value: 'device', label: 'Device' },
          { value: 'sessions', label: 'Sessions' },
        ]}
      />

      {tab === 'device' ? (
        <div className="prj-device-pane">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={DEVICE_ACCEPT}
            hidden
            onChange={(e) => void handleDeviceFiles(e.target.files)}
          />
          <button type="button" className="prj-device-drop" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={18} />
            <strong>{busy ? 'Importing…' : 'Choose files from device'}</strong>
            <span className="faint">.md, .txt, .docx, .pdf, .svg, images, video, audio, 3D</span>
          </button>

          <form className="prj-note-new" onSubmit={(e) => void handleCreateNote(e)}>
            <span className="prj-note-label"><FilePlus2 size={13} /> New text note</span>
            <div className="prj-note-row">
              <input type="text" value={noteName} maxLength={80} placeholder="Note title…" onChange={(e) => setNoteName(e.target.value)} />
              <Segmented
                value={noteFmt}
                size="sm"
                onChange={setNoteFmt}
                options={[{ value: 'md', label: '.md' }, { value: 'txt', label: '.txt' }]}
              />
            </div>
            <Button size="sm" variant="secondary" type="submit" disabled={busy}>Create note</Button>
          </form>
        </div>
      ) : (
        <>
          <div className="prj-add-search">
            <Search size={13} />
            <input
              type="search"
              value={q}
              placeholder={tab === 'sessions' ? 'Search sessions…' : 'Search Library & documents…'}
              onChange={(e) => setQ(e.target.value)}
            />
            {q ? <button type="button" aria-label="Clear" onClick={() => setQ('')}><X size={12} /></button> : null}
          </div>
          <div className="prj-add-list">
            {tab === 'sessions' ? (
              availSessions.length ? (
                availSessions.map((s) => (
                  <button key={s.id} type="button" className="prj-add-item" onClick={() => assignSessionsToProject([s.id], project.id)}>
                    <MessageSquare size={13} />
                    <span className="truncate">{s.title || 'Untitled session'}</span>
                    <Plus size={13} className="prj-add-plus" />
                  </button>
                ))
              ) : (
                <div className="prj-add-empty">No other sessions available.</div>
              )
            ) : (
              <>
                {availDocs.map((d) => (
                  <button key={d.id} type="button" className="prj-add-item" onClick={() => assignDocumentsToProject([d.id], project.id)}>
                    <span className={`prj-doc-badge fmt-${d.format}`}>{d.format.toUpperCase()}</span>
                    <span className="truncate">{d.name}</span>
                    <Plus size={13} className="prj-add-plus" />
                  </button>
                ))}
                {availAssets.map((a) => (
                  <button key={a.id} type="button" className="prj-add-item" onClick={() => assignAssetsToProject([a.id], project.id)}>
                    <span className="prj-add-thumb"><AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} /></span>
                    <span className="truncate">{a.name || a.kind}</span>
                    <Plus size={13} className="prj-add-plus" />
                  </button>
                ))}
                {availLibrary.map((item) => (
                  <button key={item.id} type="button" className="prj-add-item" onClick={() => assignLibraryItemsToProject([item.id], project.id)}>
                    <Images size={13} />
                    <span className="truncate">{item.name}</span>
                    <Plus size={13} className="prj-add-plus" />
                  </button>
                ))}
                {!availAssets.length && !availLibrary.length && !availDocs.length ? (
                  <div className="prj-add-empty">No other Library items available.</div>
                ) : null}
              </>
            )}
          </div>
        </>
      )}

      <div className="prj-add-foot">
        <Button size="sm" variant="ghost" icon={Check} onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}
