// Standalone production server for desktop builds (Tauri) and local self-hosted runs without Vite.
// Mounts the exact same middlewares as vite.config.ts and serves the built dist/ bundle on 127.0.0.1.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localColorIo } from './color-io.mjs';
import { localStore } from './local-store.js';
import { brandExport } from './brand-export.js';
import { mediaRelayMiddleware, staticProxyMiddleware } from './media-relay.mjs';
import { webResearchPlugin } from './web-research.mjs';
import { markHostReady } from './host-diag.mjs';

const BOOT_START = Date.now();

const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)));
const ROOT = resolve(process.env.OGS_ROOT || join(HERE, '..'));
const DIST_DIR = resolve(process.env.OGS_DIST_DIR || join(ROOT, 'dist'));
const DATA_DIR = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : undefined;
const PORT = Number(process.env.OGS_PORT || 0);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.icc': 'application/vnd.iccprofile',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end('Method Not Allowed'); }
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let target = resolve(DIST_DIR, rel);
  if (target !== DIST_DIR && !target.startsWith(`${DIST_DIR}${sep}`)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }
  if (!existsSync(target) || statSync(target).isDirectory()) {
    if (extname(rel)) { res.statusCode = 404; return res.end('Not Found'); }
    target = join(DIST_DIR, 'index.html');
  }
  if (!existsSync(target)) { res.statusCode = 404; return res.end('Not Found'); }
  const ext = extname(target).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.method === 'HEAD') return res.end();
  createReadStream(target).pipe(res);
}

export function startStandaloneServer({ root = ROOT, distDir = DIST_DIR, dataDir = DATA_DIR, port = PORT } = {}) {
  const middlewares = [mediaRelayMiddleware, staticProxyMiddleware];
  const fakeViteServer = { middlewares: { use: (fn) => middlewares.push(fn) } };

  // Ensure server/color-io.mjs resolves public/icc relative to root when bundled.
  if (process.cwd() !== root && existsSync(root)) process.chdir(root);

  localColorIo.configurePreviewServer(fakeViteServer);
  webResearchPlugin({ dataDir: resolve(root, dataDir ?? 'data') }).configurePreviewServer(fakeViteServer);
  localStore(root, dataDir).configurePreviewServer(fakeViteServer);
  brandExport(dataDir).configurePreviewServer(fakeViteServer);

  const server = createServer((req, res) => {
    let idx = 0;
    const next = (err) => {
      if (err) {
        if (!res.headersSent) { res.statusCode = 500; res.end(String(err?.message ?? err)); }
        return;
      }
      const fn = middlewares[idx++];
      if (!fn) return serveStatic(req, res);
      try {
        const ret = fn(req, res, next);
        if (ret && typeof ret.catch === 'function') ret.catch(next);
      } catch (e) {
        next(e);
      }
    };
    next();
  });

  return new Promise((resolveStart, rejectStart) => {
    server.once('error', rejectStart);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      markHostReady(Date.now() - BOOT_START);
      resolveStart({ server, port: boundPort, url: `http://127.0.0.1:${boundPort}`, distDir });
    });
  });
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  startStandaloneServer()
    .then(({ server, url }) => {
      process.stdout.write(`OGS_READY ${url}\n`);
      const shutdown = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
      process.on('SIGTERM', shutdown);
      process.on('SIGINT', shutdown);
      if (process.env.OGS_EXIT_ON_STDIN_CLOSE === '1') {
        process.stdin.resume();
        process.stdin.once('end', shutdown);
        process.stdin.once('close', shutdown);
      }
    })
    .catch((err) => {
      process.stderr.write(`OGS_ERROR ${err?.stack ?? err}\n`);
      process.exit(1);
    });
}
