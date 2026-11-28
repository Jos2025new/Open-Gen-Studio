import { getActiveExternalCliBinding } from '../../lib/externalCliTab';

export async function readDevelopUpload(id: string): Promise<Uint8Array> {
  const binding = getActiveExternalCliBinding();
  if (!binding) throw new Error('Link an Open Gen Studio sandbox tab first.');
  const response = await fetch(`/x/ext/upload/${encodeURIComponent(id)}`, {
    headers: { 'X-OGS-External-Tab': '1', 'X-OGS-Binding': binding },
  });
  if (!response.ok) throw new Error('Upload not found, expired, or unavailable.');
  return new Uint8Array(await response.arrayBuffer());
}
