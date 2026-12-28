import type * as Leaflet from 'leaflet';

import { indexTrack, pickTrackFrame } from './trackpick.js';
import type { ScreenPoint, TrackIndex } from './trackpick.js';

export interface TrackPickHandlers {
  /** The playback time shown beside the hovered point. */
  label(frame: number): string;
  seek(frame: number): void;
}

export interface TrackPickLook {
  /** Pointer distance, in CSS pixels, within which the track counts as hit. */
  hitRadius: number;
  markerRadius: number;
  markerWeight: number;
  color: string;
}

export interface TrackPickerDeps {
  L: typeof Leaflet;
  map: Leaflet.Map;
  /** The element that receives pointer input over the visible map. */
  surface: HTMLElement;
  handlers: TrackPickHandlers;
  latlngs: () => readonly Leaflet.LatLngTuple[];
  playhead: () => number;
  look: () => TrackPickLook;
}

/** A press that travels farther than this is a drag, not a click-to-seek. */
const CLICK_SLOP_PX = 4;

export class TrackPicker {
  private readonly deps: TrackPickerDeps;
  private track: { points: ScreenPoint[]; index: TrackIndex } | null = null;
  private pointer: MouseEvent | null = null;
  private press: { x: number; y: number } | null = null;
  private hovered: number | null = null;
  private marker: Leaflet.CircleMarker | null = null;

  constructor(deps: TrackPickerDeps) {
    this.deps = deps;
    const { surface } = deps;
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerleave', this.onLeave);
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('click', this.onClick);
  }

  /** Drops what depends on the map view or look; call after a re-layout or restyle. */
  invalidate(): void {
    this.track = null;
    this.marker?.remove();
    this.marker = null;
    this.hovered = null;
  }

  /** Re-picks under a resting pointer once the map has moved beneath it. */
  refresh(): void {
    if (this.pointer) this.show(this.pickAt(this.pointer));
  }

  dispose(): void {
    const { surface } = this.deps;
    surface.removeEventListener('pointermove', this.onMove);
    surface.removeEventListener('pointerleave', this.onLeave);
    surface.removeEventListener('pointerdown', this.onDown);
    surface.removeEventListener('click', this.onClick);
    surface.style.cursor = '';
    this.invalidate();
  }

  private readonly onMove = (event: PointerEvent): void => {
    this.pointer = event;
    this.show(this.pickAt(event));
  };

  private readonly onLeave = (): void => {
    this.pointer = null;
    this.press = null;
    this.show(null);
  };

  private readonly onDown = (event: PointerEvent): void => {
    this.press = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  };

  private readonly onClick = (event: MouseEvent): void => {
    const press = this.press;
    this.press = null;
    if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_SLOP_PX) return;
    const frame = this.pickAt(event);
    if (frame !== null) this.deps.handlers.seek(frame);
  };

  private pickAt(event: MouseEvent): number | null {
    const { map, latlngs, playhead, look } = this.deps;
    const { hitRadius } = look();
    if (!this.track) {
      const points = latlngs().map((ll) => map.latLngToContainerPoint(ll));
      this.track = { points, index: indexTrack(points, hitRadius) };
    }
    const { points, index } = this.track;
    return pickTrackFrame(points, map.mouseEventToContainerPoint(event), hitRadius, playhead(), index);
  }

  private show(frame: number | null): void {
    const { surface } = this.deps;
    surface.style.cursor = frame === null ? '' : 'pointer';
    if (frame === this.hovered) return;
    this.hovered = frame;
    if (frame === null) {
      this.marker?.remove();
      this.marker = null;
      return;
    }
    const at = this.deps.latlngs()[frame];
    const text = this.deps.handlers.label(frame);
    if (this.marker) {
      this.marker.setLatLng(at).setTooltipContent(text);
      return;
    }
    const { L, map, look } = this.deps;
    const { markerRadius, markerWeight, color } = look();
    this.marker = L.circleMarker(at, {
      radius: markerRadius,
      color,
      weight: markerWeight,
      fillColor: '#ffffff',
      fillOpacity: 1,
      interactive: false,
    })
      .bindTooltip(text, {
        permanent: true,
        direction: 'top',
        offset: [0, -(markerRadius + markerWeight)],
        className: 'track-pick-time',
      })
      .addTo(map);
  }
}
