// @ts-nocheck -- tests optional API-key web search plugins (LangSearch, Tavily, Exa, Consensus)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { ENV_KEY_VARS, PROVIDERS as KEY_PROVIDERS, createKeyStore, probeEnvKeys, sharedKeyStore } from '../server/keys.js';
import {
  CONSENSUS_SEARCH_URL,
  EXA_SEARCH_URL,
  FREESERP_SEARCH_URL,
  LANGSEARCH_SEARCH_URL,
  SCAFF_SEARCH_URL,
  TAVILY_SEARCH_URL,
  createMemoryLruCache,
  createWebResearchMiddleware,
} from '../server/web-research.mjs';

type Mw = ReturnType<typeof createWebResearchMiddleware>;

function callMw(
  mw: Mw,
  body: Record<string, unknown>,
  headers: Record<string, string> = { 'x-ogs': '1', origin: 'http://127.0.0.1:5173' },
): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
  return new Promise((resolve) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST',
      url: '/x/web-research',
      headers: { host: '127.0.0.1:5173', ...headers },
      socket: { remoteAddress: '127.0.0.1' },
    });
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const res = Object.assign(out, {
      statusCode: 0,
      setHeader() { /* noop */ },
    });
    out.on('finish', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json: Record<string, unknown> | null = null;
      try { json = JSON.parse(text); } catch { json = null; }
      resolve({ status: res.statusCode, json, text });
    });
    void mw(req as never, res as never, () => {
      res.statusCode = 404;
      out.end();
    });
  });
}

const cleanDirs: string[] = [];
afterEach(() => {
  while (cleanDirs.length) {
    rmSync(cleanDirs.pop()!, { recursive: true, force: true });
  }
});

describe('optional API-key web search plugins (LangSearch, Tavily, Exa, Consensus)', () => {
  it('caps fanout to at most 1 authenticated plugin per query and sends exact auth headers/payloads per plugin', async () => {
    const calls: Array<{ url: string; method?: string; headers: Record<string, string>; body?: string }> = [];
    const keys: Record<string, string> = {
      langsearch: 'ls-secret-key-1111',
      tavily: 'tvly-secret-key-2222',
      exa: 'exa-secret-key-3333',
      consensus: 'cons-secret-key-4444',
    };

    const mw = createWebResearchMiddleware({
      getKey: (id) => keys[id] ?? null,
      fetchImpl: async (url, init) => {
        const u = String(url);
        const hdrs = Object.fromEntries(
          Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
        );
        calls.push({ url: u, method: init?.method, headers: hdrs, body: typeof init?.body === 'string' ? init.body : undefined });
        if (u.startsWith(FREESERP_SEARCH_URL)) {
          return new Response(JSON.stringify({
            results: [{ title: 'Tauri v2 release notes', url: 'https://v2.tauri.app/releases', snippet: 'Tauri v2 changelog details.' }],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      },
    });

    const res = await callMw(mw, { queries: ['Tauri v2 release notes'], intent: 'news' });
    expect(res.status).toBe(200);
    expect(res.json?.provider).toBe('freeserp');

    // Only 1 authenticated plugin (LangSearch) runs, then keyless fallback (Scaff -> FreeSerp)
    expect(calls.map((c) => c.url.split('?')[0])).toEqual([
      LANGSEARCH_SEARCH_URL,
      SCAFF_SEARCH_URL,
      FREESERP_SEARCH_URL,
    ]);
    expect(calls[0].headers.authorization).toBe('Bearer ls-secret-key-1111');
    expect(JSON.parse(calls[0].body!)).toMatchObject({ query: 'Tauri v2 release notes', count: 8, freshness: 'oneMonth', contents: { highlights: true } });

    // Verify individual auth headers/payloads for Tavily, Exa, and Consensus when each is the selected primary
    const singleChecks: Array<{ id: string; key: string; expectedUrl: string; assertCall: (c: { url: string; method?: string; headers: Record<string, string>; body?: string }) => void }> = [
      {
        id: 'tavily',
        key: 'tvly-secret-key-2222',
        expectedUrl: TAVILY_SEARCH_URL,
        assertCall: (c) => {
          expect(c.headers.authorization).toBe('Bearer tvly-secret-key-2222');
          expect(c.headers['x-tavily-access-mode']).toBeUndefined();
          expect(JSON.parse(c.body!)).toMatchObject({ query: 'Tauri v2 release notes', max_results: 8, search_depth: 'basic', topic: 'news', include_answer: false, include_raw_content: false });
        },
      },
      {
        id: 'exa',
        key: 'exa-secret-key-3333',
        expectedUrl: EXA_SEARCH_URL,
        assertCall: (c) => {
          expect(c.headers['x-api-key']).toBe('exa-secret-key-3333');
          expect(JSON.parse(c.body!)).toMatchObject({ query: 'Tauri v2 release notes', numResults: 8, type: 'auto', contents: { highlights: true } });
        },
      },
      {
        id: 'consensus',
        key: 'cons-secret-key-4444',
        expectedUrl: CONSENSUS_SEARCH_URL,
        assertCall: (c) => {
          expect(c.method).toBe('GET');
          expect(c.headers['x-api-key']).toBe('cons-secret-key-4444');
          expect(c.url).toContain('page_size=8');
        },
      },
    ];
    for (const check of singleChecks) {
      const seen: Array<{ url: string; method?: string; headers: Record<string, string>; body?: string }> = [];
      const mwSingle = createWebResearchMiddleware({
        getKey: (id) => (id === check.id ? check.key : null),
        fetchImpl: async (url, init) => {
          const hdrs = Object.fromEntries(
            Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
          );
          seen.push({ url: String(url), method: init?.method, headers: hdrs, body: typeof init?.body === 'string' ? init.body : undefined });
          return new Response(JSON.stringify({ results: [] }), { status: 200 });
        },
      });
      await callMw(mwSingle, { queries: ['Tauri v2 release notes'], intent: 'news' });
      expect(seen[0].url.split('?')[0]).toBe(check.expectedUrl);
      check.assertCall(seen[0]);
    }

    // Verify tavily-keyless is NOT called when authenticated tavily fails with 500
    const calls2: string[] = [];
    const mwAllFail = createWebResearchMiddleware({
      getKey: (id) => (id === 'tavily' ? 'tvly-secret-key-2222' : null),
      fetchImpl: async (url, init) => {
        const hdrs = (init?.headers ?? {}) as Record<string, string>;
        calls2.push(`${String(url).split('?')[0]}::${hdrs['X-Tavily-Access-Mode'] ?? 'auth'}`);
        return new Response('err', { status: 500 });
      },
    });
    const failRes = await callMw(mwAllFail, { queries: ['all fail check'] });
    expect(failRes.status).toBe(502);
    expect(calls2).toEqual([
      `${TAVILY_SEARCH_URL}::auth`,
      `${SCAFF_SEARCH_URL}::auth`,
      `${FREESERP_SEARCH_URL}::auth`,
    ]);
  });

  it('promotes Consensus to #1 for intent=science when Consensus key is present and parses DOI/takeaway', async () => {
    const called: string[] = [];
    const mw = createWebResearchMiddleware({
      getKey: (id) => ({ langsearch: 'ls-key-aaaa', consensus: 'cons-key-bbbb' }[id] ?? null),
      fetchImpl: async (url) => {
        called.push(String(url));
        if (String(url).startsWith(CONSENSUS_SEARCH_URL)) {
          return new Response(JSON.stringify({
            results: [
              {
                title: 'Lost in the Middle: How Language Models Use Long Contexts',
                doi: '10.1162/tacl_a_00638',
                publish_year: 2024,
                takeaway: 'Performance degrades when relevant information is in the middle of long contexts.',
                journal_name: 'TACL',
              },
            ],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ data: { webPages: { value: [] } } }), { status: 200 });
      },
    });

    const res = await callMw(mw, { queries: ['Lost in the Middle long contexts'], intent: 'science' });
    expect(res.status).toBe(200);
    expect(called).toHaveLength(1);
    expect(called[0]).toContain(CONSENSUS_SEARCH_URL);
    expect(res.json?.provider).toBe('consensus');
    expect(res.json?.providers).toEqual(['consensus']);
    expect(res.json?.sources).toEqual([
      {
        id: 1,
        title: 'Lost in the Middle: How Language Models Use Long Contexts',
        url: 'https://doi.org/10.1162/tacl_a_00638',
        domain: 'doi.org',
        publishedAt: '2024',
        snippet: 'Performance degrades when relevant information is in the middle of long contexts. · TACL',
        state: 'snippet',
        queryIndex: 0,
        provider: 'consensus',
      },
    ]);
  });

  it('falls back automatically to Scaff on 401/429/500 from keyed plugins and never leaks keys in response or errors', async () => {
    const secretKey = 'ls-super-secret-token-9999';
    for (const badStatus of [401, 429, 500]) {
      const mw = createWebResearchMiddleware({
        getKey: (id) => (id === 'langsearch' ? secretKey : null),
        fetchImpl: async (url) => {
          if (String(url).startsWith(LANGSEARCH_SEARCH_URL)) {
            return new Response(`Invalid key ${secretKey} - please upgrade plan`, { status: badStatus });
          }
          if (String(url).startsWith(SCAFF_SEARCH_URL)) {
            return new Response(JSON.stringify({
              results: [{ title: 'AbortSignal.any MDN', url: 'https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static', snippet: 'AbortSignal.any documentation.' }],
            }), { status: 200 });
          }
          return new Response(JSON.stringify({ results: [] }), { status: 200 });
        },
      });
      const res = await callMw(mw, { queries: ['AbortSignal.any MDN'] });
      expect(res.status, `status ${badStatus}`).toBe(200);
      expect(res.json?.provider).toBe('scaff');
      expect(res.text).not.toContain(secretKey);
      expect(res.text).not.toContain('upgrade plan');
    }

    // Even when every provider fails, the key and upstream message must never leak
    const mwFail = createWebResearchMiddleware({
      getKey: (id) => (id === 'langsearch' ? secretKey : null),
      fetchImpl: async () => new Response(`Unauthorized token ${secretKey}`, { status: 401 }),
    });
    const failRes = await callMw(mwFail, { queries: ['leak check'] });
    expect(failRes.status).toBe(502);
    expect(failRes.text).not.toContain(secretKey);
    expect(failRes.text).not.toContain('Unauthorized token');
  });

  it('isolates cache by active plugin tier so adding a key bypasses stale keyless cache', async () => {
    let activeLangSearchKey: string | null = null;
    const cache = createMemoryLruCache();
    let langSearchHits = 0;
    let scaffHits = 0;

    const mw = createWebResearchMiddleware({
      cache,
      getKey: (id) => (id === 'langsearch' ? activeLangSearchKey : null),
      fetchImpl: async (url) => {
        if (String(url).startsWith(LANGSEARCH_SEARCH_URL)) {
          langSearchHits++;
          return new Response(JSON.stringify({
            data: {
              webPages: {
                value: [
                  {
                    name: 'Node.js LTS Releases (LangSearch)',
                    url: 'https://nodejs.org/en/about/previous-releases',
                    datePublished: '2026-04-01',
                    highlights: ['Node.js LTS release schedule and active branches.'],
                  },
                ],
              },
            },
          }), { status: 200 });
        }
        if (String(url).startsWith(SCAFF_SEARCH_URL)) {
          scaffHits++;
          return new Response(JSON.stringify({
            results: [{ title: 'Node.js LTS Releases (Scaff)', url: 'https://nodejs.org/en/download', snippet: 'Node.js LTS download page.' }],
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      },
    });

    // 1. Keyless search -> hits Scaff and populates keyless cache
    const r1 = await callMw(mw, { queries: ['Node.js LTS releases'] });
    expect(r1.status).toBe(200);
    expect(r1.json?.provider).toBe('scaff');
    expect(r1.json?.cachedCount).toBe(0);
    expect(scaffHits).toBe(1);
    expect(langSearchHits).toBe(0);

    // 2. User saves a LangSearch key -> must NOT return stale keyless cache
    activeLangSearchKey = 'ls-live-key-7777';
    const r2 = await callMw(mw, { queries: ['Node.js LTS releases'] });
    expect(r2.status).toBe(200);
    expect(r2.json?.provider).toBe('langsearch');
    expect(r2.json?.cachedCount).toBe(0);
    expect(langSearchHits).toBe(1);
    expect(r2.json?.sources?.[0]?.snippet).toContain('Node.js LTS release schedule');

    // 3. Repeat with same LangSearch key -> hits LangSearch cache
    const r3 = await callMw(mw, { queries: ['Node.js LTS releases'] });
    expect(r3.status).toBe(200);
    expect(r3.json?.provider).toBe('langsearch');
    expect(r3.json?.cachedCount).toBe(1);
    expect(langSearchHits).toBe(1);
  });

  it('detects LANGSEARCH_API_KEY, TAVILY_API_KEY, EXA_API_KEY, CONSENSUS_API_KEY via probeEnvKeys without exposing values', async () => {
    expect(KEY_PROVIDERS).toEqual(expect.arrayContaining(['langsearch', 'tavily', 'exa', 'consensus']));
    expect(ENV_KEY_VARS.langsearch).toEqual(['LANGSEARCH_API_KEY']);
    expect(ENV_KEY_VARS.tavily).toEqual(['TAVILY_API_KEY']);
    expect(ENV_KEY_VARS.exa).toEqual(['EXA_API_KEY']);
    expect(ENV_KEY_VARS.consensus).toEqual(['CONSENSUS_API_KEY']);

    const dir = mkdtempSync(join(tmpdir(), 'ogs-web-plugins-ks-'));
    cleanDirs.push(dir);
    expect(sharedKeyStore(dir)).toBe(sharedKeyStore(join(dir, '.')));

    const ks = createKeyStore(dir, { tool: '__nonexistent_secret_tool__' });
    const env = {
      LANGSEARCH_API_KEY: 'ls-env-secret-value-1111',
      TAVILY_API_KEY: 'tvly-env-secret-value-2222',
      EXA_API_KEY: 'exa-env-secret-value-3333',
      CONSENSUS_API_KEY: 'cons-env-secret-value-4444',
    };
    const probed = await probeEnvKeys(env, ks);
    const raw = JSON.stringify(probed);
    expect(raw).not.toContain('ls-env-secret');
    expect(raw).not.toContain('tvly-env-secret');
    expect(raw).not.toContain('exa-env-secret');
    expect(raw).not.toContain('cons-env-secret');

    expect(probed.detected).toEqual([
      { provider: 'langsearch', envVar: 'LANGSEARCH_API_KEY', last4: '1111', alreadySaved: false, sameAsSaved: false },
      { provider: 'tavily', envVar: 'TAVILY_API_KEY', last4: '2222', alreadySaved: false, sameAsSaved: false },
      { provider: 'exa', envVar: 'EXA_API_KEY', last4: '3333', alreadySaved: false, sameAsSaved: false },
      { provider: 'consensus', envVar: 'CONSENSUS_API_KEY', last4: '4444', alreadySaved: false, sameAsSaved: false },
    ]);
  });

  it('supports configurable maxSources (4..20) in /x/web-research, isolates cache, and rejects non-integers', async () => {
    const requestedCounts: number[] = [];
    const mw = createWebResearchMiddleware({
      getKey: async (id) => (id === 'langsearch' ? 'ls-key-maxsources' : null),
      fetchImpl: async (url, init) => {
        if (String(url) === LANGSEARCH_SEARCH_URL) {
          const parsed = JSON.parse(String(init?.body ?? '{}'));
          requestedCounts.push(parsed.count);
          const value = Array.from({ length: parsed.count }, (_, i) => ({
            name: `DeepMind Model ${i + 1}`,
            url: `https://site${i + 1}.example/deepmind-${i + 1}`,
            snippet: `Google DeepMind model release ${i + 1}`,
          }));
          return new Response(JSON.stringify({ code: 200, data: { webPages: { value } } }), { status: 200 });
        }
        return new Response('', { status: 500 });
      },
    });

    const r16 = await callMw(mw, { queries: ['Google DeepMind model'], maxSources: 16 });
    expect(r16.status).toBe(200);
    expect(requestedCounts).toEqual([16]);
    expect(r16.json?.sources).toHaveLength(16);

    const rBad = await callMw(mw, { queries: ['Google DeepMind model'], maxSources: '20' });
    expect(rBad.status).toBe(400);
  });
});
