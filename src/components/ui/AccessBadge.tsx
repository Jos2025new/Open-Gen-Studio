import type { AccessKind } from '../../engine/accessTypes';
import { isFreeLlmModel as isFreeProviderLlmModel } from '../../engine/providers/openrouterFree';
import type { LlmProviderId } from '../../engine/types';
import './AccessBadge.css';

export const ACCESS_LABELS: Record<AccessKind, string> = {
  subscription: 'Subscription',
  free: 'Free',
  api: 'API',
  local: 'Local',
};

const ACCESS_TIPS: Record<AccessKind, string> = {
  subscription: 'Included via a connected subscription account',
  free: 'Free tier or free credits',
  api: 'Pay-per-use API key',
  local: 'Runs locally on this computer or via a local gateway',
};

/** True when a model is explicitly marked or priced as free ($0/$0, :free, or openrouter/free). */
export function isFreeLlmModel(model?: { id: string; inputPrice?: number; outputPrice?: number }): boolean {
  if (!model) return false;
  return isFreeProviderLlmModel('openrouter', model);
}

/** Maps an LLM provider and optional model metadata to its user-facing access pill kind. */
export function accessKindForLlm(
  provider: LlmProviderId | 'offline',
  model?: { id: string; inputPrice?: number; outputPrice?: number },
): AccessKind {
  if (provider === 'offline' || provider === 'local_gateway') return 'local';
  if (provider === 'host_account') return 'subscription';
  if (provider === 'nvidia') return 'free';
  if (provider === 'openrouter' && isFreeLlmModel(model)) return 'free';
  return 'api';
}

/** Compact, accessible pill identifying how a model or provider is accessed. */
export function AccessBadge({
  kind,
  className,
  tip,
}: {
  kind: AccessKind;
  className?: string;
  tip?: string;
}) {
  const label = ACCESS_LABELS[kind];
  return (
    <span
      className={`access-badge is-${kind}${className ? ` ${className}` : ''}`}
      data-access={kind}
      data-tip={tip ?? ACCESS_TIPS[kind]}
      aria-label={`Access: ${label}`}
    >
      {label}
    </span>
  );
}
