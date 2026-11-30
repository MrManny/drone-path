import { MercatorCoordinate } from 'maplibre-gl';
import type { CustomLayerInterface, Map } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';

const VERTEX = `#version 300 es
layout(location = 0) in vec4 position;
uniform mat4 projection;
uniform float startingHeight;
uniform float pointSize;
void main() {
  gl_Position = projection * vec4(position.xy, position.z + position.w * startingHeight, 1.0);
  gl_PointSize = pointSize;
}
`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform vec4 color;
uniform bool marker;
out vec4 pixel;
void main() {
  if (!marker) {
    pixel = vec4(color.rgb * color.a, color.a);
    return;
  }
  float radius = length(gl_PointCoord - vec2(0.5));
  float opacity = 1.0 - smoothstep(0.43, 0.50, radius);
  vec3 ink = mix(color.rgb, vec3(1.0), smoothstep(0.31, 0.39, radius));
  pixel = vec4(ink * opacity, opacity);
}
`;

function compile(gl: WebGL2RenderingContext, kind: number, source: string): WebGLShader {
  const shader = gl.createShader(kind);
  if (!shader) throw new Error('unable to create replay shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const details = gl.getShaderInfoLog(shader);
  gl.deleteShader(shader);
  throw new Error(`unable to compile replay shader: ${details}`);
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('unable to create replay program');
  const shaders: WebGLShader[] = [];
  try {
    shaders.push(compile(gl, gl.VERTEX_SHADER, VERTEX));
    shaders.push(compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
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

function trailColor(hex: string | null): [number, number, number, number] {
  const color = /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(hex ?? '') && hex ? hex : '#e87f54';
  const channel = (offset: number) => Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), color.length === 9 ? channel(7) : 1];
}

function flightVertices(
  data: SceneData,
  altitude: readonly number[],
  anchor: MercatorCoordinate,
  ground: number,
) {
  const vertices = new Float32Array(data.lat.length * 4);
  const runs: { start: number; end: number }[] = [];
  let run: (typeof runs)[number] | undefined;
  let priorX = anchor.x;
  for (let frame = 0; frame < data.lat.length; frame++) {
    const lat = data.lat[frame];
    const lon = data.lon[frame];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      run = undefined;
      continue;
    }
    // A small depth offset keeps a ground-level launch visible above its DEM mesh.
    const point = MercatorCoordinate.fromLngLat([lon, lat], ground + (altitude[frame] ?? 0) + 0.5);
    const x = point.x + Math.round(priorX - point.x);
    priorX = x;
    vertices.set([x - anchor.x, point.y - anchor.y, point.z, point.meterInMercatorCoordinateUnits()], frame * 4);
    if (!run) {
      run = { start: frame, end: frame };
      runs.push(run);
    }
    run.end = frame;
  }
  return { vertices, runs };
}

export function replayLayer(
  data: SceneData,
  altitude: readonly number[],
  anchor: MercatorCoordinate,
  ground: number,
  currentFrame: () => number,
  startingHeight: () => number,
): CustomLayerInterface {
  const { vertices, runs } = flightVertices(data, altitude, anchor, ground);
  const color = trailColor(data.trailColor);
  const matrix = new Float32Array(16);
  let program: WebGLProgram | null = null;
  let buffer: WebGLBuffer | null = null;
  let array: WebGLVertexArrayObject | null = null;
  let projection: WebGLUniformLocation | null = null;
  let height: WebGLUniformLocation | null = null;
  let ink: WebGLUniformLocation | null = null;
  let pointSize: WebGLUniformLocation | null = null;
  let marker: WebGLUniformLocation | null = null;

  return {
    id: 'replay-flight',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map: Map, gl: WebGL2RenderingContext) {
      program = createProgram(gl);
      buffer = gl.createBuffer();
      array = gl.createVertexArray();
      if (!buffer || !array) throw new Error('unable to allocate replay geometry');
      projection = gl.getUniformLocation(program, 'projection');
      height = gl.getUniformLocation(program, 'startingHeight');
      ink = gl.getUniformLocation(program, 'color');
      pointSize = gl.getUniformLocation(program, 'pointSize');
      marker = gl.getUniformLocation(program, 'marker');
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    },
    render(gl, { defaultProjectionData }) {
      if (!program || !array) return;
      const world = defaultProjectionData.mainMatrix;
      matrix.set(world);
      // Translate in CPU precision before uploading the matrix. Absolute
      // Mercator coordinates in float32 lose precision on a short flight.
      for (let row = 0; row < 4; row++) {
        matrix[12 + row] = world[12 + row] + world[row] * anchor.x + world[4 + row] * anchor.y;
      }
      gl.useProgram(program);
      gl.bindVertexArray(array);
      gl.uniformMatrix4fv(projection, false, matrix);
      gl.uniform1f(height, startingHeight());
      gl.uniform4fv(ink, color);
      gl.uniform1i(marker, 0);
      gl.uniform1f(pointSize, 1);
      const frame = currentFrame();
      for (const { start, end } of runs) {
        if (start > frame) break;
        gl.drawArrays(gl.LINE_STRIP, start, Math.min(frame, end) - start + 1);
        if (frame > end) continue;
        gl.uniform1i(marker, 1);
        gl.uniform1f(pointSize, 13 * window.devicePixelRatio);
        gl.drawArrays(gl.POINTS, frame, 1);
      }
      gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      gl.deleteVertexArray(array);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
