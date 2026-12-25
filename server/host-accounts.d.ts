export type HostAccountId = 'antigravity' | 'codex' | 'claude';
export type HostAccountStatus = 'available' | 'login_required' | 'expired' | 'not_detected';

export interface HostAccountProbe {
  id: HostAccountId;
  label: string;
  runtime: string;
  status: HostAccountStatus;
  detail: string;
  version?: string;
}

export interface HostAccountsHandlerDeps {
  execFileFn?: (...args: unknown[]) => unknown;
  spawnFn?: (...args: unknown[]) => unknown;
  timeoutMs?: number;
  probeTimeoutMs?: number;
}

export type HostAccountsHandler = ((req: unknown, res: unknown, path: string) => Promise<void>) & {
  probeHostAccount: (id: HostAccountId) => Promise<HostAccountProbe>;
};

export const ALLOWED_ACCOUNTS: readonly HostAccountId[];
export function createHostAccountsHandler(opts?: HostAccountsHandlerDeps): HostAccountsHandler;
export function probeHostAccount(id: HostAccountId): Promise<HostAccountProbe>;
export function handleHostAccounts(req: unknown, res: unknown, path: string): Promise<void>;
