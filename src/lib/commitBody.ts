/*
 * The body of a format-2 disk commit (`/x/store/v2/commit`, see disk.ts): `head` + the changed sessions as JSON
 * strings + `tail`. The bytes are the same either way; only WHERE they are built changes.
 *
 * A large scene's session is tens of MB of JSON. Escaping it into the body, measuring its bytes and handing a string
 * to fetch() (which encodes it again) blocked the page ~300 ms on every save after a drag with 10k objects (history
 * 088). Past SYNC_LIMIT the text is sent to a worker that returns the body as a Blob; fetch() takes a Blob at once.
 * Small commits, tests (no Worker) and any worker failure build the same text here, as before.
 */

export type SessionText = [string, string];

/** Session text (characters) up to which the body is built on this thread: escaping it costs well under 1 ms. */
export const SYNC_LIMIT = 200_000;
/** A worker that does not answer in time is dropped; the body is then built here. */
const WORKER_TIMEOUT_MS = 10_000;

/** The commit body as text: `head` ends with `"sessions":{` and `tail` starts with its closing `}`. */
export function commitBodyText(head: string, sessions: SessionText[], tail: string): string {
  return `${head}${sessions.map(([id, text]) => `${JSON.stringify(id)}:${JSON.stringify(text)}`).join(',')}${tail}`;
}

/** Bytes on the wire below `limit` (the keepalive limit counts bytes, not characters); encodes only short texts. */
export function bytesBelow(body: string | Blob, limit: number): boolean {
  if (typeof body !== 'string') return body.size < limit;
  if (body.length >= limit) return false; // every character is at least one byte
  return new TextEncoder().encode(body).length < limit;
}

type Reply = { id: number; blob?: Blob; error?: string };
type Waiting = { resolve: (body: string | Blob) => void; reject: (err: unknown) => void; fallback: () => string; timer: ReturnType<typeof setTimeout> };
let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, Waiting>();

function settle(id: number, body?: Blob): void {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  clearTimeout(w.timer);
  // A fallback that throws (a string too long to build) rejects: the commit chain goes on, as it did before 088.
  try { w.resolve(body ?? w.fallback()); } catch (err) { w.reject(err); }
}

function dropWorker(): void {
  broken = true;
  worker?.terminate();
  worker = null;
  for (const id of [...waiting.keys()]) settle(id);
}

function getWorker(): Worker | null {
  if (worker || broken) return worker;
  try {
    worker = new Worker(new URL('./commitBody.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    broken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<Reply>) => settle(data.id, data.blob);
  worker.onerror = worker.onmessageerror = () => dropWorker();
  return worker;
}

/** The commit body: a string for small commits, else a Blob built off the main thread (or a string if that fails). */
export function buildCommitBody(head: string, sessions: SessionText[], tail: string): Promise<string | Blob> {
  const fallback = () => commitBodyText(head, sessions, tail);
  let size = 0;
  for (const [, text] of sessions) size += text.length;
  const target = size > SYNC_LIMIT && typeof Worker !== 'undefined' ? getWorker() : null;
  if (!target) return Promise.resolve(fallback());
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject, fallback, timer: setTimeout(dropWorker, WORKER_TIMEOUT_MS) });
    try {
      target.postMessage({ id, head, sessions, tail });
    } catch {
      settle(id);
    }
  });
}
