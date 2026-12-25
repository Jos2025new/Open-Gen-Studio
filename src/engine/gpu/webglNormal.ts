import type { BlendMode } from '../types';
import { TILE_SIZE, TiledBuffer } from '../color/tiledBuffer';
import type { CompositeOptions, CompositorLayerInput } from './backend';

const WEBGL_BLEND_IDS: Partial<Record<BlendMode, number>> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
  difference: 6,
  exclusion: 7,
  'hard-light': 8,
};

/** Whether a layer can be composited on the WebGL2 float32 ping-pong path. */
export function supportsWebGlLayer(layer: Pick<CompositorLayerInput, 'visible' | 'blend' | 'fx' | 'x' | 'y'>): boolean {
  if (!layer.visible) return true;
  if (layer.x !== 0 || layer.y !== 0) return false;
  if (layer.fx?.blurRadius && layer.fx.blurRadius > 0) return false;
  return WEBGL_BLEND_IDS[layer.blend] !== undefined;
}

const FRAGMENT_SOURCE = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D dst;
uniform sampler2D src;
uniform float opacity;
uniform int blendMode;
uniform float exposureGain;
uniform float saturation;
out vec4 color;

vec3 blendSep(vec3 b, vec3 s, int mode) {
  if (mode == 1) return b * s;
  if (mode == 2) return b + s - b * s;
  if (mode == 3) return mix(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, step(b, vec3(0.5)));
  if (mode == 4) return min(b, s);
  if (mode == 5) return max(b, s);
  if (mode == 6) return abs(b - s);
  if (mode == 7) return b + s - 2.0 * b * s;
  if (mode == 8) return mix(1.0 - 2.0 * (1.0 - b) * (1.0 - s), 2.0 * b * s, step(s, vec3(0.5)));
  return s;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 d = texelFetch(dst, p, 0);
  vec4 s = texelFetch(src, p, 0);
  float sa = s.a * opacity;
  if (sa <= 0.0) {
    color = d;
    return;
  }
  if (exposureGain != 1.0 || saturation != 1.0) {
    vec3 rgb = (s.rgb / s.a) * exposureGain;
    if (saturation != 1.0) {
      float y = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      rgb = mix(vec3(y), rgb, saturation);
    }
    s = vec4(rgb * s.a, s.a);
  }
  float invSa = 1.0 - sa;
  if (blendMode == 0 || d.a <= 0.0) {
    color = vec4(s.rgb * opacity + d.rgb * invSa, sa + d.a * invSa);
  } else {
    vec3 b = d.rgb / d.a;
    vec3 sc = s.rgb / s.a;
    vec3 c = blendSep(b, sc, blendMode);
    vec3 rgb = s.rgb * opacity * (1.0 - d.a) + d.rgb * invSa + sa * d.a * c;
    color = vec4(rgb, sa + d.a * invSa);
  }
}
`;

/** Float32 ping-pong compositing for aligned layers with separable blend modes and exposure/saturation FX. */
export function compositeWebGlNormal(gl: WebGL2RenderingContext, layers: readonly CompositorLayerInput[], opts: CompositeOptions): TiledBuffer {
  if (opts.background || opts.proof || layers.some((l) => !supportsWebGlLayer(l))) {
    throw new Error('WebGL compositor does not support these layer options');
  }
  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL shader allocation failed');
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(String(gl.getShaderInfoLog(shader)));
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.0-1.0,0,1); }');
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL program allocation failed');
  gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(String(gl.getProgramInfoLog(program)));
  const textures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  if (textures.some((t) => !t) || !framebuffer || !vao) throw new Error('WebGL resource allocation failed');
  try {
    for (const texture of textures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TILE_SIZE, TILE_SIZE, 0, gl.RGBA, gl.FLOAT, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer); gl.useProgram(program); gl.bindVertexArray(vao);
    gl.viewport(0, 0, TILE_SIZE, TILE_SIZE); gl.disable(gl.BLEND);
    gl.uniform1i(gl.getUniformLocation(program, 'dst'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'src'), 1);
    const uOpacity = gl.getUniformLocation(program, 'opacity');
    const uBlendMode = gl.getUniformLocation(program, 'blendMode');
    const uExposure = gl.getUniformLocation(program, 'exposureGain');
    const uSaturation = gl.getUniformLocation(program, 'saturation');
    const out = new TiledBuffer(opts.width, opts.height, opts.precision);
    const data = new Float32Array(TILE_SIZE * TILE_SIZE * 4);
    for (let ty = 0; ty < out.tilesY; ty++) for (let tx = 0; tx < out.tilesX; tx++) {
      let drawn = false;
      let current = 0;
      for (const layer of layers) {
        if (!layer.visible || layer.opacity <= 0 || !layer.buffer.readTileFloat(tx, ty, data)) continue;
        if (!drawn) {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[current], 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('WebGL float framebuffer unavailable');
          gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
          drawn = true;
        }
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures[2]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TILE_SIZE, TILE_SIZE, gl.RGBA, gl.FLOAT, data);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures[current]);
        const next = 1 - current;
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[next], 0);
        gl.uniform1f(uOpacity, layer.opacity);
        gl.uniform1i(uBlendMode, WEBGL_BLEND_IDS[layer.blend] ?? 0);
        gl.uniform1f(uExposure, layer.fx?.exposureEv ? 2 ** layer.fx.exposureEv : 1);
        gl.uniform1f(uSaturation, layer.fx?.saturation ?? 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        current = next;
      }
      if (!drawn) continue;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[current], 0);
      gl.readPixels(0, 0, TILE_SIZE, TILE_SIZE, gl.RGBA, gl.FLOAT, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL float readback failed');
      out.writeTileFloat(tx, ty, data);
    }
    return out;
  } finally {
    textures.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(framebuffer); gl.deleteVertexArray(vao);
    gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment);
  }
}
