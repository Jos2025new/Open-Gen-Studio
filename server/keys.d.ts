export const PROVIDERS: string[];
export const ENV_KEY_VARS: Record<string, string[]>;
export const KEY_MARKER: string;
export function maskOf(key: string): string;
export function isMarker(v: unknown): boolean;
export function sanitizeMcpServers(obj: unknown, opts?: { revokeConsent?: boolean }): boolean;
export function sanitizeSettingsKeys(obj: unknown): boolean;
export function sanitizeKeysInText(text: string, nestedState?: boolean): string;
export interface EnvKeyCandidate {
  provider: string;
  envVar: string;
  last4: string;
  alreadySaved: boolean;
  sameAsSaved: boolean;
}
export function probeEnvKeys(
  env?: Record<string, string | undefined>,
  keyStore?: { get(provider: string): Promise<string | null> } | null,
): Promise<{ detected: EnvKeyCandidate[] }>;
export function importEnvKeys(
  env: Record<string, string | undefined>,
  keyStore: ReturnType<typeof createKeyStore>,
  requestedProviders?: string[] | null,
): Promise<{
  imported: Array<{ provider: string; envVar: string; mask: string; where: 'keyring' | 'file' }>;
  skipped: string[];
  providers: Record<string, { set: boolean; last4?: string; where?: string }>;
  warning: string;
}>;
export function createKeyStore(dir: string, opts?: { tool?: string }): {
  get(provider: string): Promise<string | null>;
  set(provider: string, key: string): Promise<'keyring' | 'file' | null>;
  remove(provider: string): Promise<void>;
  status(): Promise<{ providers: Record<string, { set: boolean; last4?: string; where?: string }>; warning: string }>;
  migrate(): Promise<{ migrated: string[]; backups: string[]; failed: string[] }>;
};
export function sharedKeyStore(dir: string): ReturnType<typeof createKeyStore>;
