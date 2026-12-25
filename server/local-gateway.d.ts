export type LoopbackValidationResult =
  | { ok: true; url: URL }
  | { ok: false; error: string };

export function validateLoopbackGatewayUrl(rawUrl: string): LoopbackValidationResult;
export function handleLocalGatewayProxy(req: unknown, res: unknown): Promise<void>;
