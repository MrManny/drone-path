import type { CustomLayerInterface } from 'maplibre-gl';
import type { MercatorCoordinate } from 'maplibre-gl';
import { compileReplayShader, projectFromReplayAnchor, TINT_FRAGMENT_SHADER } from './replaygl.js';

const VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 color;
uniform mat4 projection;
out vec3 tint;
void main() {
  gl_Position = projection * vec4(position, 1.0);
  tint = color;
}
`;

interface RoofGraphics {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  array: WebGLVertexArrayObject;
  projection: WebGLUniformLocation;
  count: number;
}

function prepare(gl: WebGL2RenderingContext): RoofGraphics | null {
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const array = gl.createVertexArray();
  const vertex = compileReplayShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compileReplayShader(gl, gl.FRAGMENT_SHADER, TINT_FRAGMENT_SHADER);
  try {
    if (program && buffer && array && vertex && fragment) {
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      const projection = gl.getUniformLocation(program, 'projection');
      if (projection && gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
        gl.bindVertexArray(null);
        return { gl, program, buffer, array, projection, count: 0 };
      }
    }
    gl.deleteProgram(program);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(array);
    return null;
  } finally {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  }
}

export const REPLAY_ROOFS = 'replay-building-roofs';

export function replayRoofLayer(anchor: MercatorCoordinate) {
  let graphics: RoofGraphics | null = null;
  const matrix = new Float32Array(16);
  const layer: CustomLayerInterface = {
    id: REPLAY_ROOFS,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      graphics = prepare(gl);
    },
    render(gl, { defaultProjectionData }) {
      const active = graphics;
      if (!active || !active.count) return;
      projectFromReplayAnchor(matrix, defaultProjectionData.mainMatrix, anchor);
      gl.useProgram(active.program);
      gl.bindVertexArray(active.array);
      gl.uniformMatrix4fv(active.projection, false, matrix);
      gl.drawArrays(gl.TRIANGLES, 0, active.count);
      gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      if (!graphics) return;
      gl.deleteProgram(graphics.program);
      gl.deleteBuffer(graphics.buffer);
      gl.deleteVertexArray(graphics.array);
      graphics = null;
    },
  };
  return {
    layer,
    upload(vertices: Float32Array): boolean {
      if (!graphics) return false;
      const { gl, buffer } = graphics;
      if (gl.isContextLost()) return false;
      const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      try {
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        if (gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE) !== vertices.byteLength) return false;
        graphics.count = vertices.length / 6;
        return true;
      } finally {
        gl.bindBuffer(gl.ARRAY_BUFFER, previous);
      }
    },
  };
}
