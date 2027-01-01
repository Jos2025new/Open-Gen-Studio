// Prepares Tauri v2 sidecar (Node 22 binary), icons (from public/favicon.svg), and minimal server runtime (dist + server + sharp).
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TAURI_DIR = join(ROOT, 'src-tauri');
const ICONS_DIR = join(TAURI_DIR, 'icons');
const BIN_DIR = join(TAURI_DIR, 'binaries');
const RUNTIME_DIR = join(TAURI_DIR, 'runtime');
const NODE_MODULES = join(ROOT, 'node_modules');

function detectTargetTriple() {
  if (process.env.TAURI_TARGET_TRIPLE) return process.env.TAURI_TARGET_TRIPLE.trim();
  const out = execFileSync('rustc', ['-vV'], { encoding: 'utf8' });
  const m = /^host:\s*(\S+)/m.exec(out);
  if (!m) throw new Error('Could not detect rustc host target triple');
  return m[1];
}

function pngToIco(pngBuffer, width = 256, height = 256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // 1 image
  const entry = Buffer.alloc(16);
  entry.writeUInt8(width >= 256 ? 0 : width, 0);
  entry.writeUInt8(height >= 256 ? 0 : height, 1);
  entry.writeUInt8(0, 2); // palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12); // offset
  return Buffer.concat([header, entry, pngBuffer]);
}

async function generateIcons() {
  mkdirSync(ICONS_DIR, { recursive: true });
  const svg = readFileSync(join(ROOT, 'public', 'favicon.svg'));
  const sizes = [
    ['32x32.png', 32],
    ['128x128.png', 128],
    ['128x128@2x.png', 256],
    ['icon.png', 512],
  ];
  let png256 = null;
  for (const [name, size] of sizes) {
    const buf = await sharp(svg, { density: 512 }).resize(size, size).png().toBuffer();
    writeFileSync(join(ICONS_DIR, name), buf);
    if (size === 256) png256 = buf;
  }
  writeFileSync(join(ICONS_DIR, 'icon.ico'), pngToIco(png256, 256, 256));
}

function prepareSidecar(triple) {
  mkdirSync(BIN_DIR, { recursive: true });
  const ext = triple.includes('windows') ? '.exe' : '';
  const dest = join(BIN_DIR, `ogs-node-${triple}${ext}`);
  copyFileSync(process.execPath, dest);
  if (!ext) chmodSync(dest, 0o755);
  return dest;
}

function matchesTargetImgPkg(dep, triple) {
  if (!dep.startsWith('@img/sharp-')) return true;
  if (triple.includes('windows')) return dep.includes('win32');
  if (triple.includes('linux')) return dep.includes('linux-') && !dep.includes('linuxmusl');
  if (triple.includes('darwin')) return dep.includes('darwin');
  return true;
}

function collectRuntimeDeps(rootPkgName, triple, visited = new Set()) {
  if (visited.has(rootPkgName)) return visited;
  if (!matchesTargetImgPkg(rootPkgName, triple)) return visited;
  const pkgDir = join(NODE_MODULES, rootPkgName);
  const pkgJsonPath = join(pkgDir, 'package.json');
  if (!existsSync(pkgJsonPath)) return visited;
  visited.add(rootPkgName);
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const deps = { ...(pkg.dependencies || {}), ...(pkg.optionalDependencies || {}) };
  for (const dep of Object.keys(deps)) collectRuntimeDeps(dep, triple, visited);
  return visited;
}

function prepareRuntime(triple) {
  const distSrc = join(ROOT, 'dist');
  if (!existsSync(distSrc)) throw new Error('dist/ not found — run `npm run build` first');
  rmSync(RUNTIME_DIR, { recursive: true, force: true });
  mkdirSync(RUNTIME_DIR, { recursive: true });

  cpSync(distSrc, join(RUNTIME_DIR, 'dist'), { recursive: true });
  cpSync(join(ROOT, 'server'), join(RUNTIME_DIR, 'server'), { recursive: true });
  cpSync(join(ROOT, 'shared'), join(RUNTIME_DIR, 'shared'), { recursive: true });
  cpSync(join(ROOT, 'public', 'icc'), join(RUNTIME_DIR, 'public', 'icc'), { recursive: true });
  mkdirSync(join(RUNTIME_DIR, 'src', 'lib'), { recursive: true });
  copyFileSync(join(ROOT, 'src', 'lib', 'mediaHosts.ts'), join(RUNTIME_DIR, 'src', 'lib', 'mediaHosts.ts'));
  writeFileSync(join(RUNTIME_DIR, 'package.json'), JSON.stringify({ name: 'ogs-runtime', private: true, type: 'module' }, null, 2) + '\n');

  const deps = new Set();
  for (const rootPkg of ['sharp', 'fflate']) collectRuntimeDeps(rootPkg, triple, deps);
  for (const dep of deps) {
    const src = join(NODE_MODULES, dep);
    const dst = join(RUNTIME_DIR, 'node_modules', dep);
    mkdirSync(resolve(dst, '..'), { recursive: true });
    cpSync(src, dst, { recursive: true });
  }
  return deps.size;
}

async function smokeTestRuntime(nodeBin) {
  const dataDir = mkdtempSync(join(tmpdir(), 'ogs-runtime-smoke-'));
  const entry = join(RUNTIME_DIR, 'server', 'standalone.mjs');
  const dist = join(RUNTIME_DIR, 'dist');
  const child = spawn(nodeBin, [entry], {
    cwd: RUNTIME_DIR,
    env: { ...process.env, OGS_ROOT: RUNTIME_DIR, OGS_DIST_DIR: dist, DATA_DIR: dataDir, OGS_PORT: '0', OGS_EXIT_ON_STDIN_CLOSE: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += String(d); });
  try {
    const url = await new Promise((resolveReady, rejectReady) => {
      const timer = setTimeout(() => rejectReady(new Error(`Runtime smoke timed out. stderr:\n${stderr}`)), 10_000);
      let buf = '';
      child.stdout.on('data', (chunk) => {
        buf += String(chunk);
        const line = buf.split('\n').find((l) => l.startsWith('OGS_READY '));
        if (line) { clearTimeout(timer); resolveReady(line.slice('OGS_READY '.length).trim()); }
      });
      child.once('exit', (code) => { clearTimeout(timer); rejectReady(new Error(`Runtime exited (${code}) before OGS_READY:\n${stderr}`)); });
    });
    const res = await fetch(`${url}/x/capabilities`);
    if (!res.ok) throw new Error(`Runtime /x/capabilities returned ${res.status}`);
  } finally {
    const exited = new Promise((r) => {
      if (child.exitCode !== null) return r();
      const t = setTimeout(r, 2000);
      child.once('exit', () => { clearTimeout(t); r(); });
    });
    child.kill();
    await exited;
    rmSync(dataDir, { recursive: true, force: true });
  }
}

const iconsOnly = process.argv.includes('--icons-only');
await generateIcons();
if (iconsOnly) {
  console.log('tauri-prepare: OK (icons-only)');
} else {
  const triple = detectTargetTriple();
  const sidecar = prepareSidecar(triple);
  const depCount = prepareRuntime(triple);
  await smokeTestRuntime(sidecar);
  console.log(`tauri-prepare: OK (triple=${triple}, sidecar=${sidecar}, runtimeDeps=${depCount}, smoke=PASS)`);
}
