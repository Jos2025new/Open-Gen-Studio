import type { Connect } from 'vite';

export declare const PROXY_PREFIXES: ReadonlyArray<readonly [string, string]>;
export declare const MAX_MEDIA_BYTES: number;
export declare const MAX_STATIC_PROXY_BYTES: number;
export declare function readBodyWithLimit(upstream: Response, maxBytes: number): Promise<{ body: Uint8Array } | { tooLarge: true }>;
export declare const mediaRelayMiddleware: Connect.NextHandleFunction;
export declare const staticProxyMiddleware: Connect.NextHandleFunction;
