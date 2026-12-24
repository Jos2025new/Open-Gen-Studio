import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAX_STATIC_PROXY_BYTES,
  mediaRelayMiddleware,
  readBodyWithLimit,
  staticProxyMiddleware,
} from '../server/media-relay.mjs';

function makeRes() {
  const headers = new Map<string, string>();
  let body: string | Uint8Array | undefined;
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    end(chunk?: string | Uint8Array) {
      body = chunk;
    },
  };
  return { res, headers, getBody: () => body };
}

function invoke(
  mw: typeof mediaRelayMiddleware,
  req: { url: string; method: string },
  res: ReturnType<typeof makeRes>['res'],
) {
  return (mw as unknown as (r: unknown, s: unknown, n: () => void) => Promise<void>)(req, res, () => undefined);
}

describe('media-relay & static-proxy security regressions (Bloque 1)', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('SEC-1: staticProxyMiddleware enforces sandbox CSP, nosniff, and downgrades HTML/SVG Content-Type', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response('<html><script>alert(1)</script></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    ) as unknown as typeof fetch;

    const { res, headers } = makeRes();
    await invoke(staticProxyMiddleware, { url: '/x/fal-web/evil.html', method: 'GET' }, res);

    expect(res.statusCode).toBe(200);
    expect(headers.get('content-security-policy')).toBe('sandbox');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('content-type')).toBe('application/octet-stream');
  });

  it('SEC-1: staticProxyMiddleware preserves application/json with sandbox CSP and nosniff', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }),
    ) as unknown as typeof fetch;

    const { res, headers } = makeRes();
    await invoke(staticProxyMiddleware, { url: '/x/atlas-static/schema.json', method: 'GET' }, res);

    expect(res.statusCode).toBe(200);
    expect(headers.get('content-type')).toContain('application/json');
    expect(headers.get('content-security-policy')).toBe('sandbox');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('SEC-2: staticProxyMiddleware blocks cross-origin / loopback redirects (SSRF)', async () => {
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.redirect).toBe('manual');
      return new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:5173/x/store/keys' },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { res } = makeRes();
    await invoke(staticProxyMiddleware, { url: '/x/fal-web/redirect', method: 'GET' }, res);

    expect(res.statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('SEC-2: staticProxyMiddleware rejects protocol-relative host override in suffix', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { res } = makeRes();
    await invoke(staticProxyMiddleware, { url: '/x/fal-web//127.0.0.1/x/store/keys', method: 'GET' }, res);

    expect(res.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('SEC-5: mediaRelayMiddleware rejects non-GET/HEAD methods with 405', async () => {
    const { res } = makeRes();
    await invoke(
      mediaRelayMiddleware,
      { url: '/x/media?url=https%3A%2F%2Fcdn.example.com%2Fa.png', method: 'POST' },
      res,
    );
    expect(res.statusCode).toBe(405);
  });

  it('SEC-5: mediaRelayMiddleware does not send image/png Content-Type on 504 timeout', async () => {
    const failingStream = new ReadableStream<Uint8Array>({
      pull() {
        return Promise.reject(new Error('timeout'));
      },
    });
    globalThis.fetch = vi.fn(async () =>
      new Response(failingStream, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    ) as unknown as typeof fetch;

    const { res, headers } = makeRes();
    await invoke(
      mediaRelayMiddleware,
      { url: '/x/media?url=https%3A%2F%2Fstatic.atlascloud.ai%2Ffiles%2Ftest.png', method: 'GET' },
      res,
    );
    expect(res.statusCode).toBe(504);
    expect(headers.get('content-type')).toBe('text/plain; charset=utf-8');
  });

  it('SEC-5: readBodyWithLimit rejects oversized streamed payloads without buffering unbounded bytes', async () => {
    const chunk = new Uint8Array(64);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const out = await readBodyWithLimit(new Response(stream), 100);
    expect('tooLarge' in out).toBe(true);
    expect(MAX_STATIC_PROXY_BYTES).toBeGreaterThan(0);
  });

  it('SEC-4: tauri.conf.json configures a non-null CSP', () => {
    const raw = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf8'));
    expect(typeof raw.app.security.csp).toBe('string');
    expect(raw.app.security.csp).toContain("object-src 'none'");
    expect(raw.app.security.csp).toContain('http://127.0.0.1:*');
  });
});
