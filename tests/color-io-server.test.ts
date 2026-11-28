import { createServer } from 'node:http';
import type { createColorIoMiddleware } from '../server/color-io.mjs';

type Handler = ReturnType<typeof createColorIoMiddleware>;
import { expect, it } from 'vitest';
import config from '../vite.config';

it.each(['configureServer', 'configurePreviewServer'] as const)('serves the color encoder from %s on the actual local port', async hook => {
  const plugin = config.plugins?.flat().find(p => p && 'name' in p && p.name === 'local-color-io') as
    { [K in typeof hook]: (s: { middlewares: { use: (f: Handler) => void } }) => void } | undefined;
  expect(plugin).toBeDefined();
  let middleware: Handler;
  plugin![hook]({ middlewares: { use: handler => { middleware = handler; } } });
  const server = createServer((req, res) => { void middleware(req, res, () => res.end()); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port.');
    const origin = 'http://localhost:' + address.port;
    const url = origin + '/x/io/encode?format=png16&width=1&height=1&embed=0';
    const request = (requestOrigin: string) => fetch(url, { method: 'POST', headers: { Origin: requestOrigin }, body: new Uint16Array([65535, 0, 0, 65535]).buffer });
    expect((await request(origin)).headers.get('content-type')).toBe('image/png');
    expect((await request('https://example.invalid')).status).toBe(403);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
  }
});
