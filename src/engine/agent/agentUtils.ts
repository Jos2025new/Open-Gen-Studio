import { uid } from '../../lib/id';
import { logEvent } from '../../lib/log';
import { getWriterState, mayStartWork } from '../../lib/writerLock';
import { useStore } from '../../store/store';
import { contrastLine } from '../contrast';
import type { Session } from '../types';
import { threadOf } from './lanes';

/** "image 1024×768", "video 1280×720 5.0s", "audio 12.4s". */
export function assetShape(a: { kind: string; width: number; height: number; duration?: number }): string {
  const secs = a.duration ? ` ${a.duration.toFixed(1)}s` : '';
  return a.kind === 'audio' ? `audio${secs}` : `${a.kind} ${a.width}×${a.height}${secs}`;
}

/** The same JSON whatever the key order or spacing, to tell a repeated payload from a changed one. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

/** Resolve intent once; a comparison chooses models for this request, never a new session default. */
export function modelPriority(p: { picked?: string; session?: string; composer?: string; proposed?: string; userRequested?: boolean; comparison?: boolean }): { modelRef: string | undefined; reason: string } {
  if (p.picked) return { modelRef: p.picked, reason: 'card' };
  if (p.proposed && p.comparison) return { modelRef: p.proposed, reason: 'comparison' };
  if (p.proposed && p.userRequested) return { modelRef: p.proposed, reason: 'user request' };
  if (p.session) return { modelRef: p.session, reason: 'session' };
  return { modelRef: p.composer, reason: 'composer' };
}

/** The context line when the session's latest user message asks for a contrast level. */
export function contrastLines(session: Session): string[] {
  const last = [...session.feed].reverse().find((f) => f.type === 'user');
  const line = last?.type === 'user' ? contrastLine(last.text) : undefined;
  return line ? [line] : [];
}

/** Whether the agent takes a message now: the session exists, is not busy and this tab holds the writer lock. Read fresh from the store (the same test sendAgentMessage makes, synchronously). */
export function agentAccepts(sessionId: string, agentNodeId: string): boolean {
  const s = useStore.getState().sessions[sessionId];
  // The agent addressed decides, not the one on screen: A at work does not stop a message to B.
  const a = threadOf(s, agentNodeId);
  // A message is new work: with another tab asking for the lock it waits, even if some other agent is still finishing (`mayStartWork` lets that one continue its own turn).
  return Boolean(s) && Boolean(agentNodeId) && !a?.busy && mayStartWork() && !getWriterState().requested;
}

export type TurnRoute = 'new' | 'plan-comment' | 'answers' | 'skip' | 'settings-reply' | 'settings-confirm' | 'retry' | 'wrap-up';
export type TurnOutcome = 'plan' | 'questions' | 'settings' | 'text' | 'empty' | 'error' | 'canceled' | 'cut';
export interface TurnLogMeta { provider?: string; model?: string }
export interface TurnEndExtra { status?: number; errorCode?: string; cause?: string }

/** One line when an agent turn starts and one when it ends, with the same id: who answered and how it ended. Never content. */
export function startTurnLog(
  session: string,
  engine: 'llm' | 'offline',
  route: TurnRoute,
  turn = uid('turn'),
  meta?: TurnLogMeta,
): (outcome: TurnOutcome, extra?: TurnEndExtra) => void {
  const at = Date.now();
  const baseMeta = {
    ...(meta?.provider ? { provider: meta.provider } : {}),
    ...(meta?.model ? { model: meta.model } : {}),
  };
  logEvent('agent', { event: 'turn-start', turn, session, engine, route, ...baseMeta });
  return (outcome, extra) => logEvent('agent', {
    event: 'turn-end',
    turn,
    session,
    outcome,
    ms: Date.now() - at,
    ...baseMeta,
    ...(extra?.status !== undefined ? { status: extra.status } : {}),
    ...(extra?.errorCode ? { errorCode: extra.errorCode } : {}),
    ...(extra?.cause ? { cause: extra.cause } : {}),
  });
}
