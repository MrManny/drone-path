import type { MercatorCoordinate } from 'maplibre-gl';

export const TINT_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 tint;
out vec4 pixel;
void main() { pixel = vec4(tint, 1.0); }
`;

function compileReplayShader(gl: WebGL2RenderingContext, kind: number, source: string): WebGLShader {
  const shader = gl.createShader(kind);
  if (!shader) throw new Error('unable to create replay shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const details = gl.getShaderInfoLog(shader);
  gl.deleteShader(shader);
  throw new Error(`unable to compile replay shader: ${details}`);
}

export function createReplayProgram(
  gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('unable to create replay program');
  const shaders: WebGLShader[] = [];
  try {
    shaders.push(compileReplayShader(gl, gl.VERTEX_SHADER, vertexSource));
    shaders.push(compileReplayShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`unable to link replay program: ${gl.getProgramInfoLog(program)}`);
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

export function projectFromReplayAnchor(
  matrix: Float32Array, world: ArrayLike<number>, anchor: MercatorCoordinate,
): void {
  matrix.set(world);
  // Translate before rounding to float32 so small geometry retains its precision.
  for (let row = 0; row < 4; row++) {
    matrix[12 + row] = world[12 + row] + world[row] * anchor.x + world[4 + row] * anchor.y;
  }
}
