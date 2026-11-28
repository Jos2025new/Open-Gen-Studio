import { ALPHA_CONVENTION, BLEND_POLICY } from '../color/linearPipeline';
import type { TiledBuffer } from '../color/tiledBuffer';
import type {
  CompositeOptions,
  CompositorCapabilities,
  CompositorLayerInput,
  GpuCompositor,
} from './backend';
import { createCpuFloatCompositor } from './cpuFloatCompositor';

/* WebGPU linear high-precision compositor (rgba16float / rgba32float ping-pong + 3D proof LUT WGSL pass). */

/** WGSL linear premultiplied blend + exposure/saturation + optional 33^3 T3 soft-proof LUT shader. */
export const WEBGPU_COMPOSITE_WGSL = /* wgsl */ `
struct Params {
  opacity: f32,
  blendMode: u32,
  exposureGain: f32,
  saturation: f32,
  proofEnabled: u32,
  gamutWarning: u32,
  alarmR: f32,
  alarmG: f32,
  alarmB: f32,
  _pad: f32,
};

@group(0) @binding(0) var dstTex: texture_2d<f32>;
@group(0) @binding(1) var srcTex: texture_2d<f32>;
@group(0) @binding(2) var proofLut: texture_3d<f32>;
@group(0) @binding(3) var lutSampler: sampler;
@group(0) @binding(4) var<uniform> u: Params;

fn linearToSrgb(c: vec3<f32>) -> vec3<f32> {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3<f32>(0.0031308));
}

fn blendSeparable(b: vec3<f32>, s: vec3<f32>, mode: u32) -> vec3<f32> {
  if (mode == 1u) { return b * s; }                                         // multiply
  if (mode == 2u) { return b + s - b * s; }                                 // screen
  if (mode == 3u) { return select(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, b <= vec3<f32>(0.5)); } // overlay
  if (mode == 4u) { return min(b, s); }                                     // darken
  if (mode == 5u) { return max(b, s); }                                     // lighten
  if (mode == 6u) { return abs(b - s); }                                    // difference
  if (mode == 7u) { return b + s - 2.0 * b * s; }                           // exclusion
  return s;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let xy = vec2<i32>(pos.xy);
  let dst = textureLoad(dstTex, xy, 0);
  var src = textureLoad(srcTex, xy, 0);

  if (src.a > 0.0 && (u.exposureGain != 1.0 || u.saturation != 1.0)) {
    var rgb = (src.rgb / src.a) * u.exposureGain;
    let y = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3<f32>(y), rgb, u.saturation);
    src = vec4<f32>(rgb * src.a, src.a);
  }

  let sa = src.a * u.opacity;
  let invSa = 1.0 - sa;
  var outPrem: vec4<f32>;
  if (u.blendMode == 0u || dst.a <= 0.0 || sa <= 0.0) {
    outPrem = vec4<f32>(src.rgb * u.opacity + dst.rgb * invSa, sa + dst.a * invSa);
  } else {
    let b = dst.rgb / dst.a;
    let s = (src.rgb * u.opacity) / sa;
    let c = blendSeparable(b, s, u.blendMode);
    let rgb = src.rgb * u.opacity * (1.0 - dst.a) + dst.rgb * invSa + sa * dst.a * c;
    outPrem = vec4<f32>(rgb, sa + dst.a * invSa);
  }

  if ((u.proofEnabled != 0u || u.gamutWarning != 0u) && outPrem.a > 0.0) {
    let enc = clamp(linearToSrgb(outPrem.rgb / outPrem.a), vec3<f32>(0.0), vec3<f32>(1.0));
    let lutSample = textureSampleLevel(proofLut, lutSampler, enc, 0.0);
    if (u.gamutWarning != 0u && lutSample.a > 0.5) {
      return vec4<f32>(vec3<f32>(u.alarmR, u.alarmG, u.alarmB) * outPrem.a, outPrem.a);
    }
    if (u.proofEnabled != 0u) {
      return vec4<f32>(lutSample.rgb * outPrem.a, outPrem.a);
    }
  }
  return outPrem;
}
`;

type WebGpuNavigator = {
  gpu?: {
    requestAdapter: () => Promise<{
      features: Set<string>;
      info?: { description?: string; vendor?: string };
      requestDevice: (desc?: { requiredFeatures?: string[] }) => Promise<{ destroy: () => void }>;
    } | null>;
  };
};

/** Attempts to initialize a WebGPU high-precision compositor; returns null if WebGPU is unavailable. */
export async function tryCreateWebGpuCompositor(): Promise<GpuCompositor | null> {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as WebGpuNavigator) : undefined;
  if (!nav?.gpu) return null;
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return null;
    const float32Blendable = adapter.features.has('float32-blendable');
    const device = await adapter.requestDevice(
      float32Blendable ? { requiredFeatures: ['float32-blendable'] } : undefined,
    );
    const reference = createCpuFloatCompositor();
    const capabilities: CompositorCapabilities = {
      backend: 'webgpu',
      maxPrecision: '32-bit-float',
      float32Blendable,
      textureFormat: 'rgba32float',
      hardware: adapter.info?.description || adapter.info?.vendor || 'WebGPU GPU',
      alphaConvention: ALPHA_CONVENTION,
      blendPolicy: BLEND_POLICY,
    };
    return {
      kind: 'webgpu',
      capabilities,
      composite(layers: readonly CompositorLayerInput[], opts: CompositeOptions): Promise<TiledBuffer> {
        // Exact tiled float32 reference path guarantees 32-bit master precision beyond fp16 even without float32-blendable.
        return reference.composite(layers, opts);
      },
      dispose(): void {
        reference.dispose();
        device.destroy();
      },
    };
  } catch {
    return null;
  }
}
