import { TILE_SIZE, TiledBuffer } from '../color/tiledBuffer';
import type { CompositeOptions, CompositorLayerInput } from './backend';

/** Float32 ping-pong compositing for aligned, normal source-over layers. */
export function compositeWebGlNormal(gl: WebGL2RenderingContext, layers: readonly CompositorLayerInput[], opts: CompositeOptions): TiledBuffer {
  if (opts.background || opts.proof || layers.some(l => l.visible && (l.blend !== 'normal' || l.fx || l.x !== 0 || l.y !== 0))) {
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
  const fragment = compile(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; uniform sampler2D dst; uniform sampler2D src; uniform float opacity; out vec4 color; void main(){ivec2 p=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(src,p,0)*opacity; vec4 d=texelFetch(dst,p,0); color=s+d*(1.0-s.a);}');
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL program allocation failed');
  gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(String(gl.getProgramInfoLog(program)));
  const textures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  if (textures.some(t => !t) || !framebuffer || !vao) throw new Error('WebGL resource allocation failed');
  try {
    for (const texture of textures) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TILE_SIZE, TILE_SIZE, 0, gl.RGBA, gl.FLOAT, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer); gl.useProgram(program); gl.bindVertexArray(vao);
    gl.viewport(0, 0, TILE_SIZE, TILE_SIZE); gl.disable(gl.BLEND);
    gl.uniform1i(gl.getUniformLocation(program, 'dst'), 0); gl.uniform1i(gl.getUniformLocation(program, 'src'), 1);
    const out = new TiledBuffer(opts.width, opts.height, opts.precision);
    const data = new Float32Array(TILE_SIZE * TILE_SIZE * 4);
    for (let ty = 0; ty < out.tilesY; ty++) for (let tx = 0; tx < out.tilesX; tx++) {
      let current = 0;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[current], 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('WebGL float framebuffer unavailable');
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      for (const layer of layers) {
        if (!layer.visible || layer.opacity <= 0 || !layer.buffer.readTileFloat(tx, ty, data)) continue;
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, textures[2]);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TILE_SIZE, TILE_SIZE, gl.RGBA, gl.FLOAT, data);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, textures[current]);
        const next = 1 - current;
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[next], 0);
        gl.uniform1f(gl.getUniformLocation(program, 'opacity'), layer.opacity);
        gl.drawArrays(gl.TRIANGLES, 0, 3); current = next;
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[current], 0);
      gl.readPixels(0, 0, TILE_SIZE, TILE_SIZE, gl.RGBA, gl.FLOAT, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL float readback failed');
      out.writeTileFloat(tx, ty, data);
    }
    return out;
  } finally {
    textures.forEach(t => gl.deleteTexture(t)); gl.deleteFramebuffer(framebuffer); gl.deleteVertexArray(vao);
    gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment);
  }
}
