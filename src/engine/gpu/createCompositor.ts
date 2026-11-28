import { createCpuFloatCompositor } from './cpuFloatCompositor';
import { tryCreateWebGl2Compositor } from './webgl2Compositor';
import { tryCreateWebGpuCompositor } from './webgpuCompositor';
import type { CompositorBackendKind, GpuCompositor } from './backend';

/* Unified compositor factory: WebGPU -> WebGL2 -> CPU Float32 tiled fallback (T4). */

export async function createCompositor(preferred?: CompositorBackendKind): Promise<GpuCompositor> {
  if (preferred === 'cpu-float') return createCpuFloatCompositor();
  if (!preferred || preferred === 'webgpu') {
    const gpu = await tryCreateWebGpuCompositor();
    if (gpu) return gpu;
    if (preferred === 'webgpu') return createCpuFloatCompositor();
  }
  if (!preferred || preferred === 'webgl2') {
    const gl = tryCreateWebGl2Compositor();
    if (gl) return gl;
  }
  return createCpuFloatCompositor();
}
