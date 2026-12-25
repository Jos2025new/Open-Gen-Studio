import { useState } from 'react';
import type { DesignDoc } from '../../engine/types';
import { renameDoc, setDocMeta } from '../../engine/design/actions';
import { Button } from '../ui/primitives';

/** Compact structural document metadata form (shared by DocumentMenu and EmbeddedFileMenu). */
export function DocMetaForm({
  sessionId,
  doc,
  onDone,
}: {
  sessionId: string;
  doc: DesignDoc;
  onDone?: () => void;
}) {
  const [title, setTitle] = useState(doc.name);
  const [subtitle, setSubtitle] = useState(doc.meta?.subtitle ?? '');
  const [author, setAuthor] = useState(doc.meta?.author ?? '');
  const [subject, setSubject] = useState(doc.meta?.subject ?? '');
  const [language, setLanguage] = useState(doc.meta?.language ?? '');

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle && cleanTitle !== doc.name) renameDoc(sessionId, doc.id, cleanTitle);
    const nextMeta = {
      subtitle: subtitle.trim() || null,
      author: author.trim() || null,
      subject: subject.trim() || null,
      language: language.trim() || null,
    };
    const metaChanged =
      (nextMeta.subtitle ?? undefined) !== doc.meta?.subtitle
      || (nextMeta.author ?? undefined) !== doc.meta?.author
      || (nextMeta.subject ?? undefined) !== doc.meta?.subject
      || (nextMeta.language ?? undefined) !== doc.meta?.language;
    if (metaChanged) setDocMeta(sessionId, doc.id, nextMeta);
    onDone?.();
  };

  return (
    <form className="doc-meta-form" onSubmit={onSubmit}>
      <label className="page-props-field">
        <span>Title</span>
        <input aria-label="Document title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="page-props-field">
        <span>Subtitle</span>
        <input aria-label="Document subtitle" value={subtitle} maxLength={160} placeholder="Optional subtitle" onChange={(e) => setSubtitle(e.target.value)} />
      </label>
      <label className="page-props-field">
        <span>Author</span>
        <input aria-label="Document author" value={author} maxLength={120} placeholder="Optional author" onChange={(e) => setAuthor(e.target.value)} />
      </label>
      <label className="page-props-field">
        <span>Subject</span>
        <input aria-label="Document subject" value={subject} maxLength={240} placeholder="PDF subject / summary" onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="page-props-field">
        <span>Language</span>
        <input aria-label="Document language" value={language} maxLength={24} placeholder="e.g. en, es" onChange={(e) => setLanguage(e.target.value)} />
      </label>
      <div className="doc-meta-actions">
        <Button size="sm" variant="primary" type="submit" disabled={!title.trim()}>Save</Button>
      </div>
    </form>
  );
}
