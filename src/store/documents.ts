import { blobDb } from '../lib/idb';
import { useStore } from './store';
import { toast } from './toasts';

export type DocumentFormat = 'md' | 'txt' | 'docx' | 'pdf' | 'svg';

export interface DocumentPageMeta {
  index: number;
  width: number;
  height: number;
}

export interface ProjectDocument {
  id: string;
  name: string;
  format: DocumentFormat;
  mime: string;
  size: number;
  /** Extracted plain/markdown text for Chat context, search and Designer text layers. */
  text: string;
  pageCount: number;
  pages?: DocumentPageMeta[];
  projectId?: string;
  createdAt: number;
  updatedAt: number;
}

export const docBlobKey = (id: string) => `docfile:${id}`;

export function addDocuments(docs: ProjectDocument[]): void {
  if (!docs.length) return;
  useStore.setState((st) => {
    const next = { ...st.documents };
    for (const d of docs) next[d.id] = d;
    return { documents: next };
  });
}

export function updateDocument(
  id: string,
  patch: Partial<Pick<ProjectDocument, 'name' | 'text' | 'projectId' | 'size' | 'pageCount' | 'pages'>>,
): void {
  useStore.setState((st) => {
    const cur = st.documents[id];
    if (!cur) return {};
    return {
      documents: {
        ...st.documents,
        [id]: { ...cur, ...patch, updatedAt: Date.now() },
      },
    };
  });
}

export function deleteDocument(id: string): void {
  useStore.setState((st) => {
    if (!st.documents[id]) return {};
    const { [id]: _removed, ...documents } = st.documents;
    const composer = st.composer.attachments.includes(id)
      ? { ...st.composer, attachments: st.composer.attachments.filter((x) => x !== id) }
      : st.composer;
    return { documents, composer };
  });
  void blobDb.del(docBlobKey(id)).catch(() => undefined);
}

export function assignDocumentsToProject(docIds: string[], projectId: string | null): void {
  if (!docIds.length) return;
  const picked = new Set(docIds);
  const st = useStore.getState();
  const target = projectId ? st.projects[projectId] : null;
  if (projectId && !target) return;
  const now = Date.now();
  const projects = { ...st.projects };
  const documents = Object.fromEntries(
    Object.entries(st.documents).map(([id, d]) => {
      if (!picked.has(id)) return [id, d];
      if (d.projectId && projects[d.projectId]) projects[d.projectId] = { ...projects[d.projectId], updatedAt: now };
      return [id, { ...d, projectId: projectId ?? undefined, updatedAt: now }];
    }),
  );
  if (projectId && projects[projectId]) projects[projectId] = { ...projects[projectId], updatedAt: now };
  useStore.setState({ documents, projects });
  if (typeof window !== 'undefined') {
    const count = docIds.length;
    toast(
      target
        ? `${count === 1 ? 'Document' : `${count} documents`} moved to “${target.name}”.`
        : `${count === 1 ? 'Document' : `${count} documents`} removed from project.`,
      'success',
    );
  }
}
