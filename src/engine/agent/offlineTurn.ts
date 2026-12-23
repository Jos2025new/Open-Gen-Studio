import { activeDoc } from '../design/actions';
import { activeSkill, workflowById } from '../skills';
import type { Workspace } from '../types';
import { uid } from '../../lib/id';
import { appendFeed } from '../../store/store';
import { findInvokedProfile, resolveSessionProfile } from '../../store/chatProfiles';
import { offlinePlan } from './offline';
import { startTurnLog, type TurnOutcome, type TurnRoute } from './agentUtils';
import { agentOf, designerDims, feedBase, get, messageMeta, notice, presentPlan, showQuestions } from './runtimeShared';

export async function offlineTurn(sessionId: string, owner: string, workspace: Workspace, route: TurnRoute, runId = uid('turn')): Promise<void> {
  const end = startTurnLog(sessionId, 'offline', route, runId);
  end(await offlinePass(sessionId, owner, workspace, runId));
}

async function offlinePass(sessionId: string, owner: string, workspace: Workspace, runId: string): Promise<TurnOutcome> {
  const draft = agentOf(sessionId, owner).draft ?? { request: '', answers: {}, attachments: [] };
  const st = get();
  const baseProfile = resolveSessionProfile(st, sessionId);
  const invoked = findInvokedProfile(st.chatProfiles, draft.request);
  const activeProfile = invoked?.profile ?? baseProfile;
  const effectiveRequest = invoked ? (invoked.strippedText || 'help') : draft.request;
  const assistantCount = (st.sessions[sessionId]?.feed ?? []).filter((f) => f.type === 'assistant').length;
  const docDims = workspace === 'designer' ? activeDoc(sessionId) ?? designerDims() : undefined;
  const action = offlinePlan({
    request: effectiveRequest,
    answers: draft.answers,
    round: agentOf(sessionId, owner).questionRound,
    maxRounds: st.settings.guidedRounds,
    style: activeProfile.agentStyle && activeProfile.agentStyle !== 'composer' ? activeProfile.agentStyle : st.composer.agentStyle,
    workspace,
    attachments: draft.attachments.map((id) => ({ id, kind: st.assets[id]?.kind ?? 'image' })).filter((a) => st.assets[a.id]),
    skillHint: activeSkill(st.composer.skillId, st.composer.workflowId)?.promptHint,
    workflow: workflowById(st.composer.workflowId),
    doc: docDims ? { width: docDims.width, height: docDims.height } : undefined,
    profile: activeProfile,
    modelLabel: 'Local · Offline',
    turnIndex: assistantCount,
  });
  const agentName = activeProfile.name && activeProfile.id !== 'default' ? activeProfile.name : 'Local planner';
  const meta = messageMeta(workspace, { agent: agentName, provider: 'offline', model: 'Local planner', runId }, sessionId, owner);
  if (action.kind === 'reply') {
    appendFeed(sessionId, {
      ...feedBase(workspace),
      type: 'assistant',
      text: action.text,
      engine: agentName,
      meta,
    });
    return 'text';
  }
  if (action.kind === 'questions') {
    showQuestions(sessionId, workspace, action.intro, action.questions, null, owner, meta);
    return 'questions';
  }
  const result = await presentPlan(sessionId, workspace, action.plan, null, owner, false, undefined, undefined, meta);
  if (result.errors.length) notice(sessionId, workspace, `The plan could not be built: ${result.errors.join(' ')}`, 'error', undefined, meta);
  return result.errors.length ? 'error' : 'plan';
}
