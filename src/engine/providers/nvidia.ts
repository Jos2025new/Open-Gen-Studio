import type { LlmModel } from './llm';

export const NVIDIA_BASE = 'https://integrate.api.nvidia.com/v1';
export const NVIDIA_KEYS_URL = 'https://build.nvidia.com';

type Loose = Record<string, unknown>;

const NON_CHAT_MODEL = /(?:embed|rerank|\bbge-|nv-ingest|parakeet|canary|fastpitch|hifigan|magpie|audio2face|stable-diffusion|\bsdxl\b|\bsd3\b|\bflux\b|consistory|edify|trellis|corrdiff|fourcastnet|alphafold|esmfold|molmim|diffdock|vista-3d|vila-3d|grounding-dino|\bsam2\b|\byolo\b|streampetr)/i;
const NO_TOOLS_SPECIALIST = /(?:guard|shield|reward|\bparse\b|\bocr\b|deplot|paligemma|kosmos|nv-reason-cxr)/i;
const TOOL_CAPABLE_FAMILY = /(?:instruct|chat|-it\b|nemotron|deepseek|qwq|qwen2\.5|qwen3|llama-?3\.[1234]|llama-?4|mistral|mixtral|codestral|devstral|magistral|gemma-[23]|phi-?(?:3\.5|4)|gpt-oss|kimi|glm-|minimax|granite.*instruct|command-)/i;
const VISION_FAMILY = /(?:vision|-vl\b|-vl-|multimodal|neva|vila|gemma-3|llama-4|pixtral|mistral-small-3|phi-4-multimodal|kimi-k2\.5|qwen2\.5-vl|qwen3-vl|nemotron-nano-12b-v2-vl)/i;
const REASONING_FAMILY = /(?:deepseek-r1|qwq|magistral|nemotron.*(?:ultra|super|nano|thinking|reason)|thinking|reasoner|gpt-oss)/i;

/** Returns bearer authorization headers for NVIDIA NIM hosted endpoints. */
export function nvidiaHeaders(key: string): Record<string, string> {
  return { Authorization: `Bearer ${key}` };
}

/** Normalizes an OpenAI-style `/v1/models` array from NVIDIA NIM into `LlmModel[]`. */
export function parseNvidiaModels(data: unknown[]): LlmModel[] {
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: LlmModel[] = [];

  for (const raw of data) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Loose;
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    if (!id || seen.has(id) || NON_CHAT_MODEL.test(id)) continue;
    seen.add(id);

    const caps = m.capabilities && typeof m.capabilities === 'object' ? (m.capabilities as Loose) : undefined;
    const features = Array.isArray(m.supported_features) ? (m.supported_features as unknown[]) : undefined;
    const inputModalities = Array.isArray(m.input_modalities) ? (m.input_modalities as unknown[]) : undefined;

    const tools = typeof caps?.tool_calling === 'boolean'
      ? caps.tool_calling
      : features
        ? features.includes('tools')
        : !NO_TOOLS_SPECIALIST.test(id) && TOOL_CAPABLE_FAMILY.test(id);

    const vision = inputModalities
      ? inputModalities.includes('image')
      : typeof caps?.vision === 'boolean'
        ? caps.vision
        : VISION_FAMILY.test(id) ? true : undefined;

    const reasoning = typeof caps?.reasoning === 'boolean'
      ? caps.reasoning
      : REASONING_FAMILY.test(id) ? true : undefined;

    const contextLength = typeof m.context_length === 'number'
      ? m.context_length
      : typeof m.max_model_len === 'number'
        ? m.max_model_len
        : undefined;

    const rawName = typeof m.name === 'string' && m.name.trim() ? m.name.trim() : id;

    out.push({
      id,
      name: rawName.replace(/^[^:]+:\s*/, ''),
      tools,
      ...(vision !== undefined ? { vision } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(typeof m.description === 'string' && m.description.trim() ? { description: m.description.trim().slice(0, 240) } : {}),
      ...(contextLength !== undefined ? { contextLength } : {}),
    });
  }

  return out;
}
