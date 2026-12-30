import { logEvent } from '../../lib/log';
import type { TurnEndExtra, TurnOutcome } from './agentUtils';

export const SILENCE_MS = 60_000;
export const TURN_CAP_MS = 5 * 60_000;
/** Past this, append one warning for this turn (a running stream cannot be interrupted). */
const HURRY_MS = 50_000;
const HURRY_NOTE =
  '<system_warning>For this agent turn only, until the next user request: the user has been waiting over 50 seconds. Be brief. If you have the answer, give it now; if you need a tool, call it now; if you cannot do it, say so in one sentence. Do not deliberate further.</system_warning>';

export interface TurnGuard {
  turnStart: number;
  isDone: () => boolean;
  isCut: () => boolean;
  setOutcome: (next: TurnOutcome, errorInfo?: TurnEndExtra) => void;
  armSilence: () => void;
  checkOverCap: () => boolean;
  takeHurryNote: () => string | undefined;
  finish: (say?: () => void) => void;
  cancel: (say: () => void) => void;
  handleAbort: (sayStopped: () => void) => void;
}

const activeGuards = new Map<string, Set<{ pause: () => void; resume: () => void }>>();

/** Pauses turn silence/hurry/cap timers for a session while waiting on explicit user consent in a chat card. */
export function pauseTurnGuards(sessionId: string): void {
  for (const g of activeGuards.get(sessionId) ?? []) g.pause();
}

/** Resumes turn timers once the user responds to a consent/approval card. */
export function resumeTurnGuards(sessionId: string): void {
  for (const g of activeGuards.get(sessionId) ?? []) g.resume();
}

/** Manages the silence watchdog, 5-minute turn cap, hurry warning, and once-only turn cleanup. */
export function createTurnGuard(opts: {
  sessionId: string;
  controller: AbortController;
  onSilence: () => void;
  onLimitNote: () => void;
  onFinish: (outcome: TurnOutcome, errorInfo?: TurnEndExtra) => void;
}): TurnGuard {
  const turnStart = Date.now();
  let pausedAt: number | null = null;
  let pausedMs = 0;
  let pauseDepth = 0;
  let outcome: TurnOutcome = 'text';
  let errorInfo: TurnEndExtra | undefined;
  let hurryNoted = false;
  // If nothing comes out for a minute the activity block says so (Stop is in the composer); output re-arms it.
  // The five-minute cap is the only thing that ends a turn by force (T3).
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let capTimer: ReturnType<typeof setTimeout> | undefined;
  let armedAt = 0;
  let cutTurn = false;
  let done = false;

  const elapsedMs = () => {
    const activePause = pausedAt != null ? Date.now() - pausedAt : 0;
    return Math.max(0, Date.now() - turnStart - pausedMs - activePause);
  };

  const armSilence = () => {
    const now = Date.now();
    if (done || pauseDepth > 0) return;
    if (now - armedAt < 5_000) return; // a stream of deltas must not churn timers
    armedAt = now;
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(opts.onSilence, SILENCE_MS);
  };

  const cut = () => {
    cutTurn = true;
    outcome = 'cut';
    errorInfo = { errorCode: 'turn_cap', cause: `Turn reached ${TURN_CAP_MS / 60_000} min limit` };
    logEvent('agent', { session: opts.sessionId, event: 'turn-cut', limit: 'turn', ms: TURN_CAP_MS });
    opts.controller.abort();
    finish(opts.onLimitNote);
  };

  const armCap = () => {
    clearTimeout(capTimer);
    const remaining = Math.max(1, TURN_CAP_MS - elapsedMs());
    capTimer = setTimeout(cut, remaining);
  };

  const handle = {
    pause: () => {
      if (done) return;
      pauseDepth++;
      if (pauseDepth === 1) {
        pausedAt = Date.now();
        clearTimeout(silenceTimer);
        clearTimeout(capTimer);
      }
    },
    resume: () => {
      if (done || pauseDepth === 0) return;
      pauseDepth--;
      if (pauseDepth === 0 && pausedAt != null) {
        pausedMs += Date.now() - pausedAt;
        pausedAt = null;
        armedAt = 0;
        armCap();
        armSilence();
      }
    },
  };
  let set = activeGuards.get(opts.sessionId);
  if (!set) { set = new Set(); activeGuards.set(opts.sessionId, set); }
  set.add(handle);

  // The end of the turn, once: Stop and the cap call it; the turn's own exit finds it done and leaves a newer turn alone.
  const finish = (say?: () => void) => {
    if (done) return;
    done = true;
    activeGuards.get(opts.sessionId)?.delete(handle);
    if (activeGuards.get(opts.sessionId)?.size === 0) activeGuards.delete(opts.sessionId);
    say?.();
    clearTimeout(silenceTimer);
    clearTimeout(capTimer);
    opts.onFinish(outcome, errorInfo);
  };

  armCap();

  return {
    turnStart,
    isDone: () => done,
    isCut: () => cutTurn,
    setOutcome: (next, info) => { outcome = next; errorInfo = info; },
    armSilence,
    checkOverCap: () => {
      if (!cutTurn && elapsedMs() <= TURN_CAP_MS) return false;
      if (!cutTurn) logEvent('agent', { session: opts.sessionId, event: 'turn-cut', limit: 'turn', ms: elapsedMs() });
      outcome = 'cut';
      opts.onLimitNote();
      return true;
    },
    takeHurryNote: () => {
      if (hurryNoted || elapsedMs() <= HURRY_MS) return undefined;
      hurryNoted = true;
      return HURRY_NOTE;
    },
    finish,
    cancel: (say) => {
      outcome = 'canceled';
      finish(say);
    },
    handleAbort: (sayStopped) => {
      // Stop and the cap already said so and ended the turn; this is an abort from elsewhere.
      outcome = cutTurn ? 'cut' : 'canceled';
      if (!done) (cutTurn ? opts.onLimitNote : sayStopped)();
    },
  };
}
