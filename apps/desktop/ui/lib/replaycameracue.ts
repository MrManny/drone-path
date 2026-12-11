import { MercatorCoordinate } from 'maplibre-gl';
import type { CustomLayerInterface } from 'maplibre-gl';
import { DEG_TO_RAD } from 'drone-path-core/geo';
import { CAMERA_VIEW_COLOR } from 'drone-path-engine/renderer/cameraview';
import type { CameraViewSample } from 'drone-path-engine/renderer/cameraview';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { compileReplayShader, projectFromReplayAnchor } from './replaygl.js';

export const REPLAY_CAMERA_CUE = 'replay-camera-cue';

const START_OFFSET_M = 3.0;
const RAY_LENGTH_M = 48;
const TARGET_RAY_CSS_PX = 78;
const MIN_RAY_SCALE = 0.6;
const MAX_RAY_SCALE = 3.6;
const SCALE_REUPLOAD_EPSILON = 0.04;
const DASH_COUNT = 6;
const DASH_FILL_RATIO = 0.62;
const HALF_WIDTH_M = 14;
const HALF_HEIGHT_M = 9;
const CORNER_LEG_W_M = 4.2;
const CORNER_LEG_H_M = 3.2;

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const SEGMENT_COUNT = DASH_COUNT + CORNERS.length * 2;
const FLOATS_PER_VERTEX = 8;
const VERTICES_PER_SEGMENT = 6;
const QUAD_VERTEX_COUNT = SEGMENT_COUNT * VERTICES_PER_SEGMENT;

const HALO_COLOR: readonly [number, number, number, number] = [12 / 255, 16 / 255, 22 / 255, 0.65];
const HALO_WIDTH_CSS = 3.8;
const CORE_WIDTH_CSS = 1.9;

const VERTEX = `#version 300 es
layout(location = 0) in vec3 startPos;
layout(location = 1) in vec3 endPos;
layout(location = 2) in vec2 corner;
uniform mat4 projection;
uniform vec2 viewport;
uniform float lineWidth;
void main() {
  vec4 clipA = projection * vec4(startPos, 1.0);
  vec4 clipB = projection * vec4(endPos, 1.0);
  if (clipA.w <= 0.0001 || clipB.w <= 0.0001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 ndcA = clipA.xy / clipA.w;
  vec2 ndcB = clipB.xy / clipB.w;
  vec2 dir = (ndcB - ndcA) * viewport;
  float len = length(dir);
  vec2 normal = len > 0.0001 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  vec4 clip = mix(clipA, clipB, corner.y);
  clip.xy += normal * (corner.x * lineWidth / viewport) * clip.w;
  gl_Position = clip;
}
`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform vec4 color;
out vec4 pixel;
void main() {
  pixel = vec4(color.rgb * color.a, color.a);
}
`;

export interface ReplayCameraOrientation {
  yawDeg: number;
  pitchDeg: number;
  hasTilt: boolean;
}

export function resolveReplayCameraOrientation(
  sample: CameraViewSample | null | undefined,
): ReplayCameraOrientation | null {
  if (!sample) return null;
  if (typeof sample.yawDeg !== 'number' || !Number.isFinite(sample.yawDeg)) return null;
  const hasTilt = typeof sample.pitchDeg === 'number' && Number.isFinite(sample.pitchDeg);
  const pitchDeg = hasTilt ? Math.max(-90, Math.min(90, sample.pitchDeg as number)) : 0;
  return { yawDeg: sample.yawDeg, pitchDeg, hasTilt };
}

function hexRgba(hex: string, alpha: number): [number, number, number, number] {
  const channel = (offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return [channel(1), channel(3), channel(5), alpha];
}

const CORE_COLOR = hexRgba(CAMERA_VIEW_COLOR, 0.95);

function pushSegment(
  out: Float32Array,
  index: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  out[index] = ax;
  out[index + 1] = ay;
  out[index + 2] = az;
  out[index + 3] = bx;
  out[index + 4] = by;
  out[index + 5] = bz;
  return index + 6;
}

/**
 * Builds anchor-relative Mercator 3D line segments (dashed sightline + 4 open corner marks)
 * anchored to the drone origin and oriented by compass yaw (0=N, 90=E) and gimbal pitch
 * (negative = downward, 0 = level, positive = upward).
 */
export function buildCameraCueSegments(
  origin: readonly [number, number, number],
  meterScale: number,
  yawDeg: number,
  pitchDeg: number,
  out = new Float32Array(SEGMENT_COUNT * 6),
  scale = 1,
): Float32Array {
  const yaw = yawDeg * DEG_TO_RAD;
  const pitch = pitchDeg * DEG_TO_RAD;
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  // Convert ENU unit vectors to MapLibre Mercator deltas (+x east, +y south, +z up).
  const fx = cosPitch * sinYaw * meterScale;
  const fy = -cosPitch * cosYaw * meterScale;
  const fz = sinPitch * meterScale;

  const rx = cosYaw * meterScale;
  const ry = sinYaw * meterScale;
  const rz = 0;

  const ux = -sinPitch * sinYaw * meterScale;
  const uy = sinPitch * cosYaw * meterScale;
  const uz = cosPitch * meterScale;

  const [ox, oy, oz] = origin;
  let offset = 0;

  const startOffset = START_OFFSET_M * scale;
  const rayLength = RAY_LENGTH_M * scale;
  const halfWidth = HALF_WIDTH_M * scale;
  const halfHeight = HALF_HEIGHT_M * scale;
  const cornerLegW = CORNER_LEG_W_M * scale;
  const cornerLegH = CORNER_LEG_H_M * scale;

  const span = rayLength - startOffset;
  const step = span / (DASH_COUNT - 1 + DASH_FILL_RATIO);
  const dashLen = step * DASH_FILL_RATIO;
  for (let i = 0; i < DASH_COUNT; i++) {
    const t0 = startOffset + i * step;
    const t1 = Math.min(rayLength, t0 + dashLen);
    offset = pushSegment(
      out,
      offset,
      ox + fx * t0,
      oy + fy * t0,
      oz + fz * t0,
      ox + fx * t1,
      oy + fy * t1,
      oz + fz * t1,
    );
  }

  const cx = ox + fx * rayLength;
  const cy = oy + fy * rayLength;
  const cz = oz + fz * rayLength;

  for (const [sx, sy] of CORNERS) {
    const px = cx + rx * (sx * halfWidth) + ux * (sy * halfHeight);
    const py = cy + ry * (sx * halfWidth) + uy * (sy * halfHeight);
    const pz = cz + rz * (sx * halfWidth) + uz * (sy * halfHeight);

    offset = pushSegment(
      out,
      offset,
      px,
      py,
      pz,
      px - rx * (sx * cornerLegW),
      py - ry * (sx * cornerLegW),
      pz - rz * (sx * cornerLegW),
    );
    offset = pushSegment(
      out,
      offset,
      px,
      py,
      pz,
      px - ux * (sy * cornerLegH),
      py - uy * (sy * cornerLegH),
      pz - uz * (sy * cornerLegH),
    );
  }

  return out;
}

const QUAD_CORNERS: readonly [number, number][] = [
  [-1, 0],
  [1, 1],
  [1, 0],
  [-1, 0],
  [-1, 1],
  [1, 1],
];

export function expandCameraCueQuads(
  segments: Float32Array,
  out = new Float32Array(QUAD_VERTEX_COUNT * FLOATS_PER_VERTEX),
): Float32Array {
  const count = Math.floor(segments.length / 6);
  let write = 0;
  for (let i = 0; i < count; i++) {
    const base = i * 6;
    const ax = segments[base];
    const ay = segments[base + 1];
    const az = segments[base + 2];
    const bx = segments[base + 3];
    const by = segments[base + 4];
    const bz = segments[base + 5];
    for (const [side, endSelect] of QUAD_CORNERS) {
      out[write] = ax;
      out[write + 1] = ay;
      out[write + 2] = az;
      out[write + 3] = bx;
      out[write + 4] = by;
      out[write + 5] = bz;
      out[write + 6] = side;
      out[write + 7] = endSelect;
      write += FLOATS_PER_VERTEX;
    }
  }
  return out;
}

interface CueGraphics {
  program: WebGLProgram;
  buffer: WebGLBuffer;
  array: WebGLVertexArrayObject;
  projection: WebGLUniformLocation;
  viewport: WebGLUniformLocation;
  lineWidth: WebGLUniformLocation;
  color: WebGLUniformLocation;
}

function prepare(gl: WebGL2RenderingContext): CueGraphics | null {
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const array = gl.createVertexArray();
  const vertex = compileReplayShader(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compileReplayShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  try {
    if (program && buffer && array && vertex && fragment) {
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      const projection = gl.getUniformLocation(program, 'projection');
      const viewport = gl.getUniformLocation(program, 'viewport');
      const lineWidth = gl.getUniformLocation(program, 'lineWidth');
      const color = gl.getUniformLocation(program, 'color');
      if (
        projection &&
        viewport &&
        lineWidth &&
        color &&
        gl.getProgramParameter(program, gl.LINK_STATUS)
      ) {
        const stride = FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;
        gl.bindVertexArray(array);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          QUAD_VERTEX_COUNT * FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT,
          gl.DYNAMIC_DRAW,
        );
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
        gl.bindVertexArray(null);
        return { program, buffer, array, projection, viewport, lineWidth, color };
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

interface DroneFrameAnchors {
  positions: Float32Array;
  scales: Float32Array;
  valid: Uint8Array;
}

function computeDroneAnchors(
  data: SceneData,
  altitude: readonly number[],
  anchor: MercatorCoordinate,
  ground: number,
): DroneFrameAnchors {
  const count = data.lat.length;
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const valid = new Uint8Array(count);
  let priorX = anchor.x;
  for (let frame = 0; frame < count; frame++) {
    const lat = data.lat[frame];
    const lon = data.lon[frame];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const point = MercatorCoordinate.fromLngLat([lon, lat], ground + (altitude[frame] ?? 0) + 0.5);
    const x = point.x + Math.round(priorX - point.x);
    priorX = x;
    positions.set([x - anchor.x, point.y - anchor.y, point.z], frame * 3);
    scales[frame] = point.meterInMercatorCoordinateUnits();
    valid[frame] = 1;
  }
  return { positions, scales, valid };
}

export function replayCameraCueLayer(
  data: SceneData,
  altitude: readonly number[],
  anchor: MercatorCoordinate,
  ground: number,
  currentFrame: () => number,
  isEnabled: () => boolean,
): CustomLayerInterface {
  const anchors = computeDroneAnchors(data, altitude, anchor, ground);
  const matrix = new Float32Array(16);
  const segments = new Float32Array(SEGMENT_COUNT * 6);
  const quads = new Float32Array(QUAD_VERTEX_COUNT * FLOATS_PER_VERTEX);
  let graphics: CueGraphics | null = null;
  let mapRef: { getZoom?: () => number } | null = null;
  let uploadedFrame = -1;
  let uploadedScale = -1;

  return {
    id: REPLAY_CAMERA_CUE,
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, gl) {
      mapRef = map;
      graphics = prepare(gl);
      uploadedFrame = -1;
      uploadedScale = -1;
    },
    render(gl, { defaultProjectionData }) {
      const active = graphics;
      if (!active || !isEnabled()) return;
      const frame = currentFrame();
      if (frame < 0 || frame >= anchors.valid.length || anchors.valid[frame] !== 1) return;
      const orientation = resolveReplayCameraOrientation(data.cameraView?.[frame]);
      if (!orientation) return;

      const meterScale = anchors.scales[frame];
      const zoom = typeof mapRef?.getZoom === 'function' ? mapRef.getZoom() : Number.NaN;
      const pxPerMeter = Number.isFinite(zoom) ? 512 * Math.pow(2, zoom) * meterScale : Number.NaN;
      const cueScale =
        Number.isFinite(pxPerMeter) && pxPerMeter > 0
          ? Math.max(MIN_RAY_SCALE, Math.min(MAX_RAY_SCALE, TARGET_RAY_CSS_PX / (RAY_LENGTH_M * pxPerMeter)))
          : 1;

      const scaleChanged =
        uploadedScale <= 0 || Math.abs(cueScale - uploadedScale) / uploadedScale > SCALE_REUPLOAD_EPSILON;
      if (uploadedFrame !== frame || scaleChanged) {
        const base = frame * 3;
        buildCameraCueSegments(
          [anchors.positions[base], anchors.positions[base + 1], anchors.positions[base + 2]],
          meterScale,
          orientation.yawDeg,
          orientation.pitchDeg,
          segments,
          cueScale,
        );
        expandCameraCueQuads(segments, quads);
        gl.bindBuffer(gl.ARRAY_BUFFER, active.buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, quads);
        uploadedFrame = frame;
        uploadedScale = cueScale;
      }

      const width = Math.max(1, gl.drawingBufferWidth || 1);
      const height = Math.max(1, gl.drawingBufferHeight || 1);
      const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio
        : 1;

      projectFromReplayAnchor(matrix, defaultProjectionData.mainMatrix, anchor);
      gl.useProgram(active.program);
      gl.bindVertexArray(active.array);
      gl.uniformMatrix4fv(active.projection, false, matrix);
      gl.uniform2f(active.viewport, width, height);
      const hadCull = typeof gl.isEnabled === 'function' && gl.isEnabled(gl.CULL_FACE);
      const hadDepthTest = typeof gl.isEnabled === 'function' && gl.isEnabled(gl.DEPTH_TEST);
      if (hadCull) gl.disable(gl.CULL_FACE);
      if (hadDepthTest) gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      try {
        gl.uniform1f(active.lineWidth, HALO_WIDTH_CSS * dpr);
        gl.uniform4fv(active.color, HALO_COLOR);
        gl.drawArrays(gl.TRIANGLES, 0, QUAD_VERTEX_COUNT);

        gl.uniform1f(active.lineWidth, CORE_WIDTH_CSS * dpr);
        gl.uniform4fv(active.color, CORE_COLOR);
        gl.drawArrays(gl.TRIANGLES, 0, QUAD_VERTEX_COUNT);
      } finally {
        gl.depthMask(true);
        if (hadDepthTest) gl.enable(gl.DEPTH_TEST);
        if (hadCull) gl.enable(gl.CULL_FACE);
        gl.bindVertexArray(null);
      }
    },
    onRemove(_map, gl) {
      if (!graphics) return;
      gl.deleteVertexArray(graphics.array);
      gl.deleteBuffer(graphics.buffer);
      gl.deleteProgram(graphics.program);
      graphics = null;
      mapRef = null;
      uploadedFrame = -1;
      uploadedScale = -1;
    },
  };
}
