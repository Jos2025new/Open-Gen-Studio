import { assetsInUse } from './flow/locks';
import { dropResults } from './flow/dropResults';
import { GLB_MIME, validateGlb } from '../lib/model3d';
import { uid } from '../lib/id';
import { deleteAssetBlobs, putAssetBlob } from '../lib/idb';
import { probeMedia } from '../lib/media';
import { prepareImportFile } from '../lib/imports';
import { runsGeneration } from './flow/graph';
import { placeFor } from './place';
import { MEDIA_KINDS, type Asset, type GraphNode } from './types';
import { addAssets, setComposer, setUi, toast, useStore } from '../store/store';
import { editCompound } from './nodecore/edit';
import { clearGenerationPass } from './budget';
import { keptAssetSet, libraryAssetOwners } from './libraryGraph';
import { isFontFile, keepInLibrary, keepInSession, storeFonts } from './fontFiles';
import { isDocumentFile, storeDocuments } from './documentFiles';
import { extractIccFromImage } from './color/iccParse';
import { registerProfile } from './color/profiles';
import type { AssetColorMeta } from './color/types';

const get = useStore.getState;

function partitionLibraryAssets(ids: string[]): { deletable: string[]; notify: () => void } {
  const st = get();
  const owners = libraryAssetOwners(st.library);
  const keptIds = keptAssetSet(st);
  const deletable: string[] = [], usedNames = new Set<string>();
  let kept = 0, avatars = 0;
  for (const id of ids) {
    const list = owners.get(id);
    if (list?.length) { kept++; list.forEach((s) => usedNames.add(s.name)); }
    else if (keptIds.has(id)) avatars++;
    else deletable.push(id);
  }
  return {
    deletable,
    notify: () => {
      if (kept) toast(`Kept ${kept} asset${kept === 1 ? '' : 's'} used by Library: ${[...usedNames].join(', ')}.`, 'info');
      if (avatars) toast(`Kept ${avatars} asset${avatars === 1 ? '' : 's'} used by a chat profile.`, 'info');
    },
  };
}

export function deleteGeneration(generationId: string): void {
  clearGenerationPass(generationId, true);
  const g = get().generations[generationId];
  if (!g) return;
  const { deletable: assetIds, notify } = partitionLibraryAssets([...g.assetIds]);
  if (assetIds.length && assetsInUse(assetIds)) { toast('A result is in use by a running flow.', 'error'); return; }
  notify();
  useStore.setState((st) => {
    const { generations, sessions: moved } = dropResults(st, new Set(assetIds));
    delete generations[generationId];
    const assets = { ...st.assets };
    for (const id of assetIds) delete assets[id];
    const s = moved[g.sessionId];
    const sessions = s ? { ...moved, [g.sessionId]: { ...s, feed: s.feed.filter((f) => !(f.type === 'generation' && f.generationId === generationId)) } } : moved;
    return { generations, assets, sessions, composer: { ...st.composer, attachments: st.composer.attachments.filter((a) => !assetIds.includes(a)), ...(st.composer.videoLastFrame && assetIds.includes(st.composer.videoLastFrame) ? { videoLastFrame: null } : {}) } };
  });
  if (g.sessionId in get().sessions) editCompound(g.sessionId, 'delete generation', (gr) => ({ ...gr, nodes: gr.nodes.map((n) => runsGeneration(n.data) && n.data.generationId === generationId ? { ...n, data: { ...n.data, generationId: undefined } as GraphNode['data'] } : n) }), { silent: true });
  if (assetIds.length) void deleteAssetBlobs(assetIds);
}

export function deleteAssets(ids: string[]): void {
  if (!ids.length) return;
  const { deletable, notify } = partitionLibraryAssets(ids);
  if (deletable.length && assetsInUse(deletable)) { toast('An asset is in use by a running flow. Wait for it to finish.', 'error'); return; }
  notify();
  if (!deletable.length) return;
  const set = new Set(deletable);
  useStore.setState((st) => {
    const assets = { ...st.assets };
    deletable.forEach((id) => delete assets[id]);
    const { generations, sessions } = dropResults(st, set);
    return { assets, generations, sessions, composer: { ...st.composer, attachments: st.composer.attachments.filter((a) => !set.has(a)), ...(st.composer.videoLastFrame && set.has(st.composer.videoLastFrame) ? { videoLastFrame: null } : {}) } };
  });
  void deleteAssetBlobs(deletable);
}

export function toggleFavorite(assetId: string): void {
  useStore.setState((st) => {
    const a = st.assets[assetId];
    return a ? { assets: { ...st.assets, [assetId]: { ...a, favorite: !a.favorite } } } : {};
  });
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied', 'success');
  } catch {
    toast('Clipboard is not available', 'error');
  }
}

export function addAsReference(assetId: string): void {
  const st = get();
  const a = st.assets[assetId];
  if (!a) return;
  // A 3D model goes in as its view image.
  const id = a.kind === 'model3d' ? a.viewImageId : assetId;
  if (!id || !st.assets[id]) {
    toast('This 3D model has no view image yet. Open it once, then try again.', 'error');
    return;
  }
  setComposer((c) => ({ attachments: c.attachments.includes(id) ? c.attachments : [...c.attachments, id] }));
  setUi((u) => ({ focusComposer: u.focusComposer + 1, lightbox: null }));
}

/** Attachment policy for the agent's context, independent of the media generation kinds. */
export const AGENT_ATTACHABLE: readonly string[] = [...MEDIA_KINDS];

/** Toggle an existing asset in the agent's attachment list. No asset is created or copied. */
export function toggleAgentAttachment(assetId: string): void {
  const asset = get().assets[assetId];
  if (!asset || !AGENT_ATTACHABLE.includes(asset.kind)) return;
  setComposer((c) => ({
    attachments: c.attachments.includes(assetId)
      ? c.attachments.filter((id) => id !== assetId)
      : [...c.attachments, assetId],
  }));
}

/** Audio files the app stores and the providers read (MP3, WAV, M4A, AAC, OGG, FLAC, WebM). */
export const AUDIO_MIME = /^audio\/(mpeg|mp3|wav|x-wav|mp4|x-m4a|aac|ogg|flac|webm)$/;

export async function uploadFiles(files: File[]): Promise<string[]> {
  const st = get();
  const sessionId = st.activeSessionId;
  const out: Asset[] = [];
  const inferMime = (file: File): string => {
    if (file.type) return file.type;
    const ext = file.name.split('.').pop()?.toLowerCase();
    return ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : '';
  };
  for (const given of files) {
    // SVG, HEIC and EPS become a PNG here, whichever way they came in.
    const f = await prepareImportFile(given);
    if (typeof f === 'string') { toast(`${given.name}: ${f}`, 'error'); continue; }
    const is3d = /\.glb$/i.test(f.name);
    const mime = is3d ? GLB_MIME : inferMime(f);
    if (!is3d && !AUDIO_MIME.test(mime) && !/^image\/(png|jpeg|webp|gif)$|^video\/(mp4|webm|quicktime)$/.test(mime)) {
      toast(`${f.name}: unsupported file type`, 'error');
      continue;
    }
    if (f.size > 60 * 1024 * 1024) {
      toast(`${f.name}: file is larger than 60 MB`, 'error');
      continue;
    }
    try {
      if (is3d) await validateGlb(f);
      const blob = is3d ? new Blob([f], { type: GLB_MIME }) : f.type ? f : new Blob([f], { type: mime });
      const info = is3d ? { width: 0, height: 0, duration: undefined } : await probeMedia(blob);
      const id = uid('ast');
      await putAssetBlob(id, blob);
      let color: AssetColorMeta | undefined;
      if (!is3d && mime.startsWith('image/')) {
        try {
          const extracted = extractIccFromImage(new Uint8Array(await blob.arrayBuffer()));
          if (extracted.icc) {
            const summary = await registerProfile(extracted.icc, extracted.containerName, { preferHeaderName: true });
            color = { profileId: summary.id, profileName: summary.name, space: summary.space, tagged: true, sha256: summary.sha256 };
          } else if (extracted.srgbChunk) {
            color = { profileId: 'builtin:srgb', profileName: 'sRGB (IEC 61966-2.1)', space: 'RGB', tagged: true };
          } else {
            color = { space: 'RGB', tagged: false };
          }
        } catch {
          color = { space: 'RGB', tagged: false };
        }
      }
      out.push({
        id,
        name: given.name || f.name,
        kind: is3d ? 'model3d' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image',
        mime,
        width: info.width,
        height: info.height,
        duration: info.duration,
        sessionId,
        origin: 'upload',
        place: placeFor(st.ui, st.ui.workspace),
        mode: is3d ? 'model3d' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image',
        stored: true,
        favorite: false,
        ...(color ? { color } : {}),
        createdAt: Date.now(),
      });
    } catch {
      toast(`${f.name}: could not read the file`, 'error');
    }
  }
  addAssets(out);
  return out.map((a) => a.id);
}

export async function attachFiles(all: File[]): Promise<void> {
  const fontFiles = all.filter(isFontFile);
  const docFiles = all.filter((f) => !isFontFile(f) && isDocumentFile(f));
  const files = all.filter((f) => !isFontFile(f) && !isDocumentFile(f));
  const sessionId = get().activeSessionId, keep = get().settings.keepAttachments !== false;
  const activeProjectId = get().sessions[sessionId]?.projectId;
  if (fontFiles.length) try {
    const fonts = await storeFonts(fontFiles);
    keepInSession(sessionId, fonts);
    if (keep) keepInLibrary(fonts);
    setComposer((c) => ({ attachments: [...c.attachments, ...fonts.map((f) => f.id)] }));
  } catch (err) { toast((err as Error).message, 'error'); }
  if (docFiles.length) {
    if (get().composer.mode !== 'agent') {
      toast('Documents (.md, .txt, .docx, .pdf) can only be attached in Studio (Agent) mode.', 'info');
    } else try {
      const docs = await storeDocuments(docFiles, { projectId: activeProjectId });
      setComposer((c) => ({ attachments: [...c.attachments, ...docs.map((d) => d.id)] }));
    } catch (err) { toast((err as Error).message, 'error'); }
  }
  if (!files.length) return;
  const ids = await uploadFiles(files);
  if (keep && ids.length) useStore.setState((st) => ({ assets: { ...st.assets, ...Object.fromEntries(ids.flatMap((id) => (st.assets[id] ? [[id, { ...st.assets[id], kept: true }]] : []))) } }));
  // A GLB is imported to the gallery (open it there); no model takes a 3D file as input.
  const models = ids.filter((id) => get().assets[id]?.kind === 'model3d');
  if (models.length) toast(`${models.length} 3D model${models.length > 1 ? 's' : ''} added to Library.`, 'info');
  const inputs = ids.filter((id) => !models.includes(id));
  if (inputs.length) {
    setComposer((c) => ({ attachments: [...c.attachments, ...inputs] }));
    if (get().ui.workspace === 'designer' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ogs:designer-corner', { detail: { view: get().composer.mode === 'agent' ? 'chat' : 'create', ifClosed: true } }));
    }
  }
}
