import { useStore } from '../../store/store';
import { agentOf } from './lanes';
import { agentStyleFor, turnDefaults } from '../../store/chatProfiles';
import { defaultModelFor, modelSummary, sentModelRef } from '../catalog';
import { guideForModel, modelGuide } from '../guides';
import { readGuide, STAGED_GUIDE } from '../skills';
import { VISUAL_MEDIA_KINDS } from '../types';

/*
 * Guides that travel with a request: the staged rules of a picked workflow, and in Direct the prompting guides of the
 * models that can run. Also the gate that keeps a video model's guide for the model that will actually run.
 */

const get = useStore.getState;

/** Whether a text is already somewhere in the conversation sent to the model (guides go once). */
export function inConversation(sessionId: string, owner: string, t: string): boolean {
  return agentOf(sessionId, owner).history.some((m) => {
    const c = m.content;
    return typeof c === 'string' ? c.includes(t) : Array.isArray(c) && c.some((p) => p.type === 'text' && p.text.includes(t));
  });
}

/** Model guides for the plan's image and video steps, as a block for a message; '' when none is new. */
export function modelGuidesFor(sessionId: string, owner: string, workflowGuideId: string): string {
  // Every workflow is a staged piece: its shared rules come in the same result, once per conversation. Model guides
  // do not: they come with the confirmed settings (phase 2), for the model the user actually chose.
  return workflowGuideId.startsWith('workflow:') && !inConversation(sessionId, owner, STAGED_GUIDE) ? `\n\n---\n${STAGED_GUIDE}` : '';
}

const isDirect = (sessionId: string, owner: string) => agentStyleFor(get(), sessionId, agentOf(sessionId, owner).draft?.request) === 'direct';

/** Whether the request being handled carries an attachment of a kind (its draft, or the composer before sending). */
function requestHas(sessionId: string, owner: string, kind: string): boolean {
  const ids = agentOf(sessionId, owner).draft?.attachments ?? get().composer.attachments ?? [];
  return ids.some((id) => get().assets[id]?.kind === kind);
}

/**
 * The models Direct can run, kind by kind: the composer's model, the variant of its line that takes the request's image
 * (or the stated fallback), and for video the per-route models set in the composer. In Direct the composer is the choice:
 * nothing confirmed earlier in the session replaces it.
 */
export function directModelRefs(sessionId: string, owner: string, kind: 'image' | 'video'): string[] {
  const c = get().composer;
  const selected = agentOf(sessionId, owner).settings?.[kind]?.modelRef;
  const ref = selected ?? c[kind].modelRef;
  const refs = [ref];
  if (requestHas(sessionId, owner, 'image')) refs.push(selected ? sentModelRef(ref, kind, true) : defaultModelFor(kind, true));
  if (kind === 'video' && !selected) refs.push(...Object.values(c.videoRoutes ?? {}));
  return [...new Set(refs.filter((r): r is string => Boolean(r)))];
}

/** The prompting guide of each model Direct can run, once per guide and per conversation. */
function directModelGuides(sessionId: string, owner: string): string {
  if (!isDirect(sessionId, owner)) return '';
  let out = '';
  const sent = new Set<string>();
  for (const kind of VISUAL_MEDIA_KINDS) {
    for (const ref of directModelRefs(sessionId, owner, kind)) {
      const guide = guideForModel(ref.split('::')[1] ?? '');
      const text = guide && !sent.has(guide.id) ? readGuide(`model:${guide.id}`) : undefined;
      if (!guide || !text) continue;
      sent.add(guide.id);
      if (!inConversation(sessionId, owner, text)) out += `\n\n---\nPrompting guide of ${modelSummary(ref)?.name ?? ref} (model:${guide.id}); write its prompts in this format:\n${text}`;
    }
  }
  return out;
}

/**
 * A workflow picked in the composer brings its shared rules and its image model's guide with the request. The video
 * model's guide comes later, with the confirmed settings (phase 2), so it is the model the user actually chose. In
 * Direct, the guides of the composer's models come with the request.
 */
export function pickedWorkflowGuides(sessionId: string, owner: string, askFirst = false): string {
  const id = turnDefaults(get(), sessionId, agentOf(sessionId, owner).draft?.request).workflowId;
  // Before the agent has asked (a request that may need questions), the workflow is left to read_guide.
  return (id && !askFirst ? modelGuidesFor(sessionId, owner, `workflow:${id}`) : '') + directModelGuides(sessionId, owner);
}

/** Why a video model's guide cannot be loaded yet (phase 2 not confirmed, or another model was confirmed); undefined when it can. */
export function earlyModelGuide(sessionId: string, owner: string, id: string): string | undefined {
  const [type, gid] = id.trim().split(':');
  const guide = type === 'model' ? modelGuide(gid ?? '') : undefined;
  if (!guide || guide.optional || guide.id === 'video-edit') return undefined;
  // In Direct there is no card: the guides of the models that can run are available as they are.
  if (isDirect(sessionId, owner)) {
    const refs = directModelRefs(sessionId, owner, 'video');
    if (refs.some((ref) => guideForModel(ref.split('::')[1] ?? '')?.id === guide.id)) return undefined;
    return `Not loaded: in direct mode the video model is the session's selection (${refs.map((ref) => modelSummary(ref)?.name ?? ref).join(', ')}). Write its prompts with its own guide.`;
  }
  const confirmed = agentOf(sessionId, owner).settings?.video;
  const confirmedGuide = confirmed ? guideForModel(confirmed.modelRef.split('::')[1] ?? '')?.id : undefined;
  if (!confirmed) return `Not loaded: the video model is not confirmed yet. Call confirm_settings first; the prompting guide of the model the user confirms comes with the confirmation.`;
  // Auto keeps the confirmed model unless the user names another (keepConfirmed): asking for one would only loop.
  if (confirmedGuide !== guide.id && agentStyleFor(get(), sessionId, agentOf(sessionId, owner).draft?.request) === 'auto') return `Not loaded: the app keeps ${modelSummary(confirmed.modelRef)?.name ?? confirmed.modelRef} for this request because the user did not name another model, and in Auto only a model the user names changes it. Write the prompts with its guide${confirmedGuide ? ` (model:${confirmedGuide})` : ''}.`;
  if (confirmedGuide !== guide.id) return `Not loaded: the confirmed video model is ${modelSummary(confirmed.modelRef)?.name ?? confirmed.modelRef}${confirmedGuide ? ` (its guide is model:${confirmedGuide})` : ''}. To use another model, call confirm_settings again.`;
  return undefined;
}
