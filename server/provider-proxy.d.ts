export const KEYED_HOSTS: Record<string, string>;
export function authHeaders(provider: string, key: string): Record<string, string>;
export function classifyProxyCause(err: unknown): string;
export function handleProxy(
  req: unknown,
  res: unknown,
  keys: { get(provider: string): Promise<string | null> },
  opts?: { onLog?: (entry: Record<string, unknown>) => void },
): Promise<void>;
