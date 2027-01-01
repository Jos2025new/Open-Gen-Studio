// Patches the generated Tauri Android project (src-tauri/gen/android) to allow cleartext traffic
// strictly to 127.0.0.1 / localhost for the Rust loopback host.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC_XML = join(ROOT, 'src-tauri', 'android', 'network_security_config.xml');
const ANDROID_MAIN = join(ROOT, 'src-tauri', 'gen', 'android', 'app', 'src', 'main');
const XML_DIR = join(ANDROID_MAIN, 'res', 'xml');
const MANIFEST = join(ANDROID_MAIN, 'AndroidManifest.xml');

if (!existsSync(MANIFEST)) {
  throw new Error(`AndroidManifest.xml not found at ${MANIFEST} — run 'tauri android init' first`);
}

mkdirSync(XML_DIR, { recursive: true });
copyFileSync(SRC_XML, join(XML_DIR, 'network_security_config.xml'));

const rawXml = readFileSync(MANIFEST, 'utf8');
// Match XML comments or the first real <application> start tag outside comments.
let patched = false;
let alreadyConfigured = false;
const nextXml = rawXml.replace(/<!--[\s\S]*?-->|<application\b[^>]*>/g, (match) => {
  if (match.startsWith('<!--') || patched || alreadyConfigured) return match;
  if (match.includes('android:networkSecurityConfig=')) {
    alreadyConfigured = true;
    return match;
  }
  patched = true;
  return match.replace(
    /^<application\b/,
    '<application\n        android:networkSecurityConfig="@xml/network_security_config"',
  );
});

if (!patched && !alreadyConfigured) {
  throw new Error(`Could not locate <application> tag in ${MANIFEST}`);
}
if (patched) writeFileSync(MANIFEST, nextXml, 'utf8');

console.log('android-patch-manifest: OK (cleartext limited to 127.0.0.1/localhost)');
