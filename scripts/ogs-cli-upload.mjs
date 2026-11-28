import { createReadStream } from 'node:fs';
import { basename } from 'node:path';

export async function uploadFile(base, token, path, signal) {
  const stream = createReadStream(path);
  try {
    const response = await fetch(new URL('/x/ext/upload', base), {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-OGS-Filename': encodeURIComponent(basename(path)) },
      body: stream, duplex: 'half', redirect: 'error', signal,
    });
    const value = await response.json();
    if (typeof value?.ok !== 'boolean') throw new Error('Invalid bridge response.');
    return value;
  } finally { stream.destroy(); }
}
