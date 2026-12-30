import type { HostAccountId, LocalGatewayConfig, McpServerConfig } from '../engine/accessTypes';
import type { CustomExportPreset } from '../engine/design/exportSettings';
import type { ProviderConnection } from '../engine/providerConnections';
import type { AgentTier, LlmModel } from '../engine/providers/llm';
import type { AgentStyle, ComposerMode, GenSettings, KeyProviderId, LlmProviderId, MediaKind, ModelSchema, ModelSummary, ProviderId, RemoteProviderId, TranscriberSummary } from '../engine/types';

/* Plain state types of the store: settings, composer, catalog and toasts. */

export interface Settings {
  designExportPresets?: CustomExportPreset[];
  /** Export options the user pinned to the main panel (by option key), for every document. */
  designExportPinned?: string[];
  keys: Record<RemoteProviderId, string> & { nvidia?: string };
  /** Origin of each stored key ('env' | 'keyring' | 'oauth') for provenance display. */
  keySources?: Partial<Record<KeyProviderId, 'env' | 'keyring' | 'oauth'>>;
  /** Explicit parallel LLM connections (allows multiple credentials/policies per provider). */
  providerConnections?: ProviderConnection[];
  /** User-configured loopback OpenAI-compatible gateways (OmniRoute, FreeLLMAPI, Ollama, LM Studio, custom). */
  localGateways?: LocalGatewayConfig[];
  /** Active local gateway id when agent.provider === 'local_gateway'. */
  activeLocalGatewayId?: string;
  /** Active host subscription account when agent.provider === 'host_account'. */
  activeHostAccountId?: HostAccountId | '';
  /** User-consented or passively discovered MCP servers (URL or local stdio). */
  mcpServers?: McpServerConfig[];
  /** When true on OpenRouter, restrict agent calls to :free / openrouter/free and never fall back to paid models. */
  openrouterFreeOnly?: boolean;
  agent: { provider: LlmProviderId | 'offline'; model: string; /** Active connection id in providerConnections (backward-compatible). */ connectionId?: string; /** True only when the user pinned this exact director model. */ modelPinned?: boolean; tier: AgentTier; effort: 'none' | 'low' | 'medium' | 'high'; showThinking?: boolean; updateComposerDefaults?: boolean };
  guidedRounds: number;
  budgetUsd: number;
  /** false: no spending limit, spending is only shown. */
  budgetOn: boolean;
  /** Older "Continue anyway": as budgetNoAsk while budgetUsd is the same. */
  budgetAccepted?: number | null;
  /** Over-limit runs never ask. */
  budgetNoAsk?: boolean;
  /** When a provider is out of credit and the same model (same price or less) is elsewhere: ask first (default), switch on its own, or never switch by itself. */
  autoSwitchProvider?: 'ask' | 'always' | 'never';
  /** Notices silenced with "Don't show again" (ids in engine/notices.ts); the user brings them back in Settings. */
  mutedNotices?: string[];
  /** % over approval before a step waits (default 5). */
  priceMargin?: number | 'off';
  /** Browser notification when generations finish in a hidden tab (default off; permission is asked only when turned on). */
  notify?: boolean;
  /** Tab title while hidden when a generation finishes. */
  notifications: { tabTitle: boolean };
  /** What is attached to a message also stays in Library (default on). */
  keepAttachments?: boolean;
  /** How brand kit changes (tokens, linked logos, components) propagate to open designs: automatic (default) or on demand. */
  brandSyncMode?: 'auto' | 'manual';
  /** Hardware acceleration preference for heavy Designer compositing: auto (default), prefer GPU, or CPU-only fallback. */
  gpuMode?: 'auto' | 'gpu' | 'cpu';
  /** Default starting space opened for new sessions (default: 'chat'). */
  defaultSpace?: 'chat' | 'node' | 'designer' | 'omni';
  /** Default global chat profile assigned to newly created sessions (default: 'default'). */
  defaultProfileId?: string;
  peopleLook?: string;
  ops: { edit: string | null; upscale: string | null; removeBg: string | null; video: string | null; videoUpscale: string | null; videoEdit: string | null; videoExtend: string | null; transcribe: string | null; editRegion: string | null; removeObject: string | null };
}

export interface ComposerState {
  mode: ComposerMode;
  agentStyle: AgentStyle;
  skillId: string | null;
  /** Library entry (moodboard, design system or brand kit) the agent works with. */
  kitId?: string | null;
  /** Library visual style (kind 'style') active in Studio and remembered by the agent, independent of Brand. */
  styleId?: string | null;
  workflowId: string | null;
  text: string;
  image: { modelRef: string; settings: GenSettings };
  video: { modelRef: string; settings: GenSettings };
  /** '' until an audio provider is connected (there is no local audio model). */
  audio: { modelRef: string; settings: GenSettings };
  /** 3D stays separate from image settings: resolutions/face counts are model-specific. */
  model3d: { modelRef: string; settings: GenSettings };
  attachments: string[];
  /** Kinds whose model the user picked by hand in the model selector (C2); unset: an app default. */
  userPicked?: Partial<Record<MediaKind, boolean>>;
  /** Agent-only video overrides by input shape; absent routes keep the existing global/default routing. */
  videoRoutes?: Partial<Record<'text' | 'image' | 'reference', string>>;
  /** Keyframe second per attached image (keyframe models); unset ones are spread evenly. */
  times?: Record<string, number>;
  /** Trim [start, end] per attached video (clip models). */
  trims?: Record<string, [number, number]>;
  /** Explicit end/last frame asset id for direct video generation when supported by the model. */
  videoLastFrame?: string | null;
  videoCameraMove?: import('../components/composer/videoDirector').CameraMoveId | null;
  editing: { generationId: string } | null;
  designerTarget: 'new' | 'replace';
  /** Ephemeral per-session toggle for research_web (always starts off, never persisted on). */
  webResearch?: boolean;
}

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface CatalogState {
  models: Record<string, ModelSummary>;
  schemas: Record<string, ModelSchema>;
  status: Record<ProviderId, CatalogStatus>;
  errors: Partial<Record<ProviderId, string>>;
  llm: Partial<Record<LlmProviderId, LlmModel[]>>;
  llmStatus: Partial<Record<LlmProviderId, CatalogStatus>>;
  /** Speech-to-text models (Transcribe operation). */
  transcribers?: Record<string, TranscriberSummary>;
  /** On-demand price lookups (OpenRouter image models): «loading» while the request is out, «failed» when it errored. */
  priceState: Record<string, 'loading' | 'failed'>;
}

export interface Toast {
  id: string;
  text: string;
  level: 'info' | 'error' | 'success';
  action?: { label: string; run: () => void };
}
