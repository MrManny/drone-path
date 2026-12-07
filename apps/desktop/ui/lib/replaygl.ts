import type { MercatorCoordinate } from 'maplibre-gl';

export const TINT_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 tint;
out vec4 pixel;
void main() { pixel = vec4(tint, 1.0); }
`;

export function compileReplayShader(
  gl: WebGL2RenderingContext, kind: number, source: string,
): WebGLShader | null {
  const shader = gl.createShader(kind);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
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
