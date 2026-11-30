import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { replayCamera } from '../../ui/lib/replaycamera.js';

function setup(ready = true) {
  const listeners = new Map<string, (event?: { originalEvent: Event }) => void>();
  const map = {
    on: (name: string, listener: (event?: { originalEvent: Event }) => void) => {
      listeners.set(name, listener);
    },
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
  const camera = replayCamera(map as unknown as MapLibreMap, data, [0, 0, 0, 28], 1);
  if (ready) camera.ready(500);
  return { camera, map, listeners };
}

describe('3D Review camera', () => {
  it('starts directly in Follow mode at the current frame and enables pointer controls on ready', () => {
    const { camera, map } = setup(false);
    camera.setFrame(3);
    expect(map.jumpTo).not.toHaveBeenCalled();

    camera.ready(500);
    expect(map.setCenterClampedToGround).toHaveBeenCalledExactlyOnceWith(false);
    expect(map.dragRotate.enable).toHaveBeenCalledOnce();
    expect(map.scrollZoom.enable).toHaveBeenCalledOnce();
    expect(map.touchZoomRotate.enable).toHaveBeenCalledOnce();
    expect(map.touchPitch.enable).toHaveBeenCalledOnce();
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [181, 26], elevation: 528.5, bearing: 0, pitch: 52, zoom: 15,
    });
  });

  it('follows the elevated fix across the antimeridian and retains framing across seeks, zoom, and resize', () => {
    const { camera, map } = setup();
    expect(map.setCenterClampedToGround).toHaveBeenLastCalledWith(false);
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [179, 25], elevation: 500.5, bearing: 0, pitch: 52, zoom: 15,
    });

    camera.setFrame(3);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [181, 26], elevation: 528.5 });

    camera.controls.adjust('pitch', -1);
    camera.controls.adjust('zoom', 1);
    camera.setFrame(2);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [179, 25], elevation: 500.5 });

    camera.resize();
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [179, 25], elevation: 500.5, bearing: 0, pitch: 44, zoom: 15.5,
    });

    camera.setFrame(0);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [179, 25], elevation: 500.5 });
  });

  it('catches up to the latest frame after a pointer gesture while keeping the user framing', () => {
    const { camera, map, listeners } = setup();
    listeners.get('movestart')!({ originalEvent: new Event('wheel') });
    camera.setFrame(3);
    expect(map.jumpTo).toHaveBeenCalledTimes(1);

    listeners.get('moveend')!();
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [181, 26], elevation: 528.5 });

    camera.controls.adjust('zoom', 1);
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [181, 26], elevation: 528.5, bearing: 22, pitch: 40, zoom: 14.5,
    });
  });
});
