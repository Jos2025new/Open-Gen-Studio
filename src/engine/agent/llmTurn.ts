import { runCanvasCall } from './canvasCalls';
import { commandCatalog } from './commandCalls';
import { mayStartWork } from '../../lib/writerLock';
import { isAbort } from '../../lib/http';
import { llmCallEstimate, overLimitAccepted } from '../budget';
import { guardLlmBudget, onAgentCredit } from '../credit';
import { loadLlmCatalog } from '../catalog';
import { uid } from '../../lib/id';
import type { ChatMessageMeta } from '../feedMeta';
import type { AgentState, AgentStyle, Workspace } from '../types';
import { SYSTEM_PROMPT } from './context';
import { startTurnLog, type TurnRoute } from './agentUtils';
import { recordMetric, turnClock } from './metrics';
import { autoAnswer, imagesFirst, modelsNeedSettings, sectionsOfParts, settingsForPlan } from './settingsParts';
import { stoppedText } from './stopNotice';
import { untilStopped } from './turnStop';
import { activityLog } from './activityLog';
import { inferChoices } from './userChoice';
import { TOOLS, CAPABILITIES, MUST } from './tools';
import { getActiveMcpTools, type McpToolLookup } from '../mcp/mcpClient';
import { RESEARCH_WEB_TOOL, createWebQueryBudget, markUsedWebSources } from '../webResearch';
import type { ResearchDepth } from '../webResearchTypes';
import { webSearchUnavailableNotice } from './webSearchNotice';
import { agentEngine, feedOfAgent, controllers, turnKey, ending, engineLabel, feedBase, get, keepCommentedPlan, llmCallUsd, messageMeta, notice, patchAgent, presentPlan, rowCanvas, session, setThreadOpen, showQuestions, stopAgent, turnStyle } from './runtimeShared';
import { turnProfile } from '../../store/chatProfiles';
import { agentOf } from './lanes';
import { CONVERTED_CALL, flushToolResults, pushHistory, repairHistory } from './conversation';
import { createTurnGuard, SILENCE_MS, TURN_CAP_MS } from './turnGuard';
import { createTurnUsageTracker } from './turnUsage';
import { runTurnModelCall } from './turnModelCall';
import type { ProposePlanState } from './proposePlanCall';
import { runTurnToolLoop } from './turnToolLoop';
import { autoVersionDraftKits, captureDraftBaseline } from '../libraryHelpers';

/** Direct mode asks nothing and shows no settings card, so those two tools are not offered to the model. */
const DIRECT_HIDDEN_TOOLS = new Set(['ask_questions', 'confirm_settings']);
const PRICE_CATALOG_WAIT_MS = 3000;
const NODE_TOOLS = new Set(['edit_node', 'connect_nodes', 'disconnect_nodes', 'delete_nodes', 'restore_nodes', 'run_nodes', 'read_graph', 'continue_in_canvas']);
const DESIGNER_TOOL_NAMES = new Set(['export_design', 'view_canvas', 'designer_fx', 'continue_in_designer']);
function toolsFor(style: AgentStyle, functions: { nodes: boolean; designer: boolean }) {
  return TOOLS.filter((t) => {
    const name = t.function.name;
    if (style === 'direct' && DIRECT_HIDDEN_TOOLS.has(name)) return false;
    if (name === 'open_board' && !functions.nodes && !functions.designer) return false;
    if (!functions.nodes && NODE_TOOLS.has(name)) return false;
    if (!functions.designer && DESIGNER_TOOL_NAMES.has(name)) return false;
    return true;
  });
}

/** Computes the exact tool list and immutable MCP lookup for one LLM call, failing closed when the model does not support tools. */
export function resolveTurnTools(
  style: AgentStyle,
  functions: { nodes: boolean; designer: boolean },
  modelSupportsTools: boolean,
  mcpServers: ReturnType<typeof get>['settings']['mcpServers'],
  allowMcp = modelSupportsTools,
  webResearchEnabled = false,
): { tools: typeof TOOLS; mcpLookup: McpToolLookup } {
  if (!modelSupportsTools) return { tools: [], mcpLookup: new Map() };
  const mcp = allowMcp ? getActiveMcpTools(mcpServers) : { specs: [], lookup: new Map() };
  return { tools: [...toolsFor(style, functions), ...(webResearchEnabled ? [RESEARCH_WEB_TOOL] : []), ...mcp.specs], mcpLookup: mcp.lookup };
}

let systemCache: string | undefined;
export const agentSystem = () => (systemCache ??= `${MUST}\n\n${CAPABILITIES}\n\n${commandCatalog()}\n\n${SYSTEM_PROMPT}\n\n${MUST}`);

export async function llmTurn(sessionId: string, startWorkspace: Workspace, opts: { route: TurnRoute; textOnly?: boolean; creditRetried?: boolean; budgetPass?: boolean; runId?: string; agentNodeId: string; webQueryBudget?: Partial<Record<ResearchDepth, number>> }): Promise<void> {
  // Canvas can change mid-turn (open_board, continue_in_*).
  let workspace = startWorkspace;
  // Turn stays bound to one agent regardless of what is on screen later.
  const owner = opts.agentNodeId;
  const mine = (): AgentState => agentOf(sessionId, owner);
  const engine = agentEngine(sessionId, owner);
  if (engine.kind !== 'llm' || !mayStartWork()) return;
  const runId = opts.runId ?? uid('turn');
  const title = engineLabel(sessionId, owner);
  const guardBudget = () => guardLlmBudget(sessionId, engine.provider, engine.model, title, () => { if (!session(sessionId)) return; if (mine().busy) { notice(sessionId, workspace, 'The agent is busy. Send again when it finishes.', 'info'); return; } void llmTurn(sessionId, workspace, { ...opts, runId, budgetPass: true }); }, opts.budgetPass);
  const waitForPrice = !opts.budgetPass && !overLimitAccepted(sessionId)
    && get().catalog.llmStatus[engine.provider] !== 'ready' && llmCallEstimate(engine.provider, engine.model).usd == null;
  if (!waitForPrice && !guardBudget()) return;
  const endLog = startTurnLog(sessionId, 'llm', opts.route, runId, { provider: engine.provider, model: engine.model });
  patchAgent(sessionId, { busy: true, phase: 'working' }, owner);
  const log = activityLog(sessionId, rowCanvas(workspace), messageMeta(workspace, {}, sessionId, owner));
  const showThinking = get().settings.agent.showThinking !== false;
  const controller = new AbortController();
  controllers.set(turnKey(sessionId, owner), controller);
  const signal = controller.signal;
  const until = <T,>(work: Promise<T>) => untilStopped(work, signal);
  const clock = turnClock(sessionId);
  const firstOutput = () => recordMetric(sessionId, { type: 'output', ms: clock.elapsed() });
  const planState: ProposePlanState = { planFailures: 0, brokenPlan: undefined, settled: false };
  let lastBlock: string | undefined;
  const turnMeta = (): ChatMessageMeta => messageMeta(workspace, { agent: 'Director', provider: engine.provider, model: engine.model, runId }, sessionId, owner);
  const limitNote = () => notice(sessionId, workspace, `The agent reached the ${TURN_CAP_MS / 60_000} min limit for one turn and was stopped. Retry to continue.`, 'error', {}, turnMeta());
  const usage = createTurnUsageTracker();
  const draftBaseline = captureDraftBaseline(sessionId);
  const guard = createTurnGuard({
    sessionId,
    controller,
    onSilence: () => log.action({ icon: 'fix', label: `Still working — no answer for ${SILENCE_MS / 1000} s` }),
    onLimitNote: limitNote,
    onFinish: (outcome, errorInfo) => {
      keepCommentedPlan(sessionId, owner);
      endLog(outcome, errorInfo);
      log.end();
      clock.end();
      patchAgent(sessionId, { busy: false, phase: undefined, waiting: undefined }, owner);
      if (controllers.get(turnKey(sessionId, owner)) === controller) controllers.delete(turnKey(sessionId, owner));
      void autoVersionDraftKits(sessionId, draftBaseline, workspace === 'designer' ? 'designer' : workspace === 'node' ? 'nodes' : 'studio', (name, reason) => notice(sessionId, workspace, `Could not auto-save kit "${name}": ${reason}`, 'error', undefined, turnMeta()));
    },
  });
  ending.set(controller, () => guard.cancel(() => notice(sessionId, workspace, 'Stopped.', 'info', undefined, turnMeta())));
  guard.armSilence();
  try {
    const catalog = loadLlmCatalog(engine.provider);
    const hasConsentedMcp = Boolean(get().settings.mcpServers?.some((s) => s.consented));
    const waitForCatalog = waitForPrice || (get().catalog.llmStatus[engine.provider] !== 'ready' && (engine.provider === 'local_gateway' || hasConsentedMcp));
    if (waitForCatalog) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const deadline = new Promise<void>(resolve => { timeout = setTimeout(resolve, PRICE_CATALOG_WAIT_MS); });
        await until(Promise.race([catalog, deadline]));
      } finally {
        clearTimeout(timeout);
      }
      if (!session(sessionId) || !mayStartWork() || (waitForPrice && !guardBudget())) { guard.setOutcome('canceled'); return; }
    }
    let roundBacks = 0;
    let untrustedWeb = false;
    const webBudget = createWebQueryBudget('quick', opts.webQueryBudget);
    for (let iteration = 0; iteration < 5; iteration++) {
      if (guard.checkOverCap()) return;
      if (iteration > 0 && !guardBudget()) { guard.setOutcome('canceled'); return; }
      const activeModel = get().catalog.llm[engine.provider]?.find((m) => m.id === engine.model);
      const supportsTools = activeModel?.tools !== false;
      // Fail-closed for MCP tools on local_gateway if the model metadata hasn't confirmed tool support yet.
      const allowMcp = !untrustedWeb && supportsTools && (engine.provider !== 'local_gateway' || activeModel?.tools === true);
      const webResearchEnabled = Boolean(get().composer.webResearch);
      if (iteration === 0 && webResearchEnabled && !supportsTools) {
        const msg = webSearchUnavailableNotice({ provider: engine.provider, model: engine.model, modelName: activeModel?.name, reason: 'no-tools' });
        notice(sessionId, workspace, msg.text, 'info', undefined, { runId }, { detail: msg.detail });
      }
      const { tools: turnTools, mcpLookup } = resolveTurnTools(
        turnStyle(sessionId, owner),
        turnProfile(get(), sessionId, agentOf(sessionId, owner).draft?.request).functions,
        supportsTools,
        get().settings.mcpServers,
        allowMcp,
        webResearchEnabled,
      );
      const callOutcome = await runTurnModelCall({
        sessionId,
        owner,
        workspace,
        runId,
        wrapUp: opts.route === 'wrap-up',
        creditRetried: opts.creditRetried,
        budgetPass: opts.budgetPass,
        engine,
        system: agentSystem(),
        tools: turnTools,
        showThinking,
        signal,
        until,
        log,
        clockElapsed: () => clock.elapsed(),
        firstOutput,
        turnMeta,
        guard,
        usage,
        deps: {
          mine,
          get,
          session,
          patchAgent,
          pushHistory,
          repairHistory,
          convertedCallPrefix: CONVERTED_CALL,
          notice,
          messageMeta,
          feedBase,
          engineLabel,
          llmCallUsd,
          onAgentCredit,
          retryWithCredit: () => llmTurn(sessionId, workspace, { ...opts, runId, budgetPass: false, creditRetried: true }),
          onBudgetBlocked: () => { guardBudget(); },
        },
      });
      if (callOutcome.stop) {
        if (callOutcome.retryTurn) return callOutcome.retryTurn;
        if (untrustedWeb) {
          const lastMsg = mine().history.at(-1);
          if (lastMsg?.role === 'assistant' && typeof lastMsg.content === 'string' && lastMsg.content.trim()) {
            markUsedWebSources(sessionId, runId, lastMsg.content);
          }
        }
        return;
      }
      if (untrustedWeb && callOutcome.result.text.trim()) {
        markUsedWebSources(sessionId, runId, callOutcome.result.text);
      }

      const loopOutcome = await runTurnToolLoop({
        sessionId,
        owner,
        workspace,
        onWorkspace: (next) => { workspace = next; },
        textOnly: opts.textOnly,
        result: callOutcome.result,
        textItemId: callOutcome.textItemId,
        hasTextBubble: callOutcome.hasTextBubble,
        mcpLookup,
        untrustedWeb,
        webBudget,
        onUntrustedWeb: () => { untrustedWeb = true; },
        until,
        signal,
        log,
        clockElapsed: () => clock.elapsed(),
        turnMeta,
        guard,
        usage,
        planState,
        deps: {
          mine,
          get,
          feedOfAgent,
          patchAgent,
          pushHistory,
          notice,
          rowCanvas,
          feedBase,
          setThreadOpen,
          showQuestions,
          flushToolResults,
          inferChoices,
          imagesFirst,
          sectionsOfParts,
          autoAnswer,
          modelsNeedSettings,
          settingsForPlan,
          presentPlan,
          runCanvasCall,
          getLastBlock: () => lastBlock,
          setLastBlock: (next) => { lastBlock = next; },
          stopTurn: stopAgent,
        },
      });
      workspace = loopOutcome.workspace;
      if (loopOutcome.roundBack && roundBacks < 2) { roundBacks++; iteration--; }
      if (loopOutcome.stop) return;
    }
    guard.setOutcome('error');
    notice(sessionId, workspace, stoppedText(lastBlock), 'error', undefined, usage.takePendingMeta(turnMeta(), false));
  } catch (err) {
    if (!isAbort(err)) throw err; // Stop during a tool: finish() already ended the turn
  } finally {
    // No revision came (text, questions, an error, a stop): the commented plan waits as it was (see finish).
    guard.finish();
  }
}
