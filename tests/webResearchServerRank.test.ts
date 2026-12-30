// @ts-nocheck -- tests relevance ranking, domain cap order, generic homepages, mixed provenance & global deadline
import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  FREESERP_SEARCH_URL,
  SCAFF_SEARCH_URL,
  createMemoryLruCache,
  createWebResearchMiddleware,
  hasLexicalRelevance,
  postProcessSources,
} from '../server/web-research.mjs';

type Mw = ReturnType<typeof createWebResearchMiddleware>;

function callMw(
  mw: Mw,
  {
    method = 'POST',
    url = '/x/web-research',
    headers = {} as Record<string, string>,
    body = '',
    remoteAddress = '127.0.0.1',
  }: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: string;
    remoteAddress?: string;
  } = {},
): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
  return new Promise((resolve) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), {
      method,
      url,
      headers: { host: '127.0.0.1:5173', ...headers },
      socket: { remoteAddress },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(Buffer.from(c)));
    const res = Object.assign(out, {
      statusCode: 200,
      headers: {} as Record<string, string>,
      writeHead(code: number, hdrs?: Record<string, string>) {
        res.statusCode = code;
        if (hdrs) Object.assign(res.headers, hdrs);
        return res;
      },
      setHeader(k: string, v: string) { res.headers[k.toLowerCase()] = v; },
      end(data?: string | Buffer) {
        if (data) chunks.push(Buffer.from(data));
        const text = Buffer.concat(chunks).toString('utf8');
        let json: Record<string, unknown> | null = null;
        try { json = JSON.parse(text); } catch { /* plain text */ }
        resolve({ status: res.statusCode, json, text });
        return res;
      },
    });
    mw(req, res, () => resolve({ status: 404, json: null, text: '' }));
  });
}

describe('relevance ranking, domain cap order, generic homepages, mixed provenance & global deadline', () => {
  it('accepts 1 unique highly relevant source without fallback, and triggers fallback on 2 irrelevant sources', async () => {
    expect(hasLexicalRelevance('tauri rust ipc', [
      { title: 'Tauri Rust IPC Architecture', url: 'https://v2.tauri.app/ipc', snippet: 'How Tauri IPC works in Rust' },
    ])).toBe(true);

    expect(hasLexicalRelevance('tauri rust ipc', [
      { title: 'Cooking pasta', url: 'https://food.example/1', snippet: 'Boil water and salt' },
      { title: 'Gardening tips', url: 'https://garden.example/2', snippet: 'Water plants weekly' },
    ])).toBe(false);

    const calls1: string[] = [];
    const mw1 = createWebResearchMiddleware({
      fetchImpl: async (url) => {
        calls1.push(String(url));
        return new Response(JSON.stringify({
          results: [{ title: 'Tauri Rust IPC Guide', url: 'https://v2.tauri.app/ipc', snippet: 'IPC in Tauri Rust' }],
        }), { status: 200 });
      },
    });
    const r1 = await callMw(mw1, {
      headers: { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ queries: ['tauri rust ipc'] }),
    });
    expect(r1.status).toBe(200);
    expect(r1.json?.provider).toBe('scaff');
    expect(r1.json?.warning).toBeUndefined();
    expect(calls1).toHaveLength(1);

    const calls2: string[] = [];
    const mw2 = createWebResearchMiddleware({
      fetchImpl: async (url) => {
        const u = String(url);
        calls2.push(u);
        if (u.startsWith(SCAFF_SEARCH_URL)) {
          return new Response(JSON.stringify({
            results: [
              { title: 'Unrelated Alpha', url: 'https://spam.example/1', snippet: 'Cooking recipes' },
              { title: 'Unrelated Beta', url: 'https://spam.example/2', snippet: 'Travel blog' },
            ],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          results: [
            { title: 'Tauri Rust IPC Reference', url: 'https://v2.tauri.app/ipc', snippet: 'Rust IPC commands' },
            { title: 'Tauri Rust IPC Examples', url: 'https://github.com/tauri-apps/tauri', snippet: 'Tauri Rust IPC code' },
          ],
        }), { status: 200 });
      },
    });
    const r2 = await callMw(mw2, {
      headers: { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ queries: ['tauri rust ipc'] }),
    });
    expect(r2.status).toBe(200);
    expect(r2.json?.provider).toBe('freeserp');
    expect(r2.json?.warning).toBeUndefined();
    expect(calls2).toHaveLength(2);
  });

  it('returns the highest-scoring best-effort candidate with low_relevance warning when no provider passes threshold', async () => {
    const mw = createWebResearchMiddleware({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.startsWith(SCAFF_SEARCH_URL)) {
          return new Response(JSON.stringify({
            results: [
              { title: 'Completely Offtopic', url: 'https://noise.example/1', snippet: 'Nothing matches' },
              { title: 'More Offtopic', url: 'https://noise.example/2', snippet: 'Still nothing' },
            ],
          }), { status: 200 });
        }
        if (u.startsWith(FREESERP_SEARCH_URL)) {
          return new Response(JSON.stringify({
            results: [
              { title: 'Quantum Overview', url: 'https://docs.example.org/quantum', snippet: 'Quantum physics intro' },
              { title: 'Other Page', url: 'https://other.example/2', snippet: 'No match' },
            ],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({
          results: [
            { title: 'Random Tavily', url: 'https://random.example/1', snippet: 'Zero overlap' },
          ],
        }), { status: 200 });
      },
    });

    const res = await callMw(mw, {
      headers: { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ queries: ['quantum entanglement bell'] }),
    });
    expect(res.status).toBe(200);
    expect(res.json?.provider).toBe('freeserp');
    expect(res.json?.warning).toContain('low_relevance');
    expect((res.json?.sources as Array<{ title: string }>)[0].title).toBe('Quantum Overview');
  });

  it('ranks before maxPerDomain, keeps highest-scoring duplicate, and blocks search.google.com homepages', () => {
    const processed = postProcessSources([
      { title: 'Google Search Portal', url: 'https://search.google.com/', snippet: 'WebGPU docs guide', provider: 'scaff' },
      { title: 'Google UK Search', url: 'https://search.google.co.uk/search', snippet: 'WebGPU docs guide', provider: 'scaff' },
      { title: 'Random 1', url: 'https://docs.example.org/r1', snippet: 'Unrelated text', provider: 'scaff' },
      { title: 'Random 2', url: 'https://docs.example.org/r2', snippet: 'Unrelated text', provider: 'scaff' },
      { title: 'WebGPU Compute Shaders', url: 'https://docs.example.org/webgpu', snippet: 'WebGPU shaders tutorial', provider: 'scaff' },
      { title: 'Home', url: 'https://gpu.dev/guide?utm_source=a', snippet: 'Welcome page', provider: 'scaff' },
      { title: 'WebGPU Guide Shaders', url: 'https://www.gpu.dev/guide/', snippet: 'Complete WebGPU shaders reference', provider: 'freeserp' },
    ], { maxPerDomain: 2, maxSources: 8, queries: ['WebGPU shaders'] });

    expect(processed.some((s) => s.domain.startsWith('search.google'))).toBe(false);
    expect(processed[0].url).toBe('https://docs.example.org/webgpu');
    expect(processed[1].url).toBe('https://www.gpu.dev/guide/');
    expect(processed[1].title).toBe('WebGPU Guide Shaders');
    expect(processed[1].provider).toBe('freeserp');
    expect(processed).toHaveLength(2);
  });

  it('preserves per-source provider and providers[] for mixed responses (Scaff + FreeSerp) including from cache', async () => {
    const cache = createMemoryLruCache();
    let hits = 0;
    const mw = createWebResearchMiddleware({
      cache,
      fetchImpl: async (url) => {
        hits++;
        const u = String(url);
        if (u.startsWith(SCAFF_SEARCH_URL) && u.includes('alpha')) {
          return new Response(JSON.stringify({
            results: [{ title: 'Alpha Engine Docs', url: 'https://alpha.example/docs', snippet: 'Alpha engine reference' }],
          }), { status: 200 });
        }
        if (u.startsWith(SCAFF_SEARCH_URL) && u.includes('beta')) {
          return new Response('rate limited', { status: 429 });
        }
        if (u.startsWith(FREESERP_SEARCH_URL) && u.includes('beta')) {
          return new Response(JSON.stringify({
            results: [{ title: 'Beta Runtime Guide', url: 'https://beta.example/guide', snippet: 'Beta runtime guide' }],
          }), { status: 200 });
        }
        return new Response('', { status: 500 });
      },
    });

    const headers = { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' };
    const r1 = await callMw(mw, {
      headers,
      body: JSON.stringify({ queries: ['alpha engine', 'beta runtime'] }),
    });
    expect(r1.status).toBe(200);
    expect(r1.json?.provider).toBe('scaff');
    expect(r1.json?.providers).toEqual(['scaff', 'freeserp']);
    const s1 = r1.json?.sources as Array<{ domain: string; provider: string }>;
    expect(s1.find((s) => s.domain === 'alpha.example')?.provider).toBe('scaff');
    expect(s1.find((s) => s.domain === 'beta.example')?.provider).toBe('freeserp');

    const hitsAfterFirst = hits;
    const r2 = await callMw(mw, {
      headers,
      body: JSON.stringify({ queries: ['alpha engine', 'beta runtime'] }),
    });
    expect(r2.status).toBe(200);
    expect(r2.json?.cachedCount).toBe(2);
    expect(hits).toBe(hitsAfterFirst);
    expect(r2.json?.provider).toBe('scaff');
    expect(r2.json?.providers).toEqual(['scaff', 'freeserp']);
    const s2 = r2.json?.sources as Array<{ domain: string; provider: string }>;
    expect(s2.find((s) => s.domain === 'alpha.example')?.provider).toBe('scaff');
    expect(s2.find((s) => s.domain === 'beta.example')?.provider).toBe('freeserp');
  });

  it('enforces global deadlineMs: skips next fetch, keeps partial sources with warning, and still serves cache', async () => {
    let clock = 10_000;
    const cache = createMemoryLruCache({ now: () => clock });
    const calledUrls: string[] = [];
    const mw = createWebResearchMiddleware({
      now: () => clock,
      cache,
      deadlineMs: 500,
      fetchImpl: async (url) => {
        calledUrls.push(String(url));
        clock += 600;
        return new Response(JSON.stringify({
          results: [{ title: 'First Query Partial', url: 'https://first.example/doc', snippet: 'First query partial result' }],
        }), { status: 200 });
      },
    });

    const headers = { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' };
    const r1 = await callMw(mw, {
      headers,
      body: JSON.stringify({ queries: ['first query', 'second query'] }),
    });
    expect(r1.status).toBe(200);
    expect(calledUrls).toHaveLength(1);
    expect((r1.json?.sources as Array<{ title: string }>)).toHaveLength(1);
    expect(r1.json?.warning).toContain('tiempo límite global');

    const mwZero = createWebResearchMiddleware({
      now: () => clock,
      cache,
      deadlineMs: 0,
      fetchImpl: async () => {
        throw new Error('Should not fetch when served from cache or deadline expired');
      },
    });
    const rCached = await callMw(mwZero, {
      headers,
      body: JSON.stringify({ queries: ['first query'] }),
    });
    expect(rCached.status).toBe(200);
    expect(rCached.json?.cachedCount).toBe(1);
    expect((rCached.json?.sources as Array<{ title: string }>)).toHaveLength(1);
  });
});
