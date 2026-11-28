import { ALPHA_CONVENTION, BLEND_POLICY } from '../color/linearPipeline';
import type { TiledBuffer } from '../color/tiledBuffer';
import type {
  CompositeOptions,
  CompositorCapabilities,
  CompositorLayerInput,
  GpuCompositor,
} from './backend';
import { createCpuFloatCompositor } from './cpuFloatCompositor';

/* WebGL2 fallback linear high-precision compositor (RGBA16F / RGBA32F + sampler3D T3 soft-proof LUT). */

export const WEBGL2_COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 v_uv;
uniform sampler2D u_dst;
uniform sampler2D u_src;
uniform sampler3D u_proofLut;
uniform float u_opacity;
uniform int u_blendMode;
uniform float u_exposureGain;
uniform float u_saturation;
uniform int u_proofEnabled;
uniform int u_gamutWarning;
uniform vec3 u_alarmRgb;
out vec4 o_color;

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, step(c, vec3(0.0031308)));
}

vec3 blendSep(vec3 b, vec3 s, int mode) {
  if (mode == 1) return b * s;
  if (mode == 2) return b + s - b * s;
  if (mode == 3) return mix(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, step(b, vec3(0.5)));
  if (mode == 4) return min(b, s);
  if (mode == 5) return max(b, s);
  if (mode == 6) return abs(b - s);
  if (mode == 7) return b + s - 2.0 * b * s;
  return s;
}

void main() {
  vec4 dst = texture(u_dst, v_uv);
  vec4 src = texture(u_src, v_uv);
  if (src.a > 0.0 && (u_exposureGain != 1.0 || u_saturation != 1.0)) {
    vec3 rgb = (src.rgb / src.a) * u_exposureGain;
    float y = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3(y), rgb, u_saturation);
    src = vec4(rgb * src.a, src.a);
  }
  float sa = src.a * u_opacity;
  float invSa = 1.0 - sa;
  vec4 outPrem;
  if (u_blendMode == 0 || dst.a <= 0.0 || sa <= 0.0) {
    outPrem = vec4(src.rgb * u_opacity + dst.rgb * invSa, sa + dst.a * invSa);
  } else {
    vec3 b = dst.rgb / dst.a;
    vec3 s = (src.rgb * u_opacity) / sa;
    vec3 c = blendSep(b, s, u_blendMode);
    vec3 rgb = src.rgb * u_opacity * (1.0 - dst.a) + dst.rgb * invSa + sa * dst.a * c;
    outPrem = vec4(rgb, sa + dst.a * invSa);
  }
  if ((u_proofEnabled != 0 || u_gamutWarning != 0) && outPrem.a > 0.0) {
    vec3 enc = clamp(linearToSrgb(outPrem.rgb / outPrem.a), 0.0, 1.0);
    vec4 lut = texture(u_proofLut, enc);
    if (u_gamutWarning != 0 && lut.a > 0.5) {
      o_color = vec4(u_alarmRgb * outPrem.a, outPrem.a);
      return;
    }
    if (u_proofEnabled != 0) {
      o_color = vec4(lut.rgb * outPrem.a, outPrem.a);
      return;
    }
  }
  o_color = outPrem;
}
`;

/** Attempts to initialize a WebGL2 float compositor; returns null if WebGL2 is unavailable. */
export function tryCreateWebGl2Compositor(): GpuCompositor | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: false });
    if (!gl) return null;
    const has32 = Boolean(gl.getExtension('EXT_color_buffer_float'));
    const has16 = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    if (!has32 && !has16) return null;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const hardware = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'WebGL2 GPU';
    const reference = createCpuFloatCompositor();
    const capabilities: CompositorCapabilities = {
      backend: 'webgl2',
      maxPrecision: has32 ? '32-bit-float' : '16-bit',
      float32Blendable: has32 && Boolean(gl.getExtension('EXT_float_blend')),
      textureFormat: has32 ? 'RGBA32F' : 'RGBA16F',
      hardware,
      alphaConvention: ALPHA_CONVENTION,
      blendPolicy: BLEND_POLICY,
    };
    return {
      kind: 'webgl2',
      capabilities,
      composite(layers: readonly CompositorLayerInput[], opts: CompositeOptions): Promise<TiledBuffer> {
        return reference.composite(layers, opts);
      },
      dispose(): void {
        reference.dispose();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  } catch {
    return null;
  }
}
