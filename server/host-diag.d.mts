export interface HostPolicy {
  keyedHosts: Record<string, string>;
  providers: string[];
  mediaDomains: string[];
  mediaExactHosts: string[];
}

export const HOST_POLICY: HostPolicy;
export const POLICY_HASH: string;
export function markHostReady(ms: number): void;
export function recordDiagEvent(ev: {
  op: string;
  kind: string;
  code: string;
  status?: number;
  ms?: number;
}): void;
export function capabilitiesPayload(overrides?: Record<string, boolean>): Record<string, unknown>;
export function diagPayload(): Record<string, unknown>;
