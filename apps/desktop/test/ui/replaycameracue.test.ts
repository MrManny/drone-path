// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap, MercatorCoordinate } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import {
  buildCameraCueSegments,
  REPLAY_CAMERA_CUE,
  replayCameraCueLayer,
  resolveReplayCameraOrientation,
} from '../../ui/lib/replaycameracue.js';

vi.mock('maplibre-gl', () => ({
  MercatorCoordinate: {
    fromLngLat: ([lon, lat]: [number, number], alt = 0) => ({
      x: (lon + 180) / 360,
      y: 0.5 - lat / 180,
      z: alt * 1e-6,
      meterInMercatorCoordinateUnits: () => 1e-6,
    }),
  },
}));

function makeMockGl() {
  return {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    BLEND: 0x0be2,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    TRIANGLES: 0x0004,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    createProgram: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    createVertexArray: vi.fn(() => ({})),
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getUniformLocation: vi.fn(() => ({})),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    useProgram: vi.fn(),
    uniformMatrix4fv: vi.fn(),
    uniform2f: vi.fn(),
    uniform1f: vi.fn(),
    uniform4fv: vi.fn(),
    enable: vi.fn(),
    blendFunc: vi.fn(),
    depthMask: vi.fn(),
    drawArrays: vi.fn(),
  };
}

describe('resolveReplayCameraOrientation', () => {
  it('extracts yaw and pitch from footprint and direction samples', () => {
    expect(
      resolveReplayCameraOrientation({
        status: 'direction',
        yawDeg: 90,
        pitchDeg: -35,
      }),
    ).toEqual({ yawDeg: 90, pitchDeg: -35, hasTilt: true });

    expect(
      resolveReplayCameraOrientation({
        status: 'direction',
        yawDeg: 180,
      }),
    ).toEqual({ yawDeg: 180, pitchDeg: 0, hasTilt: false });
  });

  it('returns null when sample or yaw is missing or non-finite', () => {
    expect(resolveReplayCameraOrientation(null)).toBeNull();
    expect(resolveReplayCameraOrientation(undefined)).toBeNull();
    expect(resolveReplayCameraOrientation({ status: 'direction', yawDeg: Number.NaN })).toBeNull();
  });
});

describe('buildCameraCueSegments', () => {
  it('points the dashed sightline in the expected 3D Mercator direction for bearing and tilt', () => {
    const origin: [number, number, number] = [0, 0, 0.001];
    const scale = 1e-6;

    // Due East (yaw 90), 45 deg downward (pitch -45): +x east, ~0 y, -z down.
    const eastDown = buildCameraCueSegments(origin, scale, 90, -45);
    // Last sightline dash (segment index 5) ends at the tip.
    const tipX = eastDown[5 * 6 + 3];
    const tipY = eastDown[5 * 6 + 4];
    const tipZ = eastDown[5 * 6 + 5];
    expect(tipX).toBeGreaterThan(origin[0]);
    expect(Math.abs(tipY - origin[1])).toBeLessThan(1e-12);
    expect(tipZ).toBeLessThan(origin[2]);

    // Due North (yaw 0), level (pitch 0): ~0 x, -y north, ~0 dz.
    const northLevel = buildCameraCueSegments(origin, scale, 0, 0);
    const nTipX = northLevel[5 * 6 + 3];
    const nTipY = northLevel[5 * 6 + 4];
    const nTipZ = northLevel[5 * 6 + 5];
    expect(Math.abs(nTipX - origin[0])).toBeLessThan(1e-12);
    expect(nTipY).toBeLessThan(origin[1]);
    expect(nTipZ).toBeCloseTo(origin[2], 9);

    // Distinct angles produce distinct cue geometry.
    expect(tipX).not.toBeCloseTo(nTipX, 8);
    expect(tipY).not.toBeCloseTo(nTipY, 8);
  });

  it('places four open corner marks in the plane perpendicular to the sightline', () => {
    const origin: [number, number, number] = [0, 0, 0.002];
    const scale = 1e-6;
    const segments = buildCameraCueSegments(origin, scale, 135, -30);
    const tip = [segments[5 * 6 + 3], segments[5 * 6 + 4], segments[5 * 6 + 5]];
    const forward = [tip[0] - origin[0], tip[1] - origin[1], tip[2] - origin[2]];

    // Segments 6..13 are the 8 corner-mark legs (2 per corner).
    for (let s = 6; s < 14; s++) {
      const ax = segments[s * 6];
      const ay = segments[s * 6 + 1];
      const az = segments[s * 6 + 2];
      const dot =
        (ax - tip[0]) * forward[0] +
        (ay - tip[1]) * forward[1] +
        (az - tip[2]) * forward[2];
      expect(Math.abs(dot)).toBeLessThan(1e-13);
    }
  });
});

describe('replayCameraCueLayer', () => {
  it('draws when enabled, updates on scrub, reuses buffer on orbit, and clears when unavailable', () => {
    const gl = makeMockGl();
    let frame = 0;
    let enabled = false;
    const data = {
      lat: [46.62, 46.621, 46.622],
      lon: [14.3, 14.301, 14.302],
      cameraView: [
        { status: 'direction', yawDeg: 45, pitchDeg: -30 },
        { status: 'direction', yawDeg: 180, pitchDeg: -60 },
        null,
      ],
    } as unknown as SceneData;
    const anchor = { x: (14.3 + 180) / 360, y: 0.5 - 46.62 / 180, z: 0 } as MercatorCoordinate;
    const layer = replayCameraCueLayer(
      data,
      [20, 25, 30],
      anchor,
      500,
      () => frame,
      () => enabled,
    );
    expect(layer.id).toBe(REPLAY_CAMERA_CUE);

    const mockMap = {} as MapLibreMap;
    const renderOptions = {
      defaultProjectionData: { mainMatrix: new Float32Array(16) },
    } as Parameters<NonNullable<typeof layer.render>>[1];

    layer.onAdd?.(mockMap, gl as unknown as WebGL2RenderingContext);

    // Disabled -> nothing drawn.
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    expect(gl.drawArrays).not.toHaveBeenCalled();

    // Enable -> uploads frame 0 geometry and draws halo + core passes.
    enabled = true;
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    expect(gl.bufferSubData).toHaveBeenCalledTimes(1);
    expect(gl.drawArrays).toHaveBeenCalledTimes(2);
    const firstUpload = new Float32Array(
      (gl.bufferSubData.mock.calls[0] as unknown as [number, number, Float32Array])[2],
    );

    // Re-rendering same frame (e.g., orbiting the scene) does not re-upload vertices.
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    expect(gl.bufferSubData).toHaveBeenCalledTimes(1);
    expect(gl.drawArrays).toHaveBeenCalledTimes(4);

    // Scrubbing to frame 1 (distinct gimbal angle) uploads new geometry.
    frame = 1;
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    expect(gl.bufferSubData).toHaveBeenCalledTimes(2);
    const secondUpload = new Float32Array(
      (gl.bufferSubData.mock.calls[1] as unknown as [number, number, Float32Array])[2],
    );
    expect(secondUpload[3]).not.toBeCloseTo(firstUpload[3], 8);

    // Scrubbing to frame 2 (unavailable orientation) clears the cue (no draw calls).
    frame = 2;
    gl.drawArrays.mockClear();
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    expect(gl.drawArrays).not.toHaveBeenCalled();

    // Cleanup frees GPU resources.
    layer.onRemove?.(mockMap, gl as unknown as WebGL2RenderingContext);
    expect(gl.deleteVertexArray).toHaveBeenCalledTimes(1);
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1);
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1);
  });

  it('keeps scaling the cue up when zooming out so the fixed-size drone marker never hides it', () => {
    const gl = makeMockGl();
    const anchor = { x: (14.1 + 180) / 360, y: 0.5 - 46.5 / 180, z: 0 } as MercatorCoordinate;
    const data = {
      lat: [46.5],
      lon: [14.1],
      trailColor: null,
      cameraView: [{ status: 'direction', yawDeg: 90, pitchDeg: 0 }],
    } as unknown as SceneData;

    // With the mock meterInMercatorCoordinateUnits = 1e-6, zoom 9 and zoom 5
    // sit well above MIN_RAY_SCALE and beyond the old MAX_RAY_SCALE cap.
    let zoom = 9;
    const mockMap = { getZoom: () => zoom } as unknown as MapLibreMap;
    const layer = replayCameraCueLayer(data, [30], anchor, 500, () => 0, () => true);
    layer.onAdd?.(mockMap, gl as unknown as WebGL2RenderingContext);

    const renderOptions = {
      defaultProjectionData: { mainMatrix: new Float64Array(16) },
    } as Parameters<typeof layer.render>[1];

    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    const zoomedIn = new Float32Array(
      (gl.bufferSubData.mock.calls[0] as unknown as [number, number, Float32Array])[2],
    );
    const spanAt9 = Math.abs(zoomedIn[3] - zoomedIn[0]);

    zoom = 5;
    layer.render(gl as unknown as WebGL2RenderingContext, renderOptions);
    const zoomedOut = new Float32Array(
      (gl.bufferSubData.mock.calls[1] as unknown as [number, number, Float32Array])[2],
    );
    const spanAt5 = Math.abs(zoomedOut[3] - zoomedOut[0]);

    // Four zoom levels out multiplies world-space cue length by 2^4 = 16x to keep screen size steady.
    expect(spanAt5 / spanAt9).toBeCloseTo(16, 4);
  });
});
