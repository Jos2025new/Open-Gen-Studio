// Builds a disk commit body off the main thread (see commitBody.ts): the same text, returned as a Blob.
import { commitBodyText, type SessionText } from './commitBody';

type CommitRequest = { id: number; head: string; sessions: SessionText[]; tail: string };
const scope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<CommitRequest>) => void) => void;
  postMessage: (message: unknown) => void;
};

scope.addEventListener('message', ({ data: { id, head, sessions, tail } }) => {
  try {
    scope.postMessage({ id, blob: new Blob([commitBodyText(head, sessions, tail)], { type: 'application/json' }) });
  } catch (err) {
    scope.postMessage({ id, error: String(err) });
  }
});
