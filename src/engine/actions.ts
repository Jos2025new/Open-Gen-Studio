import { opSessionId } from './opSession';
import { refsLimit } from './officialLimits';
import { preferredProviderLabel } from './providers/registry';
import { uid } from '../lib/id';
import { deleteAssetBlobs } from '../lib/idb';
import { isAbort } from '../lib/http';
import { ensureSchema, modelsOf, modelSummary, preferredModel, pickComposerModel, selectComposerModel } from './catalog';
import { graphBounds } from './flow/graph';
import { createGeneration, isRunning, opSpec, runGeneration } from './jobs';
import { OPS } from './ops';
import { lyricsBody, lyricsParam, paramByRole } from './params';
import { modeFor, placeFor } from './place';
import type { Mode, Place } from './placeTypes';
import { budgetProblem, clearSessionPasses, type BudgetPass } from './budget';
import { placeAboveLayer, layerToAsset, getDoc } from './design/actions';
import { deleteBuffers, rasterBufferIds } from './design/raster';
import { dropHistory } from './design/history';
import { stopSession } from './agent/runtime';
import type { AdvancedValue, Estimate, MediaKind, OpId, Workspace } from './types';
import {
  appendFeed,
  createSession,
  setComposer,
  setComposerMedia,
  setUi,
  toast,
  useStore,
} from '../store/store';
import { keptDrafts } from '../store/homeDrafts';
import { applyEdit } from './nodecore/edit';
import { COMMAND_REVIEW_CHANGED } from './commands/types';
import { libraryAssetSet } from './libraryGraph';
import { resolveSendPlan, sendFingerprint } from './sendInputs';

export {
  SUBJECT_KINDS,
  saveSubject,
  deleteSubject,
  libraryItem,
  subjectFromAsset,
  saveSheetViews,
  subjectFromAttachments,
  createRecraftStyle,
  createSubjectVoice,
} from './libraryActions';
export {
  deleteGeneration,
  deleteAssets,
  toggleFavorite,
  copyText,
  addAsReference,
  AGENT_ATTACHABLE,
  toggleAgentAttachment,
  AUDIO_MIME,
  uploadFiles,
  attachFiles,
} from './assetActions';
export { downloadAsset } from './download';

const get = useStore.getState;

function feedBase(workspace: Workspace) {
  return { id: uid('fd'), createdAt: Date.now(), workspace };
}

// ---------------------------------------------------------------------------
// Budget

export { budgetProblem } from './budget';

export {
  type DirectCheck,
  checkDirect,
  generateDirect,
  regenerateEstimate,
  regenerate,
} from './directActions';

/** Put lyrics into Audio on a music model and turn off "Write lyrics for me". */
export async function applyLyrics(text: string): Promise<void> {
  const st = get();
  const current = st.composer.audio.modelRef;
  const isMusic = (ref: string) => Boolean(ref && st.catalog.models[ref] && !st.catalog.models[ref].textOutput);
  const preferred = preferredModel('audio');
  const ref = isMusic(current) ? current : isMusic(preferred) ? preferred : modelsOf('audio').find((m) => !m.textOutput)?.ref;
  if (!ref) {
    toast(`No music model is available. Connect ${preferredProviderLabel('audio')} in Settings.`, 'error');
    return;
  }
  if (ref !== current) await selectComposerModel('audio', ref);
  const schema = await ensureSchema(ref);
  const p = lyricsParam(schema ?? undefined);
  if (!p) {
    toast(`${modelSummary(ref)?.name ?? 'This model'} takes no lyrics.`, 'error');
    return;
  }
  const cur = get().composer.audio.settings;
  const advanced = Object.fromEntries(Object.entries(cur.advanced).filter(([k]) => k !== 'lyrics_optimizer'));
  setComposerMedia('audio', { settings: { ...cur, advanced, extras: { ...cur.extras, [p.key]: lyricsBody(text) } } });
  setComposer({ mode: 'audio' });
  setUi((u) => ({ focusComposer: u.focusComposer + 1 }));
  toast('Lyrics placed in Audio mode. Describe the music and generate.', 'info');
}

/** Load a generation back into the composer to tweak and run again. */
export async function editInComposer(generationId: string): Promise<void> {
  const g = get().generations[generationId];
  if (!g) return;
  // Lyrics (text from an audio model) are edited in Audio mode.
  const lyrics = g.kind === 'text' && get().catalog.models[g.modelRef]?.textOutput;
  if (g.op || (g.kind === 'text' && !lyrics)) {
    toast('Operations are edited from their source: open the source asset and apply the operation again.', 'info');
    return;
  }
  const kind = g.kind === 'text' ? 'audio' : g.kind;
  // Editing a result in the composer is a choice of its model.
  await pickComposerModel(kind, g.modelRef);
  setComposer((c) => ({
    mode: kind,
    text: g.prompt,
    attachments: kind === 'image' || kind === 'audio' ? g.inputs.refs.filter((id) => get().assets[id]) : g.inputs.firstFrame && get().assets[g.inputs.firstFrame] ? [g.inputs.firstFrame] : [],
    videoLastFrame: kind === 'video' && g.inputs.lastFrame && get().assets[g.inputs.lastFrame] ? g.inputs.lastFrame : null,
    editing: { generationId },
    [kind]: { ...c[kind], modelRef: g.modelRef, settings: { ...g.settings } },
  }));
  setUi((u) => ({ focusComposer: u.focusComposer + 1 }));
}

// ---------------------------------------------------------------------------
// Operations on assets and layers

export async function opEstimate(assetId: string, op: OpId, params: Record<string, AdvancedValue>, modelRef?: string): Promise<{ estimate: Estimate; modelName: string; modelRef: string; viaNote?: string }> {
  const spec = await opSpec({ sessionId: get().activeSessionId, sourceAssetId: assetId, op, params, origin: 'op', modelRef });
  const ref = spec.modelRef;
  const name = ref === 'local::frame' ? 'Local, free' : modelSummary(ref)?.name ?? get().catalog.transcribers?.[ref]?.name ?? (ref.startsWith('local::') ? 'Local demo' : ref);
  return { estimate: spec.estimate ?? { usd: null, approximate: true }, modelName: name, modelRef: ref };
}

/** Apply an operation to an asset. The result appears as a new generation. Call after cost confirmation. */
export async function runAssetOp(assetId: string, op: OpId, params: Record<string, AdvancedValue>, parentId?: string, modelRef?: string, place?: Place, mode?: Mode, budgetPass?: BudgetPass, approvalTicketId?: string, approvedFingerprint?: string): Promise<string[]> {
  const st = get();
  const asset = st.assets[assetId];
  if (!asset) return [];
  const def = OPS[op];
  if (asset.kind !== def.input) {
    toast(`${def.label} needs an ${def.input}.`, 'error');
    return [];
  }
  const sessionId = opSessionId(assetId, true);
  const spec = await opSpec({ sessionId, sourceAssetId: assetId, op, params, origin: 'op', parentId, modelRef, place: place ?? placeFor(st.ui, st.ui.workspace), mode: mode ?? modeFor(st.composer.mode, op) });
  const problem = budgetProblem(spec.estimate ?? { usd: null, approximate: true }, sessionId, budgetPass);
  if (problem) {
    toast(problem, 'error');
    return [];
  }
  const g = createGeneration({ ...spec, budgetPass, approvalTicketId, ...(approvedFingerprint ? { approvedFingerprint } : {}), ...(budgetPass?.stepKey ? { passStepKey: budgetPass.stepKey } : {}) });
  appendFeed(sessionId, { ...feedBase('chat'), type: 'generation', generationId: g.id });
  try {
    return await runGeneration(g.id);
  } catch (err) {
    if (!isAbort(err)) toast((err as Error).message, 'error');
    return [];
  }
}

/** Designer: run an image operation on a raster layer; the result is a new layer above it (the original is kept). */
export async function runLayerOp(sessionId: string, docId: string, layerId: string, op: OpId, params: Record<string, AdvancedValue>, budgetPass?: BudgetPass, approvalTicketId?: string, approvedFingerprint?: string): Promise<void> {
  const def = OPS[op];
  if (def.input !== 'image' || def.output !== 'image') {
    toast(`${def.label} does not produce an image for a layer.`, 'error');
    return;
  }
  try {
    const source = await layerToAsset(sessionId, docId, layerId);
    const spec = await opSpec({ sessionId, sourceAssetId: source.id, op, params, origin: 'designer', place: 'designer', mode: 'image' });
    let fp = approvedFingerprint;
    if (fp) {
      const checkSpec = { ...spec, inputs: spec.inputs ?? { refs: [] }, ...(spec.op ? { op: { ...spec.op, sourceAssetId: '' } } : {}) };
      if (sendFingerprint(resolveSendPlan(checkSpec), get(), { ignoreSeed: true }) !== fp) throw new Error(COMMAND_REVIEW_CHANGED);
      fp = sendFingerprint(resolveSendPlan({ ...spec, inputs: spec.inputs ?? { refs: [] } }), get(), { ignoreSeed: true });
    }
    const problem = budgetProblem(spec.estimate ?? { usd: null, approximate: true }, sessionId, budgetPass);
    if (problem) {
      toast(problem, 'error');
      return;
    }
    const g = createGeneration({ ...spec, budgetPass, approvalTicketId, ...(fp ? { approvedFingerprint: fp } : {}), ...(budgetPass?.stepKey ? { passStepKey: budgetPass.stepKey } : {}) });
    // Its card in the Designer's conversation, like any generation (also in Generations and Assets).
    appendFeed(sessionId, { ...feedBase('designer'), type: 'generation', generationId: g.id });
    const ids = await runGeneration(g.id);
    const name = getDoc(sessionId, docId)?.layers.find((l) => l.id === layerId)?.name ?? 'Layer';
    if (ids[0]) await placeAboveLayer(sessionId, docId, layerId, ids[0], `${def.label} · ${name}`);
    toast(`${def.label}: new layer above "${name}"`, 'success');
  } catch (err) {
    if (!isAbort(err)) toast((err as Error).message, 'error');
  }
}

export async function layerOpEstimate(sessionId: string, docId: string, layerId: string, op: OpId, params: Record<string, AdvancedValue>): Promise<Estimate> {
  const doc = getDoc(sessionId, docId);
  const layer = doc?.layers.find((l) => l.id === layerId);
  if (!layer || layer.type !== 'raster') return { usd: null, approximate: true };
  const spec = await opSpec({ sessionId, sourceAssetId: '', sourceDims: { width: layer.pxWidth, height: layer.pxHeight }, op, params, origin: 'designer' });
  return spec.estimate ?? { usd: null, approximate: true };
}

// ---------------------------------------------------------------------------
// Graph helpers

export function addAssetNode(sessionId: string, assetId: string, position?: { x: number; y: number }): void {
  const graph = get().sessions[sessionId]?.graph;
  if (!graph) return;
  const bounds = graphBounds(graph.nodes);
  const pos = position ?? (bounds ? { x: bounds.x, y: bounds.y + bounds.h + 80 } : { x: 0, y: 0 });
  // A generated 3D model comes back as its own 3D node (see addAssetAsNode).
  if (get().assets[assetId]?.kind === 'model3d') return void import('./flow/actions').then((m) => m.addAssetAsNode(sessionId, assetId, pos));
  applyEdit({ session: sessionId, op: { op: 'add', node: { id: uid('nd'), position: pos, data: { kind: 'asset', title: 'Asset', assetId } } } });
}

export function sendToNodes(assetId: string): void {
  const st = get();
  addAssetNode(st.activeSessionId, assetId);
  setUi({ workspace: 'node', lightbox: null, panel: null });
  toast('Added to the node canvas', 'success');
}

// ---------------------------------------------------------------------------
// Sessions

export function deleteSession(sessionId: string): void {
  clearSessionPasses(sessionId);
  const st = get();
  const s = st.sessions[sessionId];
  if (!s) return;
  stopSession(sessionId);
  // Images of library items and global chat profile avatars outlive the session that made them.
  const kept = libraryAssetSet(st.library);
  for (const p of Object.values(st.chatProfiles ?? {})) {
    if (p.avatar?.kind === 'asset' && p.avatar.value) kept.add(p.avatar.value);
  }
  // Running generations are not canceled (the provider may charge anyway): they finish and jobs.purgeDiscarded removes them.
  const active = new Set(Object.values(st.generations).filter((g) => g.sessionId === sessionId && isRunning(g.id)).map((g) => g.id));
  const assetIds = Object.values(st.assets).filter((a) => a.sessionId === sessionId && !a.kept && !kept.has(a.id) && !(a.generationId && active.has(a.generationId))).map((a) => a.id);
  const genIds = Object.values(st.generations).filter((g) => g.sessionId === sessionId && !active.has(g.id)).map((g) => g.id);
  const rasterIds = rasterBufferIds(s.docs.flatMap((d) => d.layers));
  useStore.setState((cur) => {
    const sessions = { ...cur.sessions };
    delete sessions[sessionId];
    const assets = { ...cur.assets };
    assetIds.forEach((id) => delete assets[id]);
    const generations = { ...cur.generations };
    genIds.forEach((id) => delete generations[id]);
    active.forEach((id) => { if (generations[id]) generations[id] = { ...generations[id], discard: true }; });
    let activeSessionId = cur.activeSessionId;
    if (activeSessionId === sessionId || !sessions[activeSessionId]) {
      const next = Object.values(sessions).filter((x) => !x.hidden && !x.archived).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (next) activeSessionId = next.id;
      else { const fresh = createSession(); sessions[fresh.id] = fresh; activeSessionId = fresh.id; }
    }
    return { sessions, assets, generations, activeSessionId, ui: { ...cur.ui, homeDrafts: keptDrafts(cur.ui.homeDrafts, sessions) } };
  });
  void deleteAssetBlobs(assetIds);
  void deleteBuffers(rasterIds);
  s.docs.forEach((d) => dropHistory(d.id));
}

export function schemaReady(ref: string): boolean {
  return Boolean(get().catalog.schemas[ref]);
}

export async function prepareModel(ref: string): Promise<void> {
  await ensureSchema(ref);
}

export function acceptsImages(kind: MediaKind): { accepts: boolean; max: number } {
  const st = get();
  const schema = st.catalog.schemas[st.composer[kind].modelRef];
  if (kind === 'image') return { accepts: Boolean(schema?.slots.images), max: refsLimit(schema, st.composer.image.settings.count) };
  const slots = schema?.slots ?? {};
  const refs = refsLimit(schema, st.composer.video.settings.count);
  return { accepts: Boolean(slots.firstFrame || refs), max: (slots.firstFrame && !slots.keyframes ? 1 : 0) + refs };
}

export function hasParam(kind: MediaKind, role: Parameters<typeof paramByRole>[1]): boolean {
  const st = get();
  return Boolean(paramByRole(st.catalog.schemas[st.composer[kind].modelRef], role));
}
