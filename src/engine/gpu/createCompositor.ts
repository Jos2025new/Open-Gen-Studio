import { createCpuFloatCompositor } from './cpuFloatCompositor';
import { tryCreateWebGl2Compositor } from './webgl2Compositor';
import { tryCreateWebGpuCompositor } from './webgpuCompositor';
import type { CompositorBackendKind, GpuCompositor } from './backend';
import { getGpuMode, setGpuMode, type GpuModePreference } from './gpuMode';

/* Unified compositor factory: WebGPU -> WebGL2 -> CPU Float32 tiled fallback (T4). */

export { getGpuMode, setGpuMode, type GpuModePreference };

export interface CreateCompositorOptions {
  powerPreference?: WebGLPowerPreference;
}

/** Resolves the compositor backend and WebGL power preference from the user's GPU mode and layer compatibility. */
export function resolveCompositorPreference(
  gpuMode: GpuModePreference | undefined,
  supportsGpu: boolean,
): { preferred: CompositorBackendKind; powerPreference: WebGLPowerPreference } {
  if (gpuMode === 'cpu' || !supportsGpu) {
    return { preferred: 'cpu-float', powerPreference: 'default' };
  }
  return {
    preferred: 'webgl2',
    powerPreference: gpuMode === 'gpu' ? 'high-performance' : 'default',
  };
}

export async function createCompositor(
  preferred?: CompositorBackendKind,
  opts?: CreateCompositorOptions,
): Promise<GpuCompositor> {
  if (preferred === 'cpu-float') return createCpuFloatCompositor();
  if (!preferred || preferred === 'webgpu') {
    const gpu = await tryCreateWebGpuCompositor();
    if (gpu) return gpu;
    if (preferred === 'webgpu') return createCpuFloatCompositor();
  }
  if (!preferred || preferred === 'webgl2') {
    const gl = tryCreateWebGl2Compositor({ powerPreference: opts?.powerPreference });
    if (gl) return gl;
  }
  return createCpuFloatCompositor();
}
