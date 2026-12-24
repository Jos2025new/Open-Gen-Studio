export const IMPORT_MAX_ZIP_BYTES: number;
export const IMPORT_MAX_ENTRIES: number;
export const IMPORT_MAX_ENTRY_BYTES: number;
export const IMPORT_MAX_TOTAL_BYTES: number;

export function parseAndValidateZip(
  buf: Buffer,
  opts?: { SAFE?: RegExp; maxEntries?: number; maxEntryBytes?: number; maxTotalBytes?: number },
): Array<{ kind: string; clean: string; root?: boolean; ns?: string; file?: string; method: number; expectedCrc: number; uncompSize: number; dataStart: number; dataEnd: number }>;

export function handleImport(args: {
  req: unknown;
  dir: string;
  send: (status: number, data?: string | Uint8Array, type?: string) => void;
  serialState: <T>(fn: () => Promise<T>) => Promise<T>;
  resetSqlite?: () => void;
  SAFE?: RegExp;
  opts?: {
    maxZipBytes?: number;
    maxEntries?: number;
    maxEntryBytes?: number;
    maxTotalBytes?: number;
    beforeActivate?: (info: { dir: string; stageDir: string; backupDir: string | null }) => Promise<void> | void;
  };
}): Promise<void>;
