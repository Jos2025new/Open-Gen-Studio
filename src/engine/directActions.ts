import { hasActiveTicketSend } from './money/storeBridge';
import { activeStyle } from './activeStyle';
import { wrongRef } from './wrongRef';
import { buildDirectSpec, directModelRef } from './directModel';
import { combinePromptWithStyle, isVisualStyle } from './styleSpec';
import { refsLimit } from './officialLimits';
import { model3dProblem } from './modelRules';
import { uid } from '../lib/id';
import { isAbort } from '../lib/http';
import { randomSeed } from '../lib/rng';
import { estimateMedia } from './costs';
import { autoLayout, graphBounds, nodeAttemptProblem } from './flow/graph';
import { createGeneration, runGeneration, type GenerationSpec } from './jobs';
import { preferredProviderLabel } from './providers/registry';
import { audioInputProblem, mentionSubjects, routeVideoInputs, shotsProblem, songProblem, videoInputProblem } from './params';
import { attemptNode, holdAttemptNode } from './flow/locks';
import { placeFor } from './place';
import { sendSessionId, ensureSendSession } from '../store/spaceSession';
import { budgetProblem, type BudgetPass } from './budget';
import { ensureDoc, placeAsset, getDoc } from './design/actions';
import { ratioOf } from './params';
import type { Estimate, Generation, GraphNode, MediaKind, Workspace } from './types';
import { appendFeed, autoTitleSession, setComposer, toast, useStore } from '../store/store';
import { applyEdit, editCompound } from './nodecore/edit';
import { deleteAssets } from './assetActions';
import { mentionableSubjects } from './libraryTypes';

const get = useStore.getState;
function designerDims(): { width: number; height: number } {
  const r = ratioOf(get().composer.image.settings.aspect) ?? 1;
  return r >= 1 ? { width: Math.round(1080 * r), height: 1080 } : { width: 1080, height: Math.round(1080 / r) };
}

function feedBase(workspace: Workspace) {
  return { id: uid('fd'), createdAt: Date.now(), workspace };
}

export interface DirectCheck {
  ok: boolean;
  reason?: string;
  estimate: Estimate;
  /** Goes over the spending limit: ask before running (not a block). */
  overLimit?: boolean;
}

/** Validates the composer for any media kind (button state, and before running). */
export function checkDirect(kind: MediaKind): DirectCheck {
  const st = get();
  const { settings } = st.composer[kind];
  const attachments = st.composer.attachments.filter((id) => st.assets[id]);
  const text = st.composer.text.trim();
  const imageAtt = attachments.filter((id) => st.assets[id]?.kind === 'image');
  const pickedStyle = kind === 'image' || kind === 'video' ? activeStyle(st) : undefined;
  const styledText = pickedStyle ? combinePromptWithStyle(text, pickedStyle, { hasCharacterOrSubject: Boolean(imageAtt.length || mentionSubjects(text, mentionableSubjects(st.library).filter((x) => !isVisualStyle(x))).ids.length) }) : text;
  const modelRef = directModelRef(kind, st.composer[kind].modelRef, imageAtt.length > 0);
  const schema = st.catalog.schemas[modelRef];
  const estimate = estimateMedia(modelRef, kind, settings, imageAtt.length > 0, false, styledText.length);
  if (kind === 'audio' && !modelRef) return { ok: false, reason: `Connect ${preferredProviderLabel('audio')} in Settings to generate music.`, estimate };
  if (kind === 'model3d' && !modelRef) return { ok: false, reason: `Connect ${preferredProviderLabel('model3d')} in Settings to generate 3D models.`, estimate };
  if (!schema) return { ok: false, reason: 'Loading model…', estimate };
  if (st.ui.workspace === 'designer' && kind !== 'image') return { ok: false, reason: `Designer layers cannot hold ${kind}.`, estimate };
  if (schema.missing?.length) return { ok: false, reason: `This model needs ${schema.missing.join(', ')}, which the app cannot send yet.`, estimate };
  const audioAtt = attachments.filter((id) => st.assets[id]?.kind === 'audio');
  if (kind === 'image') {
    const audioProblem = audioInputProblem(schema.slots, audioAtt.length);
    if (audioProblem) return { ok: false, reason: `This model ${audioProblem}`, estimate };
    const videoAtt = attachments.filter((id) => st.assets[id]?.kind === 'video');
    const clips = schema.slots.clips;
    if (videoAtt.length && !clips) return { ok: false, reason: 'Remove the video attachment (use Extract frame first).', estimate };
    if (clips && videoAtt.length > clips.max) return { ok: false, reason: `This model takes ${clips.max} reference clip${clips.max > 1 ? 's' : ''}.`, estimate };
    if (clips && videoAtt.length < clips.min) return { ok: false, reason: 'This model needs a reference video clip.', estimate };
    const slot = schema.slots.images;
    if (imageAtt.length && !slot) return { ok: false, reason: 'This model does not accept reference images.', estimate };
    const extra = schema.slots.source ? 1 : 0; // Ideogram Character remix: the first image is the source
    const limit = refsLimit(schema, settings.count);
    if (slot && imageAtt.length > limit) return { ok: false, reason: `This model accepts up to ${limit} images.`, estimate };
    if (slot && imageAtt.length < slot.min + extra) return { ok: false, reason: extra ? 'This model needs a source image first, then reference images.' : 'This model needs an input image.', estimate };
    if (!text && schema.slots.promptRequired !== false && !imageAtt.length) return { ok: false, reason: 'Write a prompt.', estimate };
  } else if (kind === 'model3d') {
    const odd = wrongRef(attachments, st.assets, 'image'); if (odd) return { ok: false, reason: odd, estimate };
    const model = st.catalog.models[modelRef];
    const problem = model ? model3dProblem(model.id, model, text, imageAtt.map((id) => ({ size: 0, width: st.assets[id].width, height: st.assets[id].height }))) : null;
    if (problem) return { ok: false, reason: `This model ${problem.message}`, estimate };
    const limit = refsLimit(schema, settings.count);
    if (schema.slots.images && imageAtt.length > limit) return { ok: false, reason: `This model accepts up to ${limit} image${limit > 1 ? 's' : ''}.`, estimate };
  } else if (kind === 'audio') {
    const odd = wrongRef(attachments, st.assets, 'audio'); if (odd) return { ok: false, reason: odd, estimate };
    const audioProblem = audioInputProblem(schema.slots, audioAtt.length);
    if (audioProblem) return { ok: false, reason: `This model ${audioProblem}`, estimate };
    if (!text && schema.slots.promptRequired) return { ok: false, reason: 'Write a prompt.', estimate };
    const song = songProblem(schema, text, settings);
    if (song) return { ok: false, reason: `This model ${song.message}`, estimate };
  } else {
    const videoAtt = attachments.filter((id) => st.assets[id]?.kind === 'video');
    const routed = routeVideoInputs(schema.slots, imageAtt, videoAtt);
    const hasLastFrame = Boolean(st.composer.videoLastFrame && st.assets[st.composer.videoLastFrame]?.kind === 'image' && schema.slots.lastFrame);
    const problem = videoInputProblem(schema.slots, { firstFrame: Boolean(routed.firstFrame), lastFrame: hasLastFrame, sourceVideo: false, images: routed.images.length, videos: routed.videos.length, audios: audioAtt.length, resolution: settings.resolution });
    if (problem) return { ok: false, reason: `This model ${problem}`, estimate };
    const shots = schema.slots.shots ? shotsProblem(settings.shots, settings.duration) : null;
    if (shots) return { ok: false, reason: `Multi-shot: ${shots}`, estimate };
    const el = schema.slots.elements;
    if (el) {
      const mentioned = mentionSubjects(text, mentionableSubjects(st.library)).ids.length;
      if (mentioned > el.max) return { ok: false, reason: `This model takes up to ${el.max} subjects.`, estimate };
    }
    if (!text && !attachments.length && !settings.shots?.length) return { ok: false, reason: 'Write a prompt.', estimate };
    if (!text && schema.slots.promptRequired) return { ok: false, reason: 'Write a prompt.', estimate };
  }
  return { ok: true, estimate, overLimit: budgetProblem(estimate, sendSessionId(st)) !== null };
}

export async function generateDirect(kind: MediaKind, budgetPass?: BudgetPass, approvalTicketId?: string, approvedFingerprint?: string): Promise<void> {
  const check = checkDirect(kind);
  if (!check.ok) {
    toast(check.reason ?? 'Cannot generate yet', 'error');
    return;
  }
  const st = get();
  const workspace = st.ui.workspace;
  const sessionId = ensureSendSession();
  const text = st.composer.text.trim();
  const spec: GenerationSpec = {
    ...buildDirectSpec(kind, sessionId, check.estimate),
    place: placeFor(st.ui, workspace),
    budgetPass,
    approvalTicketId,
    ...(approvedFingerprint ? { approvedFingerprint } : {}),
    ...(budgetPass?.stepKey ? { passStepKey: budgetPass.stepKey } : {}),
  };
  autoTitleSession(sessionId, text || (kind === 'image' ? 'Image' : kind === 'video' ? 'Video' : kind === 'model3d' ? '3D model' : 'Music'));
  // Direct generations are recorded by their card (chat), node or layer; no separate chat bubble.
  // The prompt and attachments stay after sending, ready for the next try.
  setComposer({ editing: null });

  if (workspace === 'node') {
    await runInNodes(sessionId, spec);
    return;
  }
  const g = createGeneration(spec);
  if (workspace === 'chat' || workspace === 'designer') appendFeed(sessionId, { ...feedBase(workspace), type: 'generation', generationId: g.id });
  if (workspace === 'designer') {
    // The doc exists before the image arrives so it lands where the user is working.
    const doc = ensureDoc(sessionId, designerDims());
    const target = st.composer.designerTarget;
    try {
      const assetIds = await runGeneration(g.id);
      if (assetIds[0]) {
        const current = getDoc(sessionId, doc.id);
        const where = !current?.layers.length ? 'base' : target === 'replace' ? 'replace' : 'new';
        await placeAsset(sessionId, doc.id, assetIds[0], where, truncateName(text));
      }
    } catch (err) {
      if (!isAbort(err)) toast((err as Error).message, 'error');
    }
    return;
  }
  runGeneration(g.id).catch((err) => {
    if (!isAbort(err)) toast((err as Error).message, 'error');
  });
}

function truncateName(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 28 ? `${t.slice(0, 27)}…` : t || 'Image';
}

/** Image/video mode in the Node workspace: a prompt node wired into a generation node, then run. */
async function runInNodes(sessionId: string, spec: GenerationSpec): Promise<void> {
  const graph = get().sessions[sessionId].graph;
  const bounds = graphBounds(graph.nodes);
  const origin = bounds ? { x: bounds.x, y: bounds.y + bounds.h + 120 } : { x: 0, y: 0 };
  // Text comes only from audio models here (lyrics): an audio node with a text output.
  const textOutput = spec.kind === 'text';
  const kind = textOutput ? 'audio' : spec.kind;
  if (kind === 'text') return;
  const promptNode: GraphNode = { id: uid('nd'), position: origin, data: { kind: 'text', title: 'Prompt', text: spec.prompt } };
  // Each input to the port for its kind: the start frame, then references / keyframes, reference videos or clips, audio.
  const port = (assetId: string) => {
    const kind = get().assets[assetId]?.kind;
    if (spec.kind === 'image') return kind === 'video' ? 'clip' : 'ref';
    return kind === 'video' ? 'refVideo' : kind === 'audio' ? 'audio' : 'ref';
  };
  const inputs = [
    ...(spec.inputs?.firstFrame && spec.kind === 'video' ? [{ assetId: spec.inputs.firstFrame, handle: 'first' }] : []),
    ...(spec.inputs?.refs ?? []).map((assetId) => ({ assetId, handle: port(assetId) })),
  ];
  const refNodes: Array<GraphNode & { handle: string }> = inputs.map(({ assetId, handle }) => ({
    id: uid('nd'),
    position: origin,
    data: { kind: 'asset', title: 'Reference', assetId },
    handle,
  }));
  const nodeId = uid('nd');
  const g = createGeneration({ ...spec, stepId: nodeId });
  const genNode: GraphNode = {
    id: nodeId,
    position: origin,
    data: {
      kind,
      title: kind === 'image' ? 'Image' : kind === 'video' ? 'Video' : textOutput ? 'Lyrics' : 'Audio',
      prompt: '',
      modelRef: spec.modelRef,
      settings: spec.settings,
      generationId: g.id,
      outputIndex: 0,
      ...(textOutput ? { textOutput: true } : {}),
    },
  };
  const edges = [
    { id: uid('edge'), source: promptNode.id, target: genNode.id, sourceHandle: 'out', targetHandle: 'prompt' },
    ...refNodes.map((r) => ({ id: uid('edge'), source: r.id, target: genNode.id, sourceHandle: 'out', targetHandle: r.handle })),
  ];
  const nodes: GraphNode[] = [promptNode, ...refNodes.map(({ handle: _h, ...n }) => n), genNode];
  const pos = autoLayout(nodes, edges, origin);
  editCompound(sessionId, 'from-generation', (gr) => ({ ...gr, nodes: [...gr.nodes, ...nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }))], edges: [...gr.edges, ...edges] }));
  const held = holdAttemptNode(g, get().sessions[sessionId]?.graph.nodes ?? []);
  if (!held) return;
  runGeneration(g.id, held.release).catch((err) => {
    if (!isAbort(err)) toast((err as Error).message, 'error');
  }).finally(held.release);
}

function specFrom(g: Generation): GenerationSpec {
  return {
    sessionId: g.sessionId,
    kind: g.kind,
    prompt: g.prompt,
    modelRef: g.modelRef,
    settings: g.settings,
    inputs: g.inputs,
    op: g.op,
    origin: g.origin,
    parentId: g.id,
    operationId: g.operationId ?? g.id,
    stepId: g.planId ? undefined : g.stepId,
  };
}

export function regenerateEstimate(generationId: string): Estimate | null {
  const g = get().generations[generationId];
  if (!g) return null;
  if (g.op || g.kind === 'text') return g.estimate;
  return estimateMedia(g.modelRef, g.kind, g.settings, Boolean(g.inputs.refs.length || g.inputs.firstFrame), false, g.prompt.length);
}

/** Run the same request again with a new seed. Call after the user confirmed the cost. */
export async function regenerate(generationId: string, budgetPass?: BudgetPass, approvalTicketId?: string, approvedFingerprint?: string): Promise<void> {
  const g = get().generations[generationId];
  if (!g) return;
  if (g.status !== 'done' && hasActiveTicketSend(g)) {
    toast('The previous request may have been charged. Use Retry on the failed result to confirm a new request.', 'info');
    return;
  }
  const estimate = regenerateEstimate(generationId) ?? g.estimate;
  const problem = budgetProblem(estimate, g.sessionId, budgetPass);
  if (problem) {
    toast(problem, 'error');
    return;
  }
  const spec = specFrom(g);
  const session = get().sessions[g.sessionId];
  // Node generations update their node; everything else appears in the conversation.
  const nodes = session?.graph.nodes ?? [];
  const target = attemptNode(g, nodes);
  const attemptProblem = target && nodeAttemptProblem(target, get().generations);
  if (attemptProblem) {
    toast(attemptProblem, 'info');
    return;
  }
  const held = holdAttemptNode(g, nodes);
  if (!held) return;
  const node = held.node;
  const next = createGeneration({ ...spec, ...(node ? { origin: 'node', stepId: node.id, nodeRequest: g.nodeRequest } : {}), settings: { ...spec.settings, seed: randomSeed() }, estimate, budgetPass, approvalTicketId, ...(approvedFingerprint ? { approvedFingerprint } : {}), ...(budgetPass?.stepKey ? { passStepKey: budgetPass.stepKey } : {}) });
  if (node) {
    if ('sketchAssetId' in node.data && node.data.sketchAssetId) {
      deleteAssets([node.data.sketchAssetId]);
      applyEdit({ session: g.sessionId, op: { op: 'set', node: node.id, patch: { sketchAssetId: undefined } } });
    }
  } else {
    appendFeed(g.sessionId, { ...feedBase('chat'), type: 'generation', generationId: next.id });
  }
  runGeneration(next.id, held.release).catch((err) => {
    if (!isAbort(err)) toast((err as Error).message, 'error');
  }).finally(held.release);
}
