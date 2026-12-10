import { AbortedError, isAbort, NetworkError } from '../lib/http';
import { logEvent } from '../lib/log';
import { journeyIdFor, recordJourneyEvent } from '../lib/journeyTrace';
import { modelSummary, RECRAFT_STYLE_REF, sentModelRef } from './catalog';
import { isCreditError } from './credit';
import { requestEstimate, chargePartial, finish, keptJob } from './jobState';
import { runLocalOp } from './localOps';
import { hasUncertainTicketSend } from './money/storeBridge';
import { OPS } from './ops';
import { checkStepAuthorization, costAuthorization, PriceReviewRequired } from './priceAuthorization';
import { flushSendSave, SendNotCommittedError, wasFreeSend } from './sendMark';
import { flushFreeSendSave } from './money/storeBridge';
import { runCreateStyle, runCreateVoice, runTranscribe } from './specialSends';
import type { Generation } from './types';
import { variantRoute } from './variants';
import { patchGeneration, toast, useStore } from '../store/store';

const get = useStore.getState;

/** Dispatch local, transcribe, voice, or style-creation operations; returns `null` for standard media/text sends. */
export async function runSpecialOp(g: Generation, signal: AbortSignal): Promise<string[] | null> {
  if (g.op && OPS[g.op.id].engine === 'local') {
    await flushFreeSendSave();
    const assetIds = await runLocalOp(g, signal);
    finish(g.id, assetIds, 0);
    return assetIds;
  }
  if (g.planId && ((g.op && ['transcribe', 'voice'].includes(OPS[g.op.id].engine)) || (g.kind === 'text' && g.modelRef === RECRAFT_STYLE_REF))) {
    checkStepAuthorization(g, costAuthorization(g.modelRef, g.settings, requestEstimate(g)));
  }
  if (g.op && OPS[g.op.id].engine === 'transcribe') {
    await runTranscribe(g, signal);
    return [];
  }
  if (g.op && OPS[g.op.id].engine === 'voice') {
    await runCreateVoice(g, signal);
    return [];
  }
  if (g.kind === 'text' && g.modelRef === RECRAFT_STYLE_REF) {
    await runCreateStyle(g, signal);
    return [];
  }
  return null;
}

/** Text-only model + inputs: resolve image-input twin (edit / image-to-video) if one exists. */
export function resolveVariantForInputs(g: Generation): Generation {
  if ((g.kind !== 'image' && g.kind !== 'video') || g.op || (!g.inputs.refs.length && !g.inputs.firstFrame)) return g;
  const cur = modelSummary(g.modelRef);
  const twin = sentModelRef(g.modelRef, g.kind, true);
  if (twin === g.modelRef) return g;
  const before = {
    modelRef: g.modelRef,
    variant: cur ? variantRoute(cur) : 'unknown',
    inputRoles: { references: g.inputs.refs.length, firstFrame: !!g.inputs.firstFrame, lastFrame: !!g.inputs.lastFrame },
  };
  patchGeneration(g.id, { modelRef: twin, modelName: modelSummary(twin)?.name ?? g.modelName, provider: modelSummary(twin)?.provider ?? g.provider });
  const updated = get().generations[g.id];
  recordJourneyEvent({
    journeyId: journeyIdFor(updated.sessionId) ?? updated.sessionId,
    journey: 'variant-inputs',
    event: 'generation.variant_resolved',
    reason: 'late variant resolution',
    sessionId: updated.sessionId,
    planId: updated.planId,
    stepId: updated.stepId,
    generationId: updated.id,
    before,
    after: { modelRef: updated.modelRef, variant: modelSummary(updated.modelRef) ? variantRoute(modelSummary(updated.modelRef)!) : 'unknown', inputRoles: before.inputRoles },
  });
  return updated;
}

/** Classify execution errors/aborts, update generation state (`lostJob`, `remoteJob`, `status`), and rethrow. */
export async function handleExecuteError(
  id: string,
  err: unknown,
  signal: AbortSignal,
  ctx: { localPostSend: boolean; freeSend: boolean; submitted: boolean; onRetry: (id: string) => Promise<string[]> },
): Promise<never> {
  if (err instanceof PriceReviewRequired) {
    patchGeneration(id, { sending: undefined });
    throw err;
  }
  const cur = get().generations[id];
  if (err instanceof SendNotCommittedError) {
    const keepLost = Boolean(cur && !wasFreeSend(cur) && hasUncertainTicketSend(cur));
    patchGeneration(id, { status: 'error', error: err.message, statusText: undefined, finishedAt: Date.now(), lostJob: keepLost, sending: undefined });
    toast(err.message, 'error', 9000, cur?.planId || keepLost ? undefined : {
      label: 'Retry',
      run: () => { void ctx.onRetry(id).catch((e) => { if (!isAbort(e)) toast((e as Error).message, 'error'); }); },
    });
    throw err;
  }
  const remoteJob = keptJob(err, cur?.remoteJob);
  if (isAbort(err) || signal.aborted) {
    const uncertain = Boolean((ctx.localPostSend && !remoteJob) || (cur && !wasFreeSend(cur, ctx.freeSend) && !remoteJob && hasUncertainTicketSend(cur)));
    patchGeneration(id, { status: 'canceled', statusText: undefined, finishedAt: Date.now(), remoteJob, ...(uncertain ? { lostJob: true } : {}), sending: undefined });
    if (cur?.assetIds.length) chargePartial(cur);
    if (ctx.localPostSend) await flushSendSave();
    throw new AbortedError();
  }
  // The connection failed before any job id came back: the request may still have reached the provider.
  const free = cur ? wasFreeSend(cur, ctx.freeSend) : ctx.freeSend;
  const lostJob = (!free && !remoteJob && (Boolean(cur && hasUncertainTicketSend(cur)) || err instanceof NetworkError || (ctx.submitted && isCreditError(err)))) || (ctx.localPostSend && !remoteJob);
  patchGeneration(id, { status: 'error', error: (err as Error).message, statusText: undefined, finishedAt: Date.now(), remoteJob, lostJob, sending: undefined });
  if (ctx.localPostSend) await flushSendSave();
  if (cur?.sent) logEvent('provider-error', { generation: id, model: cur?.modelName, provider: cur?.provider, jobId: remoteJob?.id, message: (err as Error).message, sent: cur.sent });
  throw err;
}
