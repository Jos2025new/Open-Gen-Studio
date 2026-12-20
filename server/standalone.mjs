// Standalone production server for desktop builds (Tauri) and local self-hosted runs without Vite.
// Mounts the exact same middlewares as vite.config.ts and serves the built dist/ bundle on 127.0.0.1.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localColorIo } from './color-io.mjs';
import { localStore } from './local-store.js';
import { brandExport } from './brand-export.js';
import { HOST_NOT_ALLOWED, TOO_MANY_REDIRECTS, mediaUrlAllowed, nextHop } from '../src/lib/mediaHosts.ts';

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

const PROXY_PREFIXES = [
  ['/x/atlas-static', 'https://static.atlascloud.ai'],
  ['/x/fal-web', 'https://fal.ai'],
];

async function mediaRelayMiddleware(req, res, next) {
  const reqUrl = req.url;
  if (!reqUrl?.startsWith('/x/media?')) return next();
  const target = new URL(reqUrl, 'http://local').searchParams.get('url') ?? '';
  let url;
  try { url = new URL(target); } catch { res.statusCode = 400; return res.end('bad url'); }
  if (!mediaUrlAllowed(url)) { res.statusCode = 403; return res.end(HOST_NOT_ALLOWED); }

  const signal = AbortSignal.timeout(30_000);
  let upstream = await fetch(url, { redirect: 'manual', signal }).catch(() => null);
  for (let hop = 1; upstream && upstream.status >= 300 && upstream.status < 400 && upstream.headers.get('location'); hop++) {
    const step = nextHop(url, upstream.headers.get('location'), hop);
    if ('tooMany' in step) { res.statusCode = 508; return res.end(TOO_MANY_REDIRECTS); }
    if ('refused' in step) { res.statusCode = 403; return res.end(`${HOST_NOT_ALLOWED}: ${step.refused}`); }
    url = step.url;
    upstream = await fetch(url, { redirect: 'manual', signal }).catch(() => null);
  }
  if (!upstream?.ok || !upstream.body) {
    res.statusCode = upstream?.status ?? 502;
    return res.end('upstream failed');
  }
  const type = upstream.headers.get('content-type') ?? '';
  res.setHeader('Content-Type', /^(image|video|audio|model)\/|^application\/(octet-stream|zip)\b/i.test(type) ? type : 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  try { res.end(new Uint8Array(await upstream.arrayBuffer())); }
  catch { res.statusCode = 504; res.end('media download timed out'); }
}

async function staticProxyMiddleware(req, res, next) {
  const reqUrl = req.url ?? '';
  const match = PROXY_PREFIXES.find(([prefix]) => reqUrl.startsWith(`${prefix}/`) || reqUrl === prefix);
  if (!match) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end('method not allowed'); }
  const [prefix, targetOrigin] = match;
  const suffix = reqUrl.slice(prefix.length) || '/';
  const upstream = await fetch(`${targetOrigin}${suffix}`, { method: req.method, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!upstream) { res.statusCode = 502; return res.end('upstream failed'); }
  res.statusCode = upstream.status;
  const ct = upstream.headers.get('content-type');
  if (ct) res.setHeader('Content-Type', ct);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return res.end();
  try { res.end(new Uint8Array(await upstream.arrayBuffer())); }
  catch { res.statusCode = 504; res.end('upstream timed out'); }
}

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
