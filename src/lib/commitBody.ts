/*
 * The body of a format-2 disk commit (`/x/store/v2/commit`, see disk.ts): `head` + the changed sessions as JSON
 * strings + `tail`. The bytes are the same either way; only WHERE they are built changes.
 *
 * A large scene's session is tens of MB of JSON. Escaping it into the body, measuring its bytes and handing a string
 * to fetch() (which encodes it again) blocked the page ~300 ms on every save after a drag with 10k objects (history
 * 088). Past SYNC_LIMIT the save worker builds the body and returns a Blob; a session it already holds from the
 * IndexedDB write is named, not sent again. Small commits, tests (no Worker) and any worker failure build the same
 * text here, as before.
 */
import { askSaveWorker, heldTexts, SYNC_LIMIT } from './saveWorker';
import { commitBodyText, type SessionText } from './saveWorkerCore';

export { commitBodyText, SYNC_LIMIT, type SessionText };

/** Bytes on the wire below `limit` (the keepalive limit counts bytes, not characters); encodes only short texts. */
export function bytesBelow(body: string | Blob, limit: number): boolean {
  if (typeof body !== 'string') return body.size < limit;
  if (body.length >= limit) return false; // every character is at least one byte
  return new TextEncoder().encode(body).length < limit;
}

/** The commit body: a string for small commits, else a Blob built by the save worker (or a string if that fails). */
export async function buildCommitBody(head: string, sessions: SessionText[], tail: string): Promise<string | Blob> {
  let size = 0;
  for (const [, text] of sessions) size += text.length;
  if (size > SYNC_LIMIT) {
    const named = sessions.map(([sid, text]): [string, string | null] => [sid, heldTexts.get(sid) === text ? null : text]);
    const reply = await askSaveWorker({ kind: 'body', head, sessions: named, tail });
    if (reply?.blob) return reply.blob;
  }
  return commitBodyText(head, sessions, tail);
}
