import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { replayCamera } from '../../ui/lib/replaycamera.js';

function setup(fitZoom: (bearing: number) => number = () => 13, startingHeight = () => 0) {
  const listeners = new Map<string, (event?: { originalEvent: Event }) => void>();
  const map = {
    on: (name: string, listener: (event?: { originalEvent: Event }) => void) => {
      listeners.set(name, listener);
    },
    cameraForBounds: vi.fn((_bounds: unknown, { bearing }: { bearing: number }) =>
      ({ center: [180, 25], zoom: fitZoom(bearing) }),
    ),
    jumpTo: vi.fn(),
    resize: vi.fn(),
    setCenterClampedToGround: vi.fn(),
    getMaxPitch: () => 60,
    getMinZoom: () => 0,
    getMaxZoom: () => 22,
    getBearing: () => 22,
    getPitch: () => 40,
    getZoom: () => 14,
    dragRotate: { enable: vi.fn() },
    scrollZoom: { enable: vi.fn() },
    touchZoomRotate: { enable: vi.fn() },
    touchPitch: { enable: vi.fn() },
  };
  const data = {
    lat: [NaN, 25, NaN, 26],
    lon: [NaN, 179, NaN, -179],
  } as SceneData;
  const camera = replayCamera(
    map as unknown as MapLibreMap, data, [0, 0, 0, 28], [[179, 25], [181, 26]], 1, startingHeight,
  );
  camera.ready(500);
  return { camera, map, listeners };
}

describe('3D Review camera', () => {
  it('keeps Overview framing stationary during play and resizes relative to the adjusted fit', () => {
    const { camera, map } = setup();
    camera.resize();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], zoom: 12.35, bearing: 0, pitch: 52 });
    camera.setFrame(3);
    expect(map.jumpTo).toHaveBeenCalledTimes(1);
    camera.controls.adjust('bearing', 1);
    camera.controls.adjust('zoom', 1);
    map.cameraForBounds.mockReturnValue({ center: [180, 25], zoom: 12 });
    camera.resize();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], zoom: 11.85, bearing: 15, pitch: 52 });
    camera.controls.reset();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], zoom: 11.35, bearing: 0, pitch: 52 });
  });

  it('preserves the orbit zoom through tilt, zoom, and a mode round-trip when the fit changes with bearing', () => {
    const { camera, map, listeners } = setup((bearing) => bearing === 0 ? 13 : 11);
    camera.resize();
    listeners.get('movestart')!({ originalEvent: new Event('mousemove') });
    listeners.get('moveend')!();

    camera.controls.adjust('pitch', 1);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], bearing: 22, pitch: 48, zoom: 14 });
    camera.controls.adjust('zoom', 1);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], bearing: 22, pitch: 48, zoom: 14.5 });

    camera.controls.select('follow');
    camera.controls.select('overview');
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [180, 25], bearing: 22, pitch: 48, zoom: 14.5 });
  });

  it('follows the elevated fix across the antimeridian and retains framing while seeking across gaps', () => {
    const { camera, map } = setup();
    camera.setFrame(3);
    camera.controls.select('follow');
    expect(map.setCenterClampedToGround).toHaveBeenLastCalledWith(false);
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [181, 26], elevation: 528.5, bearing: 0, pitch: 52, zoom: 15,
    });
    camera.controls.adjust('pitch', -1);
    camera.controls.adjust('zoom', 1);
    camera.setFrame(2);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [179, 25], elevation: 500.5 });
    camera.resize();
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [179, 25], elevation: 500.5, bearing: 0, pitch: 44, zoom: 15.5,
    });
    camera.setFrame(0);
    camera.controls.reset();
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [179, 25], elevation: 500.5, bearing: 0, pitch: 52, zoom: 15,
    });
  });

  it('updates Follow in place from one terrain anchor plus known height and relative changes', () => {
    let height = 0;
    const { camera, map } = setup(undefined, () => height);
    camera.controls.select('follow');
    height = 24.5;
    camera.heightChanged();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [179, 25], elevation: 525 });
    camera.setFrame(3);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [181, 26], elevation: 553 });
    height = 0;
    camera.heightChanged();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [181, 26], elevation: 528.5 });
  });

  it('catches up to the latest frame after a gesture and remembers its framing through mode changes', () => {
    const { camera, map, listeners } = setup();
    camera.controls.select('follow');
    listeners.get('movestart')!({ originalEvent: new Event('wheel') });
    camera.setFrame(3);
    expect(map.jumpTo).toHaveBeenCalledTimes(1);
    listeners.get('moveend')!();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [181, 26], elevation: 528.5 });
    camera.controls.select('overview');
    expect(map.setCenterClampedToGround).toHaveBeenLastCalledWith(true);
    camera.controls.select('follow');
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [181, 26], elevation: 528.5, bearing: 22, pitch: 40, zoom: 14,
    });
  });
});
