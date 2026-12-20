import { useState } from 'react';
import {
  Download,
  FileText,
  Folder,
  FolderOutput,
  Paperclip,
  PenTool,
  Trash,
} from '../ui/icons';
import { setComposer, toast, useStore } from '../../store/store';
import { assignDocumentsToProject, deleteDocument, type ProjectDocument } from '../../store/documents';
import { downloadDocument } from '../../engine/documentFiles';
import { openDocumentInDesigner } from '../../engine/design/importDocument';
import { formatBytes } from '../../lib/format';
import { CardCheck, CardMenu, MenuConfirm, MenuItem, type ItemView } from '../ui/PanelControls';
import { SendToProjectList } from './SendToProjectMenu';

export function DocumentTile({
  doc,
  view,
  selecting,
  selected,
  onOpen,
  onToggle,
}: {
  doc: ProjectDocument;
  view: ItemView;
  selecting: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const sessionId = useStore((s) => s.activeSessionId);
  const [confirming, setConfirming] = useState(false);
  const [moving, setMoving] = useState(false);

  const meta = `${doc.pageCount > 1 ? `${doc.pageCount} pages · ` : ''}${formatBytes(doc.size)}`;
  const excerpt = doc.text.replace(/\s+/g, ' ').trim().slice(0, 180);

  const attach = () => {
    setComposer((c) => ({
      attachments: c.attachments.includes(doc.id) ? c.attachments : [...c.attachments, doc.id],
    }));
    toast(`Attached “${doc.name}” to chat.`, 'success');
  };

  const handleClick = () => {
    if (selecting) onToggle();
    else onOpen();
  };

  const menu = (
    <CardMenu label={`Actions for ${doc.name}`} className="pc-hover">
      {(close) =>
        moving ? (
          <SendToProjectList
            kind="document"
            ids={[doc.id]}
            currentProjectId={doc.projectId}
            onBack={() => setMoving(false)}
            onDone={() => {
              setMoving(false);
              close();
            }}
          />
        ) : confirming ? (
          <MenuConfirm
            text={`Delete “${doc.name}” permanently?`}
            action="Delete"
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              deleteDocument(doc.id);
              close();
            }}
          />
        ) : (
          <>
            <MenuItem
              icon={PenTool}
              onClick={() => {
                close();
                void openDocumentInDesigner(sessionId, doc).catch((e) =>
                  toast((e as Error).message || 'Could not open document in Designer.', 'error'),
                );
              }}
            >
              Open in Designer
            </MenuItem>
            <MenuItem
              icon={Paperclip}
              onClick={() => {
                close();
                attach();
              }}
            >
              Attach to chat
            </MenuItem>
            <MenuItem
              icon={Download}
              onClick={() => {
                close();
                void downloadDocument(doc.id);
              }}
            >
              Download
            </MenuItem>
            <MenuItem icon={Folder} onClick={() => setMoving(true)}>
              Move to project
            </MenuItem>
            {doc.projectId ? (
              <MenuItem
                icon={FolderOutput}
                onClick={() => {
                  close();
                  assignDocumentsToProject([doc.id], null);
                }}
              >
                Remove from project
              </MenuItem>
            ) : null}
            <MenuItem icon={Trash} tone="danger" onClick={() => setConfirming(true)}>
              Delete
            </MenuItem>
          </>
        )
      }
    </CardMenu>
  );

  const flags = `${selected ? ' is-selected' : ''}${selecting ? ' is-selecting' : ''}`;

  if (view === 'list') {
    return (
      <div className={`prj-doc-row pc-row${flags}`} role="listitem" onClick={handleClick}>
        <CardCheck checked={selected} label={`Select ${doc.name}`} onToggle={onToggle} />
        <span className={`prj-doc-badge fmt-${doc.format}`}>
          <FileText size={12} />
          {doc.format.toUpperCase()}
        </span>
        <span className="prj-doc-text">
          <span className="prj-doc-name" title={doc.name}>{doc.name}</span>
          <span className="prj-doc-meta num">{meta}</span>
        </span>
        <span className="pc-tools" onClick={(e) => e.stopPropagation()}>
          {menu}
        </span>
      </div>
    );
  }

  if (view === 'tile') {
    return (
      <article className={`prj-doc-tile pc-card${flags}`} onClick={handleClick}>
        <CardCheck checked={selected} label={`Select ${doc.name}`} onToggle={onToggle} />
        <div className={`prj-doc-tile-thumb fmt-${doc.format}`}>
          <span className={`prj-doc-badge fmt-${doc.format}`}>
            <FileText size={12} />
            {doc.format.toUpperCase()}
          </span>
        </div>
        <div className="prj-doc-tile-body">
          <span className="prj-doc-name" title={doc.name}>{doc.name}</span>
          <span className="prj-doc-meta num">{meta}</span>
          {excerpt ? <p className="prj-doc-excerpt">{excerpt}</p> : null}
        </div>
        <span className="prj-doc-corner-menu" onClick={(e) => e.stopPropagation()}>
          {menu}
        </span>
      </article>
    );
  }

  // Grid ('card') view: document sheet card with readable excerpt preview + single CardMenu on hover
  return (
    <article className={`prj-doc-card pc-card${flags}`} onClick={handleClick}>
      <CardCheck checked={selected} label={`Select ${doc.name}`} onToggle={onToggle} />
      <div className="prj-doc-sheet">
        <div className="prj-doc-sheet-head">
          <span className={`prj-doc-badge fmt-${doc.format}`}>
            <FileText size={11} />
            {doc.format.toUpperCase()}
          </span>
          {doc.pageCount > 1 ? <span className="prj-doc-pages num">{doc.pageCount}p</span> : null}
        </div>
        <p className="prj-doc-sheet-text">{excerpt || 'Open to preview or send to Designer.'}</p>
      </div>
      <div className="prj-doc-card-foot">
        <span className="prj-doc-text">
          <span className="prj-doc-name" title={doc.name}>{doc.name}</span>
          <span className="prj-doc-meta num">{meta}</span>
        </span>
        <span onClick={(e) => e.stopPropagation()}>{menu}</span>
      </div>
    </article>
  );
}
