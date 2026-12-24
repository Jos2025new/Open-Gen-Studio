import { z } from 'zod';
import { defineCommand } from '../commands/types';
import { ALPHA_CONVENTION, BLEND_POLICY, WORKING_PRIMARIES } from '../color/linearPipeline';
import { highPrecisionStoreBytes } from '../color/highPrecisionStore';
import { editorCacheBudget } from '../design/cacheBudget';
import { probeCompositorCapabilities } from '../gpu/backend';
import { getGpuMode, setGpuMode } from '../gpu/createCompositor';
import { setSettings } from '../../store/store';
import { precisionRenderInfo } from './precisionCompositionStage';

/* High-precision linear compositor inspection and GPU mode preference commands (ADR 0030, T4). Auto-discovered by commands/index.ts. */

export const commands = [
  defineCommand({
    id: 'designer.compositor.info',
    title: 'Inspect linear compositor',
    description: 'Reports active GPU/CPU compositor backend, GPU preference mode, supported precisions, working primaries, alpha convention, blend policy and bounded cache usage.',
    args: z.object({ doc: z.string().optional() }).strict(),
    effect: 'read',
    needs: [],
    run: (_ctx, { doc }) => {
      const caps = probeCompositorCapabilities();
      const active = precisionRenderInfo(doc);
      return {
        gpu_mode: getGpuMode(),
        backend: active?.backend ?? null,
        document_id: active?.document_id ?? null,
        fallback_reason: active?.fallback_reason ?? null,
        available_backend: caps.backend,
        max_precision: caps.maxPrecision,
        float32_blendable: caps.float32Blendable,
        texture_format: caps.textureFormat,
        hardware: caps.hardware,
        alpha_convention: ALPHA_CONVENTION,
        blend_policy: BLEND_POLICY,
        working_primaries: Object.keys(WORKING_PRIMARIES),
        cache: {
          used_bytes: editorCacheBudget.usedBytes,
          limit_bytes: editorCacheBudget.limitBytes,
          high_precision_store_bytes: highPrecisionStoreBytes(),
        },
      };
    },
  }),
  defineCommand({
    id: 'designer.compositor.set_mode',
    title: 'Set graphics acceleration mode',
    description: 'Sets Designer compositing preference: auto (GPU when helpful, CPU fallback), gpu (prefer high-performance GPU), or cpu (CPU-only).',
    args: z.object({ mode: z.enum(['auto', 'gpu', 'cpu']) }).strict(),
    effect: 'write',
    needs: [],
    run: (_ctx, { mode }) => {
      setGpuMode(mode);
      setSettings({ gpuMode: mode });
      return { gpu_mode: mode };
    },
  }),
];
