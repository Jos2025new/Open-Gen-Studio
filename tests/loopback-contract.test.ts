import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localStore } from '../server/local-store.js';
import { mediaRelayMiddleware } from '../server/media-relay.mjs';
import { POLICY_HASH } from '../server/host-diag.mjs';
import { KEYED_HOSTS } from '../src/lib/providerFetch';
import { KEYED_HOSTS as SERVER_KEYED_HOSTS } from '../server/provider-proxy.js';

interface ContractCase {
  name: string;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  expectStatus: number;
  expectJson?: {
    hasPolicyHash?: boolean;
    requiredFlags?: string[];
    hasUptimeMs?: boolean;
    hasCounters?: string[];
    hasRecentEventsArray?: boolean;
    hasProvidersMap?: boolean;
    mask?: string;
    mustNotContain?: string;
  };
}

const contract = JSON.parse(
  readFileSync(join(process.cwd(), 'tests', 'contract', 'loopback.json'), 'utf8'),
) as { version: number; cases: ContractCase[] };

describe('Node ↔ Rust shared loopback contract', () => {
  let dir = '';
  let server: ReturnType<typeof createServer>;
  let baseUrl = '';

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'ogs-loopback-contract-'));
    const middlewares: Array<(req: unknown, res: unknown, next: () => void) => unknown> = [
      mediaRelayMiddleware as unknown as (req: unknown, res: unknown, next: () => void) => unknown,
    ];
    const plugin = localStore(dir, dir) as unknown as {
      configureServer: (s: { middlewares: { use: (fn: (req: unknown, res: unknown, next: () => void) => unknown) => void } }) => void;
    };
    plugin.configureServer({
      middlewares: { use: (fn) => middlewares.push(fn) },
    });
    server = createServer((req, res) => {
      const r = res as unknown as { statusCode: number; headersSent?: boolean; end: (chunk?: string) => void };
      let idx = 0;
      const next = () => {
        const fn = middlewares[idx++];
        if (!fn) { r.statusCode = 404; r.end('not found'); return; }
        Promise.resolve(fn(req, res, next)).catch((err) => {
          if (!r.headersSent) { r.statusCode = 500; r.end(String(err)); }
        });
      };
      next();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('keeps client and server KEYED_HOSTS identical via shared/host-policy.json', () => {
    expect(KEYED_HOSTS).toEqual(SERVER_KEYED_HOSTS);
    expect(POLICY_HASH).toMatch(/^[a-f0-9]{12}$/);
  });

  for (const tc of contract.cases) {
    it(tc.name, async () => {
      const res = await fetch(`${baseUrl}${tc.path}`, {
        method: tc.method,
        headers: tc.headers,
        body: tc.body !== undefined ? JSON.stringify(tc.body) : undefined,
      });
      expect(res.status).toBe(tc.expectStatus);
      if (!tc.expectJson) return;
      const text = await res.text();
      if (tc.expectJson.mustNotContain) {
        expect(text).not.toContain(tc.expectJson.mustNotContain);
      }
      const data = JSON.parse(text) as Record<string, unknown>;
      if (tc.expectJson.hasPolicyHash) {
        expect(data.policyHash).toBe(POLICY_HASH);
      }
      if (tc.expectJson.requiredFlags) {
        const flags = data.flags as Record<string, boolean>;
        for (const f of tc.expectJson.requiredFlags) expect(flags[f]).toBe(true);
      }
      if (tc.expectJson.hasUptimeMs) {
        expect(typeof data.uptimeMs).toBe('number');
        expect(data.uptimeMs as number).toBeGreaterThanOrEqual(0);
      }
      if (tc.expectJson.hasCounters) {
        const c = data.counters as Record<string, number>;
        for (const k of tc.expectJson.hasCounters) expect(typeof c[k]).toBe('number');
      }
      if (tc.expectJson.hasRecentEventsArray) {
        expect(Array.isArray(data.recentEvents)).toBe(true);
      }
      if (tc.expectJson.hasProvidersMap) {
        expect(typeof data.providers).toBe('object');
        expect(data.providers).not.toBeNull();
      }
      if (tc.expectJson.mask) {
        expect(data.mask).toBe(tc.expectJson.mask);
      }
    });
  }
});
