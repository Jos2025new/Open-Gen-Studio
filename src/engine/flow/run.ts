import { parseRef } from '../planRef';
import { mentionSubjects } from '../params';
import { derivedRefErrors } from '../schemaGuard';
import { ensureSchema, isConnected, PICKABLE_VIDEO_OPS, isVideoUpscaler, opModelFor } from '../catalog';
import { nodePreviewInputProblem, nodePreviewRefs } from '../planSteps/graph';
import { isStepKind } from '../planSteps/inspect';
import { nodeRequest, stable } from './freshness';
import { dynamicSendFingerprint, resolveSendPlan, sendFingerprint } from '../sendInputs';
import { stepSendSpec } from '../planSteps/sendSpec';
import { rememberNodeRequest, requestContext } from './result';
import { lockedNodes, lockNodes, lockAssets, writingNodes } from './locks';
import { uid } from '../../lib/id';
import { executeSteps, estimateSteps } from '../executor';
import { OPS } from '../ops';
import type { Estimate, Graph, PlanStep } from '../types';
import { toast, useStore } from '../../store/store';
import { graphToSteps } from './graph';
import { budgetProblemForSteps, consumeOnce, passActiveFor, type BudgetPass } from '../budget';
import { mentionableSubjects } from '../libraryTypes';
import { closeTicket, stepCapsFromMap, storeTickets, ticketPassFromEstimate } from '../money/storeBridge';
import { createTicket, isFreePrice, priceFromEstimate } from '../money/ticket';
import { applyEdit } from '../nodecore/edit';
import { coreSignature, runProblems } from '../nodecore/guard';
import { ignoredRunCable, resolveInputs, storeEnv } from '../nodecore/resolver';

const get = useStore.getState;

/** The model and settings each tool node runs with: what the confirmation prices and what the send uses. */
function nodeOperationsOf(context: ReturnType<typeof requestContext>, graph: Graph, ids: string[]) {
  return Object.fromEntries(ids.map((id) => [id, context.operation(graph.nodes.find((n) => n.id === id)!)]));
}

export interface NodeRunPreview {
  estimate: Estimate;
  perStep?: Record<string, Estimate>;
  count: number;
  errors: string[];
  runIds: string[];
  steps: PlanStep[];
  signature: string;
  inputIds: string[];
  sendAssets?: string[];
  stepFingerprints?: Record<string, string>;
}

export function previewRun(sessionId: string, targets: string[], force = true, frozenRunIds?: readonly string[]): NodeRunPreview {
  const st = get();
  const graph = st.sessions[sessionId].graph;
  const context = requestContext(sessionId);
  const lib = mentionableSubjects(st.library);
  const run = graphToSteps(graph, targets, st.generations, { force, library: lib, ...context, ...(frozenRunIds ? { frozenRunIds } : {}) });
  const env = storeEnv();
  const inputs = new Set(run.runIds);
  const visit = (id: string) => {
    const n = graph.nodes.find((n) => n.id === id);
    const subjects = n && 'subjects' in n.data ? (n.data.subjects ?? []).filter((s) => !s.from.startsWith('asset:')).map((s) => s.from.split('#')[0]) : [];
    const linked = n ? resolveInputs(graph, n, env).flatMap((i) => (!i.from || i.broken || ignoredRunCable(i) ? [] : [i.from])) : [];
    for (const source of [...linked, ...subjects]) if (!inputs.has(source)) { inputs.add(source); visit(source); }
  };
  run.runIds.forEach(visit);
  const errors = [...run.errors, ...runProblems(graph, run.runIds, env)];
  for (const id of inputs) {
    const n = graph.nodes.find((n) => n.id === id);
    if (!n) { errors.push(`Missing input node: ${id}.`); continue; }
    // The plan checks persisted attempts for writes. In-memory write locks also protect live inputs.
    const busy = `“${n.data.title}” is already running.`;
    if ((run.runIds.includes(id) ? lockedNodes(sessionId) : writingNodes(sessionId)).has(id) && !errors.includes(busy)) errors.push(busy);
    // A required field left empty stops the run before any provider is called (every operation, from its field list).
    if (n.data.kind === 'tool' && run.runIds.includes(id)) for (const f of OPS[n.data.op].fields ?? []) {
      const v = n.data.params[f.key];
      if (f.required && (v == null || (typeof v === 'string' && !v.trim()))) errors.push(`“${n.data.title}”: “${f.label}” is required.`);
    }
    if (n.data.kind === 'tool' && n.data.op === 'video_upscale') {
      const ref = typeof n.data.params._modelRef === 'string' ? n.data.params._modelRef : opModelFor('video_upscale').ref;
      if (!st.catalog.models[ref] || !isVideoUpscaler(st.catalog.models[ref]) || !isConnected(st.catalog.models[ref].provider)) errors.push(`“${n.data.title}”: choose an available dedicated video upscaler.`);
      errors.push(...derivedRefErrors([ref]));
    }
    if (n.data.kind === 'asset' && (!n.data.assetId || !st.assets[n.data.sketchAssetId ?? n.data.assetId])) errors.push(`“${n.data.title}” needs an available asset.`);
    if ('sketchAssetId' in n.data && n.data.sketchAssetId && !st.assets[n.data.sketchAssetId]) errors.push(`“${n.data.title}”: the Sketch asset is missing.`);
  }
  for (const step of run.steps) {
    for (const ref of nodePreviewRefs(step)) {
      if (ref.startsWith('asset:') && !st.assets[ref.slice(6)]) errors.push(`${step.title}: an input asset was deleted.`);
    }
    if (!('modelRef' in step)) continue;
    const schema = st.catalog.schemas[step.modelRef];
    if (!schema) continue;
    const node = graph.nodes.find((n) => n.id === step.id)!;
    const request = nodeRequest(graph, node, st.generations, lib, context);
    const subjects = 'subjects' in request ? request.subjects ?? [] : [];
    if (subjects.some((s) => !step.nodeSubjects?.some((b) => b.name === s.name && !b.from.startsWith('asset:')) && (!s.frontal || !st.assets[s.frontal]))) errors.push(`${step.title}: a mentioned subject needs an available image.`);
    const problem = nodePreviewInputProblem(step, schema, subjects.length, (ref) =>
      ref.startsWith('asset:') ? st.assets[ref.slice(6)]?.kind : graph.nodes.find((n) => n.id === ref.split('#')[0])?.data.kind);
    if (problem) errors.push(`${step.title}: ${problem}`);
  }
  errors.push(...derivedRefErrors(run.steps.flatMap((s) => ('modelRef' in s ? [s.modelRef] : isStepKind(s, 'op') && typeof s.params._modelRef === 'string' ? [s.params._modelRef] : []))));
  const nodeOperations = nodeOperationsOf(context, graph, run.runIds);
  const { total, perStep } = estimateSteps(run.steps, nodeOperations);
  const sendFingerprints: Record<string, string> = {}, stepFingerprints: Record<string, string> = {}, sendAssets = new Set<string>();
  for (const step of run.steps) {
    const { spec, dynamic } = stepSendSpec(step, run.steps, nodeOperations, st);
    if (!spec) { sendFingerprints[step.id] = stable(isStepKind(step, 'text') ? { kind: 'text', text: step.text } : step); continue; }
    const plan = resolveSendPlan(spec, st);
    sendFingerprints[step.id] = sendFingerprint(plan, st);
    stepFingerprints[step.id] = dynamic ? dynamicSendFingerprint(plan, st) : sendFingerprint(plan, st, { ignoreSeed: true });
    plan.assetIds.forEach((id) => sendAssets.add(id));
  }
  const requests = [...inputs].map((id) => {
    const n = graph.nodes.find((n) => n.id === id);
    if (!n) return [id, 'missing']; // already reported as an error above
    return [id, 'outputIndex' in n.data ? n.data.outputIndex : undefined, n.data.kind === 'text' ? n.data.text : n.data.kind === 'asset' ? n.data.sketchAssetId ?? n.data.assetId : nodeRequest(graph, n, st.generations, lib, context)];
  });
  return { estimate: total, perStep, count: run.runIds.length, errors, runIds: run.runIds, steps: run.steps, inputIds: [...inputs], sendAssets: [...sendAssets].sort(), stepFingerprints, signature: stable({ requests, send: sendFingerprints, steps: run.steps.map(({ title: _title, ...s }) => s), total, core: coreSignature(graph, [...inputs]) }) };
}

export async function prepareNodeRun(sessionId: string, targets: string[], force = true, frozenRunIds?: readonly string[]): Promise<NodeRunPreview> {
  // Older materialized plans kept their identity sources only on the plan card.
  const session = get().sessions[sessionId];
  for (const n of session.graph.nodes) {
    if (!('prompt' in n.data) || n.data.subjects !== undefined || !n.planId) continue;
    const item = session.feed.find((f) => f.type === 'plan' && f.plan.id === n.planId);
    if (item?.type !== 'plan') continue;
    const prompt = n.data.prompt;
    const subjects = (item.plan.subjects ?? []).filter((s) => mentionSubjects(prompt, [{ id: s.name, name: s.name }]).ids.length).map((s) => {
      const p = parseRef(s.from);
      return { ...s, from: p?.type === 'step' ? `${n.planId}_${p.id}${p.index ? `#${p.index + 1}` : ''}` : s.from };
    });
    if (subjects.length) applyEdit({ session: sessionId, op: { op: 'set', node: n.id, patch: { subjects } } });
  }
  const preview = previewRun(sessionId, targets, force, frozenRunIds);
  if (preview.errors.length) return preview;
  const refs = preview.steps.flatMap((s) => ('modelRef' in s ? [s.modelRef] : isStepKind(s, 'op') ? [PICKABLE_VIDEO_OPS.includes(OPS[s.op].engine) && typeof s.params._modelRef === 'string' ? s.params._modelRef : opModelFor(OPS[s.op].engine).ref] : []));
  await Promise.all([...new Set(refs)].filter(Boolean).map((ref) => ensureSchema(ref)));
  // Freeze the resolved runIds from the reviewed preview so loading schemas never expands hidden ancestors.
  return previewRun(sessionId, targets, force, frozenRunIds ?? preview.runIds);
}

/** Revalidate the reviewed version before taking the lock or spending. */
export async function runNodes(sessionId: string, targets: string[], approved?: NodeRunPreview, force = true,
  onState?: import('../executor').ExecContext['onState'], budgetPass?: BudgetPass, commandTicketId?: string): Promise<import('../executor').ExecResult | null> {
  const preview = await prepareNodeRun(sessionId, targets, force, approved?.runIds.length ? approved.runIds : undefined);
  if (approved && preview.signature !== approved.signature) return null;
  if (preview.errors.length) { toast(preview.errors[0], 'error'); return null; }
  const passPrefix = budgetPass?.kind === 'ticket' && budgetPass.stepKey ? `${budgetPass.stepKey}:` : '';
  const problem = budgetProblemForSteps(preview.estimate, preview.perStep, sessionId, budgetPass, passPrefix);
  if (problem) { toast(problem, 'error'); return null; }
  if (!preview.count) return { outputs: new Map(), failed: [], skipped: [], waiting: [] };
  const hadPass = passActiveFor(budgetPass, sessionId, preview.estimate);
  consumeOnce(budgetPass, preview.estimate);
  const price = priceFromEstimate(preview.estimate);
  const commandTicket = commandTicketId ? storeTickets.get(commandTicketId) : undefined;
  const approvalTicketId = isFreePrice(price) ? undefined : commandTicket?.id ?? `nr:${uid('run')}`;
  if (approvalTicketId) {
    storeTickets.put(commandTicket ? {
      ...commandTicket,
      scope: { ...commandTicket.scope, nodeIds: [...new Set([...commandTicket.scope.nodeIds ?? [], ...preview.runIds])] },
    } : createTicket({
      id: approvalTicketId, sessionId, kind: 'node_run',
      scope: { nodeIds: preview.runIds, steps: preview.steps, signature: preview.signature },
      price, pass: hadPass ? ticketPassFromEstimate(preview.estimate, stepCapsFromMap(preview.perStep, 'node:')) : undefined,
    }));
  }
  const release = lockNodes(sessionId, preview.runIds, preview.inputIds);
  // The run works on the graph as it was when it started: edits made meanwhile apply to the next run.
  const startGraph: Graph = get().sessions[sessionId].graph;
  const library = structuredClone(mentionableSubjects(get().library));
  const context = requestContext(sessionId);
  const nodeOperations = nodeOperationsOf(context, startGraph, preview.runIds);
  const releaseAssets = lockAssets(preview.sendAssets ?? []);
  try {
    const result = await executeSteps(preview.steps, {
      sessionId, workspace: 'node', origin: 'node', approvalTicketId, nodeLock: release, nodeLibrary: library, nodeOperations,
      stepFingerprints: preview.stepFingerprints,
      ...(passPrefix ? { passStepPrefix: passPrefix } : {}),
      onState: (stepId, state, info) => {
        if (info?.generationId) rememberNodeRequest(info.generationId, startGraph, library, context);
        onState?.(stepId, state, info);
      },
    });
    if (result.failed.length) toast(`${result.failed.length} node(s) failed: ${result.failed[0].error}`, 'error');
    return result;
  } finally {
    if (approvalTicketId && !commandTicket) closeTicket(approvalTicketId);
    releaseAssets();
    release();
  }
}
