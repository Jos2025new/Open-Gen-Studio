/*
 * What the save worker does (history 088), importable for tests: large writes to the format-2 database and the disk
 * commit body. Writes go in one transaction each, in the order they arrive (the main thread also sends them one at a
 * time). The worker keeps the session texts of its last writes, so the commit body that follows reuses them instead
 * of copying 25 MB across threads again.
 */

export type SessionText = [string, string];
export type SaveRequest =
  // `hold`: [session id, key of the put that carries its text]; the text crosses threads once, inside `puts`.
  | { id: number; kind: 'v2'; puts: Array<[string, unknown]>; dels: string[]; hold: Array<[string, string]>; drop: string[] }
  | { id: number; kind: 'body'; head: string; sessions: Array<[string, string | null]>; tail: string }
  | { id: number; kind: 'forget'; drop: string[] };
export type SaveReply = { id: number; ok?: true; blob?: Blob; missing?: true; error?: string };

/** The commit body as text: `head` ends with `"sessions":{` and `tail` starts with its closing `}`. */
export function commitBodyText(head: string, sessions: SessionText[], tail: string): string {
  return `${head}${sessions.map(([id, text]) => `${JSON.stringify(id)}:${JSON.stringify(text)}`).join(',')}${tail}`;
}

// The same database and store idb-keyval opens for format 2 (idb.ts: createStore('ogs-store-v2', 'kv')).
const V2_DB = 'ogs-store-v2';
const V2_STORE = 'kv';

export function createSaveHandler(idb: IDBFactory = indexedDB): (msg: SaveRequest) => Promise<SaveReply> {
  const held = new Map<string, string>();
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = idb.open(V2_DB);
    req.onupgradeneeded = () => req.result.createObjectStore(V2_STORE);
    req.onsuccess = () => {
      const db = req.result;
      // A wipe deletes the database: this connection must not block it. The next write opens a new one.
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
    req.onerror = () => { dbp = null; reject(req.error); };
  }));
  const write = async (puts: Array<[string, unknown]>, dels: string[]) => {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(V2_STORE, 'readwrite');
      const store = tx.objectStore(V2_STORE);
      for (const [key, value] of puts) store.put(value, key);
      for (const key of dels) store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB commit aborted'));
    });
  };
  return async (msg) => {
    if (msg.kind === 'v2') {
      // Taken at once, before any await: a body request that follows this write finds these texts.
      const byKey = new Map(msg.puts);
      for (const [sid, key] of msg.hold) {
        const text = byKey.get(key);
        if (typeof text === 'string') held.set(sid, text);
      }
      for (const sid of msg.drop) held.delete(sid);
      try {
        await write(msg.puts, msg.dels);
        return { id: msg.id, ok: true };
      } catch (err) {
        return { id: msg.id, error: String(err) };
      }
    }
    if (msg.kind === 'forget') {
      for (const sid of msg.drop) held.delete(sid);
      return { id: msg.id, ok: true };
    }
    const list: SessionText[] = [];
    for (const [sid, text] of msg.sessions) {
      const t = text ?? held.get(sid);
      if (t === undefined) return { id: msg.id, missing: true };
      list.push([sid, t]);
    }
    try {
      return { id: msg.id, blob: new Blob([commitBodyText(msg.head, list, msg.tail)], { type: 'application/json' }) };
    } catch (err) {
      return { id: msg.id, error: String(err) };
    }
  };
}
