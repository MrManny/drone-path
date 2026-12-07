import type { CustomLayerInterface, MercatorCoordinate } from 'maplibre-gl';
import { createTreeArchetypes, TREE_ARCHETYPE_COUNT } from './replaytreegeometry.js';
import { compileReplayShader, projectFromReplayAnchor, TINT_FRAGMENT_SHADER } from './replaygl.js';

const VERTEX = `#version 300 es
layout(location = 0) in vec3 localPos;
layout(location = 1) in vec3 localColor;
layout(location = 2) in vec3 instancePos;
layout(location = 3) in vec4 instanceProps;
uniform mat4 projection;
out vec3 tint;
void main() {
  float c = cos(instanceProps.z);
  float s = sin(instanceProps.z);
  vec2 rotated = vec2(localPos.x * c - localPos.y * s, localPos.x * s + localPos.y * c) * instanceProps.x;
  vec3 worldPos = instancePos + vec3(rotated, localPos.z * instanceProps.y);
  gl_Position = projection * vec4(worldPos, 1.0);
  tint = min(vec3(1.0), localColor * instanceProps.w);
}
`;

interface ArchetypeSlot {
  vao: WebGLVertexArrayObject;
  vertexBuffer: WebGLBuffer;
  instanceBuffer: WebGLBuffer;
  vertexCount: number;
  instanceCount: number;
}

interface TreeGraphics {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  projection: WebGLUniformLocation;
  slots: ArchetypeSlot[];
}

function prepare(gl: WebGL2RenderingContext): TreeGraphics | null {
  const program = gl.createProgram();
  const vertex = compileReplayShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compileReplayShader(gl, gl.FRAGMENT_SHADER, TINT_FRAGMENT_SHADER);
  const archetypes = createTreeArchetypes();
  const slots: ArchetypeSlot[] = [];

  try {
    if (!program || !vertex || !fragment) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    const projection = gl.getUniformLocation(program, 'projection');
    if (!projection || !gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

    for (const mesh of archetypes) {
      const vao = gl.createVertexArray();
      const vertexBuffer = gl.createBuffer();
      const instanceBuffer = gl.createBuffer();
      if (!vao || !vertexBuffer || !instanceBuffer) {
        gl.deleteVertexArray(vao);
        gl.deleteBuffer(vertexBuffer);
        gl.deleteBuffer(instanceBuffer);
        return null;
      }
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

      gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 0);
      gl.vertexAttribDivisor(2, 1);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 28, 12);
      gl.vertexAttribDivisor(3, 1);
      gl.bindVertexArray(null);

      slots.push({
        vao,
        vertexBuffer,
        instanceBuffer,
        vertexCount: mesh.length / 6,
        instanceCount: 0,
      });
    }
    return { gl, program, projection, slots };
  } catch {
    for (const slot of slots) {
      gl.deleteVertexArray(slot.vao);
      gl.deleteBuffer(slot.vertexBuffer);
      gl.deleteBuffer(slot.instanceBuffer);
    }
    gl.deleteProgram(program);
    return null;
  } finally {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  }
}

export const REPLAY_TREES = 'replay-trees';
export const TREE_INSTANCE_FLOATS = 7;

export function replayTreeLayer(anchor: MercatorCoordinate) {
  let graphics: TreeGraphics | null = null;
  const matrix = new Float32Array(16);

  const layer: CustomLayerInterface = {
    id: REPLAY_TREES,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_map, gl) {
      graphics = prepare(gl);
    },
    render(gl, { defaultProjectionData }) {
      const active = graphics;
      if (!active || active.slots.every((slot) => slot.instanceCount === 0)) return;
      projectFromReplayAnchor(matrix, defaultProjectionData.mainMatrix, anchor);
      gl.useProgram(active.program);
      gl.uniformMatrix4fv(active.projection, false, matrix);
      for (const slot of active.slots) {
        if (!slot.instanceCount) continue;
        gl.bindVertexArray(slot.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, slot.vertexCount, slot.instanceCount);
      }
      gl.bindVertexArray(null);
    },
    onRemove(_map, gl) {
      if (!graphics) return;
      for (const slot of graphics.slots) {
        gl.deleteVertexArray(slot.vao);
        gl.deleteBuffer(slot.vertexBuffer);
        gl.deleteBuffer(slot.instanceBuffer);
      }
      gl.deleteProgram(graphics.program);
      graphics = null;
    },
  };

  return {
    layer,
    upload(buckets: readonly Float32Array[]): boolean {
      if (!graphics || buckets.length !== TREE_ARCHETYPE_COUNT) return false;
      const { gl, slots } = graphics;
      if (gl.isContextLost()) return false;
      const previous = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
      try {
        for (let i = 0; i < TREE_ARCHETYPE_COUNT; i++) {
          const data = buckets[i];
          const slot = slots[i];
          gl.bindBuffer(gl.ARRAY_BUFFER, slot.instanceBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
          if (gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE) !== data.byteLength) return false;
          slot.instanceCount = data.length / TREE_INSTANCE_FLOATS;
        }
        return true;
      } finally {
        gl.bindBuffer(gl.ARRAY_BUFFER, previous);
      }
    },
  };
}
