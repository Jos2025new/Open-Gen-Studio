import { defineConfig, type Plugin } from 'vitest/config';
import { localColorIo } from './server/color-io.mjs';
import { localStore } from './server/local-store.js';
import { brandExport } from './server/brand-export.js';
import { mediaRelayMiddleware, staticProxyMiddleware } from './server/media-relay.mjs';
import { webResearchPlugin } from './server/web-research.mjs';
import react from '@vitejs/plugin-react';

// Relays CORS-less provider schemas (/x/atlas-static, /x/fal-web) and media (/x/media) with
// redirect allow-listing, size limits, nosniff, and sandbox CSP (shared with server/standalone.mjs).
function mediaRelay(): Plugin {
  return {
    name: 'media-relay',
    configureServer: (s) => {
      s.middlewares.use(mediaRelayMiddleware);
      s.middlewares.use(staticProxyMiddleware);
    },
    configurePreviewServer: (s) => {
      s.middlewares.use(mediaRelayMiddleware);
      s.middlewares.use(staticProxyMiddleware);
    },
  };
}

export default defineConfig({
  // localStore: disk copy of state and media in ./data (dev/preview only; the app has no backend).
  plugins: [react(), mediaRelay(), localColorIo, webResearchPlugin({ dataDir: process.env.DATA_DIR || 'data' }), localStore(undefined, process.env.DATA_DIR), brandExport(process.env.DATA_DIR)],
  // data/ (state with the API keys, media, backups) lives in the project folder: never serve it as a static file.
  // Vite's own defaults are kept (the list replaces them).
  server: { port: 5173, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/data.bak-*/**', '**/external-cli.json*'] } },
  preview: { port: 4173 },
  test: {
    // 20 s, not the 5 s default: on a busy machine the first test of a file pays for loading its modules and went
    // past 5 s (false failures). Tests that simulate time run on fake clocks, so this budget only covers real CPU work.
    testTimeout: 20_000,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['tests/setup-writer-lock.ts'],
  },
});
