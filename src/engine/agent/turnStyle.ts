import { agentStyleFor } from '../../store/chatProfiles';
import { useStore } from '../../store/store';
import type { AgentStyle } from '../types';
import { agentOf, resolveOwner } from './lanes';

/** Mode of the profile for this turn (session, project, or `@Name`), else the composer. */
export function turnStyle(sessionId: string, owner?: string): AgentStyle {
  const id = owner ?? resolveOwner(sessionId);
  return agentStyleFor(useStore.getState(), sessionId, agentOf(sessionId, id).draft?.request);
}
