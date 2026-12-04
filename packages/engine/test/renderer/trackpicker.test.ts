// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Leaflet from 'leaflet';

import { TrackPicker } from '../../src/renderer/trackpicker.js';
import type { TrackPickHandlers } from '../../src/renderer/trackpicker.js';

interface FakeMarker {
  at: Leaflet.LatLngTuple;
  text: string;
  removed: boolean;
}

// A track along y = 0 with one point every 20px, projected 1 degree to 1px.
const latlngs: Leaflet.LatLngTuple[] = Array.from({ length: 6 }, (_, i) => [0, i * 20]);

function setup(playhead = 0) {
  const surface = document.createElement('div');
  const markers: FakeMarker[] = [];
  let offset = 0;
  const map = {
    latLngToContainerPoint: (ll: Leaflet.LatLngTuple) => ({ x: ll[1] - offset, y: ll[0] }),
    mouseEventToContainerPoint: (e: MouseEvent) => ({ x: e.clientX, y: e.clientY }),
  } as unknown as Leaflet.Map;
  const L = {
    circleMarker: (at: Leaflet.LatLngTuple) => {
      const marker: FakeMarker = { at, text: '', removed: false };
      markers.push(marker);
      const api = {
        bindTooltip: (text: string) => ((marker.text = text), api),
        setTooltipContent: (text: string) => ((marker.text = text), api),
        setLatLng: (next: Leaflet.LatLngTuple) => ((marker.at = next), api),
        addTo: () => api,
        remove: () => ((marker.removed = true), api),
      };
      return api;
    },
  } as unknown as typeof Leaflet;
  const handlers: TrackPickHandlers = { label: (i) => `t${i}`, seek: vi.fn() };
  const picker = new TrackPicker({
    L,
    map,
    surface,
    handlers,
    latlngs: () => latlngs,
    playhead: () => playhead,
    look: () => ({ hitRadius: 10, markerRadius: 6, markerWeight: 3, color: '#e87f54' }),
  });
  const fire = (type: string, x: number, y: number, button = 0) =>
    surface.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true }));
  const live = () => markers.filter((m) => !m.removed);
  const pan = (px: number) => (offset = px);
  return { picker, surface, handlers, fire, live, pan };
}

beforeEach(() => {
  // jsdom lacks PointerEvent; the picker only reads MouseEvent fields.
  vi.stubGlobal('PointerEvent', MouseEvent);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TrackPicker', () => {
  it('highlights the nearest point with its time while hovering the track', () => {
    const { fire, live, surface } = setup();
    fire('pointermove', 41, 4);
    expect(live()).toEqual([expect.objectContaining({ at: [0, 40], text: 't2' })]);
    expect(surface.style.cursor).toBe('pointer');

    fire('pointermove', 59, -3);
    expect(live()).toEqual([expect.objectContaining({ at: [0, 60], text: 't3' })]);
  });

  it('clears the highlight off the track and when the pointer leaves', () => {
    const { fire, live, surface } = setup();
    fire('pointermove', 40, 0);
    fire('pointermove', 40, 30);
    expect(live()).toEqual([]);
    expect(surface.style.cursor).toBe('');

    fire('pointermove', 40, 0);
    fire('pointerleave', 40, 0);
    expect(live()).toEqual([]);
  });

  it('seeks to the clicked point', () => {
    const { fire, handlers } = setup();
    fire('pointerdown', 80, 2);
    fire('click', 81, 2);
    expect(handlers.seek).toHaveBeenCalledExactlyOnceWith(4);
  });

  it.each([
    { name: 'a drag', down: [20, 0], up: [80, 0], button: 0 },
    { name: 'a right click', down: [80, 0], up: [80, 0], button: 2 },
    { name: 'a click off the track', down: [80, 40], up: [80, 40], button: 0 },
  ])('does not seek on $name', ({ down, up, button }) => {
    const { fire, handlers } = setup();
    fire('pointerdown', down[0], down[1], button);
    fire('click', up[0], up[1], button);
    expect(handlers.seek).not.toHaveBeenCalled();
  });

  it('does not seek on a click without its own press', () => {
    const { fire, handlers } = setup();
    fire('click', 80, 0);
    expect(handlers.seek).not.toHaveBeenCalled();
  });

  it('re-picks under a resting pointer after the map moves beneath it', () => {
    const { picker, fire, live, pan } = setup();
    fire('pointermove', 40, 0);
    pan(20);
    picker.invalidate();
    picker.refresh();
    expect(live()).toEqual([expect.objectContaining({ at: [0, 60], text: 't3' })]);
  });

  it('stops listening once disposed', () => {
    const { picker, fire, live, handlers } = setup();
    fire('pointermove', 40, 0);
    picker.dispose();
    expect(live()).toEqual([]);
    fire('pointermove', 40, 0);
    fire('pointerdown', 40, 0);
    fire('click', 40, 0);
    expect(live()).toEqual([]);
    expect(handlers.seek).not.toHaveBeenCalled();
  });
});
