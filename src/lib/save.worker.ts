// The save worker (see saveWorkerCore.ts and saveWorker.ts): large IndexedDB writes and disk commit bodies.
import { createSaveHandler, type SaveRequest } from './saveWorkerCore';

const handle = createSaveHandler();
const scope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<SaveRequest>) => void) => void;
  postMessage: (message: unknown) => void;
};

scope.addEventListener('message', ({ data }) => {
  void handle(data).then((reply) => { if (data.kind !== 'forget') scope.postMessage(reply); });
});
