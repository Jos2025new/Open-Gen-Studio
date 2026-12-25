import type { BlendMode } from '../types';
import { ALPHA_CONVENTION, BLEND_POLICY } from '../color/linearPipeline';
import type { HighPrecisionKind, TiledBuffer } from '../color/tiledBuffer';
import type { ColorPrecision, ProfileId } from '../color/types';

/* Unified GPU/CPU high-precision compositor contract and runtime capability probe (T4). */

export type CompositorBackendKind = 'webgpu' | 'webgl2' | 'cpu-float';

export interface CompositorCapabilities {
  backend: CompositorBackendKind;
  maxPrecision: ColorPrecision;
  float32Blendable: boolean;
  textureFormat: 'rgba32float' | 'rgba16float' | 'RGBA32F' | 'RGBA16F' | 'float32-cpu';
  hardware: string;
  alphaConvention: typeof ALPHA_CONVENTION;
  blendPolicy: typeof BLEND_POLICY;
}

/** Optional 33^3 soft-proof / gamut-warning LUT passed into the final display pass (T3 integration). */
export interface ProofLutPass {
  size: number;
  /** Interleaved [r, g, b, outOfGamut] bytes (size^3 * 4). */
  data: Uint8Array;
  proofEnabled: boolean;
  gamutWarning: boolean;
  alarmRgb: [number, number, number];
}

export interface CompositorFx {
  exposureEv?: number;
  saturation?: number;
  blurRadius?: number;
}

export interface CompositorLayerInput {
  id: string;
  x: number;
  y: number;
  opacity: number;
  blend: BlendMode;
  visible: boolean;
  buffer: TiledBuffer;
  fx?: CompositorFx;
}

export interface CompositeOptions {
  width: number;
  height: number;
  precision: HighPrecisionKind;
  workingProfile?: ProfileId;
  background?: [number, number, number, number];
  proof?: ProofLutPass;
}

export interface GpuCompositor {
  readonly kind: CompositorBackendKind;
  readonly capabilities: CompositorCapabilities;
  composite(layers: readonly CompositorLayerInput[], opts: CompositeOptions): Promise<TiledBuffer>;
  dispose(): void;
}

/** Synchronously probes available GPU/CPU compositor capabilities in browser or Node. */
export function probeCompositorCapabilities(): CompositorCapabilities {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: unknown; userAgent?: string }) : undefined;
  if (nav?.gpu) {
    return {
      backend: 'webgpu',
      maxPrecision: '32-bit-float',
      float32Blendable: false, // verified asynchronously on adapter request; ping-pong path always supports 32f
      textureFormat: 'rgba32float',
      hardware: 'WebGPU adapter',
      alphaConvention: ALPHA_CONVENTION,
      blendPolicy: BLEND_POLICY,
    };
  }
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (gl) {
        const has32 = Boolean(gl.getExtension('EXT_color_buffer_float'));
        const has16 = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        const hw = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';
        const float32Blendable = has32 && Boolean(gl.getExtension('EXT_float_blend'));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return {
          backend: 'webgl2',
          maxPrecision: has32 ? '32-bit-float' : has16 ? '16-bit' : '8-bit',
          float32Blendable,
          textureFormat: has32 ? 'RGBA32F' : 'RGBA16F',
          hardware: hw,
          alphaConvention: ALPHA_CONVENTION,
          blendPolicy: BLEND_POLICY,
        };
      }
    } catch { /* fall through to CPU float */ }
  }
  const p = typeof process !== 'undefined' ? (process as unknown as { version?: string; arch?: string }) : undefined;
  return {
    backend: 'cpu-float',
    maxPrecision: '32-bit-float',
    float32Blendable: true,
    textureFormat: 'float32-cpu',
    hardware: p?.version ? `Node ${p.version} (${p.arch ?? 'cpu'})` : 'CPU Float32',
    alphaConvention: ALPHA_CONVENTION,
    blendPolicy: BLEND_POLICY,
  };
}
