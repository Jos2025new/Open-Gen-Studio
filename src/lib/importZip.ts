import { diskAvailable, LOCAL_WRITE } from './disk';
import { stateDb, wipeLocalDatabases } from './idb';
import { holdsWriterLock } from './writerLock';
import { beginWipe } from '../store/persistDriver';
import { resetSaveStatus } from '../store/saveStatus';

export type ImportZipResult =
  | { ok: true; backup: string | null; files: string[]; format: string }
  | { ok: false; error: string };

/**
 * Uploads an OGS backup ZIP to `/x/store/import`. Only after the server validates and commits the restore
 * are local browser caches (IndexedDB) wiped and the page reloaded so the imported disk state is adopted cleanly.
 */
export async function importDataZip(
  file: Blob,
  reload: () => void = () => location.reload(),
): Promise<ImportZipResult> {
  if (!holdsWriterLock()) {
    return { ok: false, error: 'Another tab holds the active session lock. Switch to it or close it before importing.' };
  }
  if (file.size === 0) {
    return { ok: false, error: 'Selected ZIP file is empty.' };
  }
  if (!(await diskAvailable())) {
    return { ok: false, error: 'Local storage server is not available.' };
  }
  let res: Response;
  try {
    res = await fetch('/x/store/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip', ...LOCAL_WRITE },
      body: file,
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not reach the local server.' };
  }
  if (!res.ok) {
    const msg = (await res.text().catch(() => '')).trim();
    return { ok: false, error: msg || `Import failed (HTTP ${res.status}).` };
  }
  const info = (await res.json().catch(() => ({}))) as { backup?: string | null; files?: string[]; format?: string };
  beginWipe();
  resetSaveStatus();
  await stateDb.del('ogs-app').catch(() => undefined);
  await wipeLocalDatabases();
  reload();
  return {
    ok: true,
    backup: info.backup ?? null,
    files: Array.isArray(info.files) ? info.files : [],
    format: info.format ?? 'state.json',
  };
}
