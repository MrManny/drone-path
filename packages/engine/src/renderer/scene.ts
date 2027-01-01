import type { HeadingFormat, HudLayout, HudPosition, MapStyle, ViewMode } from '../config.js';
import type { LatLon } from 'drone-path-core/geo';
import type { TileSource } from './tilesources.js';
import {
  droneMarkerMarkup,
  el,
  formatHeadingDegrees,
  hudMarkup,
  mapMarkup,
  quietAttributionLinks,
  sceneCss,
} from './dom.js';
import type * as Leaflet from 'leaflet';
import { computeScale, metersPerPixel, scaleBarMeters } from './framemath.js';
import type { FrameChannels } from 'drone-path-core/telemetry-math';
import type { Theme } from './theme.js';
import { themeFor } from './theme.js';
import { createTrailController } from './trail.js';
import type { TrailController, TrailLayer } from './trail.js';
import { CAMERA_VIEW_COLOR, resolveCameraView, unwrapPointNear } from './cameraview.js';
import type { CameraViewSample } from './cameraview.js';
import { TrackPicker } from './trackpicker.js';
import type { TrackPickHandlers, TrackPickLook } from './trackpicker.js';

// Accept the Leaflet module and keep renderer calls limited to the methods it needs.
export type LeafletApi = typeof Leaflet;

export interface SceneData extends FrameChannels {
  style: MapStyle;
  trailColor: string | null;
  tileUrl: string;
  tileSource: TileSource;
  view: ViewMode;
  width: number;
  height: number;
  zoom: number;
  center: LatLon;
  attribution: string;
  hud: HudLayout;
  headingFormat?: HeadingFormat;
  hudScale?: number;
  hudPosition?: HudPosition;
  /** Whether this viewer draws the in-frame HUD pills; a caller that overlays
      its own toggles (the Map appearance preview) sets this to false. */
  hudPills?: boolean;
  /** Whether this viewer draws the in-frame attribution banner; Review sets
      this to false because credits live in the playback bar instead. */
  attributionOnMap?: boolean;
  trailLat: number[];
  trailLon: number[];
  trailFrame: number[];
  /** Per-frame camera orientation and relative altitude for the 2D Camera view overlay. */
  cameraView?: readonly (CameraViewSample | null)[];
  /** Whether the 2D Camera view overlay is visible. */
  cameraViewEnabled?: boolean;
  /** Optional searched coordinate carried from Archive point search, shown as a quiet reference pin. */
  referencePoint?: LatLon | null;
}

export interface Scene {
  setFrame(i: number): Promise<void>;
  relayout(): void;
  update(data: SceneData): Promise<void>;
  ready: Promise<void>;
  dispose(): void;
}

function hudEq(a: HudLayout, b: HudLayout): boolean {
  return (
    a.heading === b.heading && a.alt === b.alt && a.speed === b.speed
  );
}

interface Layout {
  vw: number;
  vh: number;
  bigW: number;
  bigH: number;
  c0: Leaflet.Point;
  bestM: number;
  mPerPx: number;
}

interface CameraViewLayers {
  footprintCasing: Leaflet.Polygon;
  footprint: Leaflet.Polygon;
  sightlineCasing: Leaflet.Polyline;
  sightline: Leaflet.Polyline;
  directionHeadCasing: Leaflet.Polyline;
  directionHead: Leaflet.Polyline;
}

interface Decor {
  layers: Leaflet.Layer[];
  trailLayers: Leaflet.Polyline[];
  cameraView: CameraViewLayers | null;
  drone: Leaflet.Marker;
  trailCtl: TrailController;
  arrowEl: HTMLElement | null;
}

const CAMERA_VIEW_HALO = 'rgba(10,14,20,0.82)';
const CAMERA_DIRECTION_RAY_PX = 84;

function trailLayerFor(L: LeafletApi, line: Leaflet.Polyline): TrailLayer {
  return {
    setLatLngs(points): void {
      line.setLatLngs(points);
    },
    // Mutating the live array and calling redraw() is Leaflet's documented
    // way to skip reconverting the whole prefix; bounds are extended as
    // addLatLng does so a line that started empty still projects.
    spliceTail(drop, points): void {
      const latlngs = line.getLatLngs() as Leaflet.LatLng[];
      latlngs.length -= drop;
      const bounds = line.getBounds();
      for (const [lat, lon] of points) {
        const ll = L.latLng(lat, lon);
        latlngs.push(ll);
        bounds.extend(ll);
      }
      line.redraw();
    },
  };
}

/** A missing value renders exactly like a disabled chip: the dimmed "--". */
function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined;
}

function setChipText(
  chip: HTMLElement | null,
  value: number | null | undefined,
  format: (v: number) => string,
): void {
  if (!chip) return;
  chip.textContent = isMissing(value) ? '--' : format(value);
}

let scopeCount = 0;

class SceneState implements Scene {
  readonly ready: Promise<void>;

  private data: SceneData;
  private readonly L: LeafletApi;
  private readonly host: HTMLElement;
  private readonly scopeClass = `scene-scope-${(scopeCount += 1)}`;
  private readonly styleEl: HTMLStyleElement;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private settleReady: () => void = () => {};
  private attrEl: HTMLElement | null;
  private readonly mapEl: HTMLElement;
  private readonly frameEl: HTMLElement;
  private readonly scalelineEl: HTMLElement;
  private readonly scaletextEl: HTMLElement;
  private readonly map: Leaflet.Map;
  private tiles: Leaflet.TileLayer;
  private latlngs: Leaflet.LatLngTuple[];
  private bb: Leaflet.LatLngBounds;
  private layout!: Layout;
  private decor!: Decor;
  private headingChip: HTMLElement | null = null;
  private altChip: HTMLElement | null = null;
  private speedChip: HTMLElement | null = null;
  /** Chip container inside the map frame for exports. */
  private hudRoot: HTMLElement | null;
  private curIdx = 0;
  private disposed = false;
  private readonly picker: TrackPicker | null = null;

  constructor(
    host: HTMLElement,
    firstData: SceneData,
    L: LeafletApi,
    trackPick?: TrackPickHandlers,
  ) {
    this.host = host;
    this.data = firstData;
    this.L = L;
    host.classList.add(this.scopeClass);

    this.styleEl = document.createElement('style');
    document.head.appendChild(this.styleEl);
    const suppressHud = firstData.hudPills === false;
    const suppressAttr = firstData.attributionOnMap === false;
    host.innerHTML = mapMarkup(
      suppressHud ? null : firstData.hud,
      suppressAttr ? null : firstData.attribution,
      this.headingFormat(),
    );
    this.frameEl = el<HTMLElement>(host, '#map-frame');
    this.hudRoot = host.querySelector<HTMLElement>('#hud');
    this.attrEl = host.querySelector<HTMLElement>('#attr');
    this.applyChrome();

    this.mapEl = el<HTMLElement>(host, '#map');
    this.map = L.map(this.mapEl, {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      touchZoom: false,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
      preferCanvas: true,
      zoomSnap: 1,
    });
    this.tiles = this.makeTileLayer(firstData.tileUrl, firstData.tileSource);
    this.tiles.addTo(this.map);
    this.latlngs = this.latlngsOf(firstData);
    this.bb = L.latLngBounds(this.latlngs);

    this.scalelineEl = el<HTMLElement>(host, '#scaleline');
    this.scaletextEl = el<HTMLElement>(host, '#scaletext');

    // Leaflet only creates marker DOM once the map has a view: layoutMap() must precede buildDecor() so the arrow/wrap elements exist.
    this.layoutMap();
    this.decor = this.buildDecor();
    this.rebuildHud();
    if (trackPick) {
      this.picker = new TrackPicker({
        L,
        map: this.map,
        surface: this.frameEl,
        handlers: trackPick,
        latlngs: () => this.latlngs,
        playhead: () => this.curIdx,
        look: () => this.trackPickLook(),
      });
    }

    this.ready = new Promise<void>((resolve) => {
      const markReady = (): void => {
        clearTimeout(this.readyTimer);
        this.readyTimer = undefined;
        resolve();
      };
      this.settleReady = markReady;
      this.tiles.once('load', markReady);
      this.readyTimer = setTimeout(markReady, 12000);
    });
  }

  private scale(): number {
    return computeScale(this.data.width, this.data.height);
  }

  private hudScale(): number {
    return this.data.hudScale ?? 1;
  }

  private hudPosition(): HudPosition {
    return this.data.hudPosition ?? 'top-left';
  }

  private trackPickLook(): TrackPickLook {
    const s = this.scale();
    return {
      hitRadius: Math.max(10, Math.round(12 * s)),
      markerRadius: Math.round(6 * s),
      markerWeight: Math.max(2, Math.round(3 * s)),
      color: themeFor(this.data.style, this.data.trailColor).core,
    };
  }

  private makeTileLayer(tileUrl: string, source: TileSource): Leaflet.TileLayer {
    return this.L.tileLayer(tileUrl, {
      maxZoom: source.maxZoom,
      maxNativeZoom: source.maxNativeZoom,
    });
  }

  private latlngsOf(data: SceneData): Leaflet.LatLngTuple[] {
    return data.lat.map((la, i): Leaflet.LatLngTuple => [la, data.lon[i]]);
  }

  private applyChrome(): void {
    this.styleEl.textContent = sceneCss(
      this.data.tileSource,
      themeFor(this.data.style, this.data.trailColor),
      this.data.width,
      this.data.height,
      this.scale(),
      this.scopeClass,
      this.hudScale(),
      this.hudPosition(),
    );
    if (this.data.attributionOnMap === false) {
      this.attrEl?.remove();
      this.attrEl = null;
      return;
    }
    if (!this.attrEl) {
      const attr = document.createElement('div');
      attr.id = 'attr';
      this.frameEl.insertBefore(attr, this.scalelineEl?.parentElement ?? null);
      this.attrEl = attr;
    }
    this.attrEl.innerHTML = this.data.attribution;
    // The compact map card truncates the credit to one line; the hover title
    // carries the full text wherever the browser can show it.
    this.attrEl.title = this.attrEl.textContent ?? '';
    quietAttributionLinks(this.attrEl);
  }

  private layoutMap(): void {
    const { data, map, mapEl, frameEl } = this;
    const vw = frameEl.clientWidth || data.width;
    const vh = frameEl.clientHeight || data.height;
    let bigW: number;
    let bigH: number;
    if (data.view === 'follow') {
      const pb1 = map.project(this.bb.getNorthWest(), data.zoom);
      const pb2 = map.project(this.bb.getSouthEast(), data.zoom);
      bigW = Math.max(2 * vw, Math.ceil(Math.abs(pb2.x - pb1.x) + 2 * vw));
      bigH = Math.max(2 * vh, Math.ceil(Math.abs(pb2.y - pb1.y) + 2 * vh));
    } else {
      bigW = 2 * vw;
      bigH = 2 * vh;
    }
    mapEl.style.width = bigW + 'px';
    mapEl.style.height = bigH + 'px';
    map.invalidateSize();
    map.setView(data.view === 'follow' ? this.bb.getCenter() : [data.center.lat, data.center.lon], data.zoom);
    const c0 = map.project(map.getCenter(), data.zoom);

    const latC = data.view === 'follow' ? this.bb.getCenter().lat : data.center.lat;
    const mPerPx = metersPerPixel(latC, data.zoom);
    const bestM = scaleBarMeters(mPerPx, 110 * this.scale());
    this.scalelineEl.style.width = Math.round(bestM / mPerPx) + 'px';
    this.scaletextEl.textContent = bestM >= 1000 ? bestM / 1000 + ' km' : bestM + ' m';
    this.layout = { vw, vh, bigW, bigH, c0, bestM, mPerPx };
    this.picker?.invalidate();
  }

  private buildGhostLayers(theme: Theme, ghostLatlngs: Leaflet.LatLngTuple[], ghostDash: string): Leaflet.Layer[] {
    const s = this.scale();
    const layers: Leaflet.Layer[] = [];
    if (theme.ghostCasing) {
      const ghostCasing = this.L.polyline(ghostLatlngs, {
        color: theme.ghostCasing,
        weight: Math.max(3, 4.6 * s),
        opacity: 1,
        dashArray: ghostDash,
        lineCap: 'round',
        smoothFactor: 0,
      });
      ghostCasing.addTo(this.map);
      layers.push(ghostCasing);
    }
    const ghost = this.L.polyline(ghostLatlngs, {
      color: theme.ghost,
      weight: Math.max(2, 2.8 * s),
      opacity: theme.ghostOpacity,
      dashArray: ghostDash,
      lineCap: 'round',
      smoothFactor: 0,
    });
    ghost.addTo(this.map);
    layers.push(ghost);
    return layers;
  }

  // Creation order sets stacking: thickest first so the core stays on top.
  private buildTrailLayers(theme: Theme): Leaflet.Polyline[] {
    // smoothFactor 0 keeps Leaflet from re-simplifying the pre-decimated path.
    const wCore = Math.max(3, 5.5 * this.scale());
    const trailGlow: Leaflet.Polyline = this.L.polyline([], {
      color: theme.glow,
      weight: wCore * 2.6,
      opacity: 1,
      lineCap: 'round',
      lineJoin: 'round',
      smoothFactor: 0,
    });
    trailGlow.addTo(this.map);
    const trailCasing: Leaflet.Polyline = this.L.polyline([], {
      color: theme.casing,
      weight: wCore * 1.6,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round',
      smoothFactor: 0,
    });
    trailCasing.addTo(this.map);
    const trail: Leaflet.Polyline = this.L.polyline([], {
      color: theme.trailCore,
      weight: wCore,
      opacity: 1,
      lineCap: 'round',
      lineJoin: 'round',
      smoothFactor: 0,
    });
    trail.addTo(this.map);
    return [trail, trailGlow, trailCasing];
  }

  private buildMarker(theme: Theme, s: number): { startDot: Leaflet.Layer; drone: Leaflet.Marker } {
    const startDot = this.L.circleMarker(this.latlngs[0], {
      radius: Math.round(7 * s),
      color: '#ffffff',
      weight: Math.max(2, 2 * s),
      fillColor: theme.core,
      fillOpacity: 1,
    });
    startDot.addTo(this.map);
    const drone: Leaflet.Marker = this.L.marker(this.latlngs[0], {
      icon: this.L.divIcon({
        className: 'drone-icon',
        html: droneMarkerMarkup(theme.core),
        iconSize: [Math.round(46 * s), Math.round(46 * s)],
        iconAnchor: [Math.round(23 * s), Math.round(23 * s)],
      }),
      interactive: false,
      keyboard: false,
    });
    drone.addTo(this.map);
    return { startDot, drone };
  }

  private buildCameraViewLayers(s: number): { layers: Leaflet.Layer[]; cameraView: CameraViewLayers } {
    const sightlineDash = Math.round(6 * s) + ' ' + Math.round(6 * s);
    const footprintCasing = this.L.polygon([], {
      color: CAMERA_VIEW_HALO,
      weight: Math.max(3, 4.4 * s),
      opacity: 0.9,
      fill: false,
      lineJoin: 'round',
      interactive: false,
    });
    footprintCasing.addTo(this.map);
    const footprint = this.L.polygon([], {
      color: CAMERA_VIEW_COLOR,
      weight: Math.max(2, 2.2 * s),
      opacity: 0.95,
      fillColor: CAMERA_VIEW_COLOR,
      fillOpacity: 0.22,
      lineJoin: 'round',
      interactive: false,
    });
    footprint.addTo(this.map);
    const sightlineCasing = this.L.polyline([], {
      color: CAMERA_VIEW_HALO,
      weight: Math.max(3, 4.2 * s),
      opacity: 0.85,
      dashArray: sightlineDash,
      lineCap: 'round',
      interactive: false,
    });
    sightlineCasing.addTo(this.map);
    const sightline = this.L.polyline([], {
      color: CAMERA_VIEW_COLOR,
      weight: Math.max(2, 2.2 * s),
      opacity: 0.95,
      dashArray: sightlineDash,
      lineCap: 'round',
      interactive: false,
    });
    sightline.addTo(this.map);
    const directionHeadCasing = this.L.polyline([], {
      color: CAMERA_VIEW_HALO,
      weight: Math.max(3, 4.2 * s),
      opacity: 0.85,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    });
    directionHeadCasing.addTo(this.map);
    const directionHead = this.L.polyline([], {
      color: CAMERA_VIEW_COLOR,
      weight: Math.max(2, 2.2 * s),
      opacity: 0.95,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    });
    directionHead.addTo(this.map);
    const cameraView: CameraViewLayers = {
      footprintCasing,
      footprint,
      sightlineCasing,
      sightline,
      directionHeadCasing,
      directionHead,
    };
    return {
      layers: [
        footprintCasing,
        footprint,
        sightlineCasing,
        sightline,
        directionHeadCasing,
        directionHead,
      ],
      cameraView,
    };
  }

  private buildReferencePointLayers(s: number): Leaflet.Layer[] {
    const point = this.data.referencePoint;
    if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return [];
    const anchorLon = this.data.view === 'follow' ? this.bb.getCenter().lng : this.data.center.lon;
    const unwrapped = Number.isFinite(anchorLon) ? unwrapPointNear(point, anchorLon) : point;
    const latlng: Leaflet.LatLngTuple = [unwrapped.lat, unwrapped.lon];
    const halo = this.L.circleMarker(latlng, {
      radius: Math.round(8.5 * s),
      color: CAMERA_VIEW_HALO,
      weight: Math.max(2, 2.5 * s),
      opacity: 0.9,
      fill: false,
      interactive: false,
    });
    halo.addTo(this.map);
    const pin = this.L.circleMarker(latlng, {
      radius: Math.round(6.5 * s),
      color: '#ffffff',
      weight: Math.max(2, 2 * s),
      opacity: 0.95,
      fillColor: CAMERA_VIEW_COLOR,
      fillOpacity: 0.95,
      interactive: false,
    });
    pin.addTo(this.map);
    return [halo, pin];
  }

  private buildDecor(): Decor {
    const theme = themeFor(this.data.style, this.data.trailColor);
    const s = this.scale();
    const ghostLatlngs: Leaflet.LatLngTuple[] = this.data.trailLat.map(
      (la, i): Leaflet.LatLngTuple => [la, this.data.trailLon[i]],
    );
    const ghostDash = Math.round(7 * s) + ' ' + Math.round(9 * s);

    const ghostLayers = this.buildGhostLayers(theme, ghostLatlngs, ghostDash);
    const cameraBuilt = this.data.cameraViewEnabled ? this.buildCameraViewLayers(s) : null;
    const trailLayers = this.buildTrailLayers(theme);
    const referenceLayers = this.buildReferencePointLayers(s);
    const { startDot, drone } = this.buildMarker(theme, s);

    const decor: Decor = {
      layers: [
        ...trailLayers,
        ...referenceLayers,
        startDot,
        drone,
        ...(cameraBuilt ? cameraBuilt.layers : []),
        ...ghostLayers,
      ],
      trailLayers,
      cameraView: cameraBuilt?.cameraView ?? null,
      drone,
      trailCtl: createTrailController(
        {
          lat: this.data.trailLat,
          lon: this.data.trailLon,
          frame: this.data.trailFrame,
        },
        { lat: this.data.lat, lon: this.data.lon },
        trailLayers.map((line) => trailLayerFor(this.L, line)),
      ),
      arrowEl: this.host.querySelector<HTMLElement>('#drone-arrow'),
    };
    if (!this.data.hud.heading && decor.arrowEl) decor.arrowEl.style.display = 'none';
    return decor;
  }

  private rebuildDecor(): void {
    for (const layer of this.decor.layers) layer.remove();
    this.decor = this.buildDecor();
    this.picker?.invalidate();
  }

  private headingFormat(): HeadingFormat {
    return this.data.headingFormat ?? 'arrow';
  }

  private rebuildHud(): void {
    // A scene whose caller overlays its own pills draws none of its own (#283).
    if (this.data.hudPills === false) {
      this.hudRoot?.remove();
      this.hudRoot = null;
    } else {
      if (!this.hudRoot) {
        const hud = document.createElement('div');
        hud.id = 'hud';
        this.frameEl.insertBefore(hud, this.attrEl ?? this.scalelineEl?.parentElement ?? null);
        this.hudRoot = hud;
      }
      this.hudRoot.innerHTML = hudMarkup(this.data.hud, this.headingFormat());
    }
    this.headingChip = this.hudRoot?.querySelector<HTMLElement>('#chip-heading') ?? null;
    this.altChip = this.hudRoot?.querySelector<HTMLElement>('#chip-alt') ?? null;
    this.speedChip = this.hudRoot?.querySelector<HTMLElement>('#chip-speed') ?? null;
    if (this.decor.arrowEl) {
      this.decor.arrowEl.style.display = this.data.hud.heading ? '' : 'none';
    }
  }

  private updateTransform(i: number): void {
    const { data, layout, decor, mapEl } = this;
    let dx = 0;
    let dy = 0;
    if (data.view === 'follow') {
      const p = this.map.project(this.latlngs[i], data.zoom);
      dx = p.x - layout.c0.x;
      dy = p.y - layout.c0.y;
    }
    mapEl.style.transform =
      'translate(' + (layout.vw / 2 - layout.bigW / 2 - dx) + 'px,' +
      (layout.vh / 2 - layout.bigH / 2 - dy) + 'px)';
    this.scalelineEl.style.width = Math.round(layout.bestM / layout.mPerPx) + 'px';
    if (data.hud.heading && decor.arrowEl) {
      decor.arrowEl.style.transform = 'rotate(' + data.headingDeg[i] + 'deg)';
    }
  }

  private updateHud(i: number): void {
    // A disabled chip and a missing sample share one presentation: the dimmed
    // "--" placeholder instead of a value (#272 review).
    this.setReadout(this.altChip, this.data.hud.alt ? this.data.alt[i] : null, (a) => String(Math.round(a)));
    this.setReadout(this.speedChip, this.data.hud.speed ? this.data.speed[i] : null, (s) => s.toFixed(1));
    this.setHeading(this.headingChip, this.data.headingDeg[i]);
  }

  /** The heading pill shows either a rotated arrow or numeric degrees; a
      missing sample falls back to the dimmed "--", matching the preview chip (#283). */
  private setHeading(chip: HTMLElement | null, deg: number | null | undefined): void {
    if (!chip) return;
    const num = chip.querySelector<HTMLElement>('.num');
    if (this.headingFormat() === 'degrees') {
      if (num) num.style.display = '';
      setChipText(num, deg, formatHeadingDegrees);
      return;
    }
    const missing = isMissing(deg);
    const arrow = chip.querySelector<HTMLElement>('.chip-arrow');
    if (arrow) {
      arrow.hidden = missing;
      if (!missing) arrow.style.transform = 'rotate(' + deg + 'deg)';
    }
    if (num) {
      num.style.display = missing ? '' : 'none';
      if (missing) num.textContent = '--';
    }
  }

  private setReadout(
    chip: HTMLElement | null,
    value: number | null | undefined,
    format: (v: number) => string,
  ): void {
    if (!chip) return;
    setChipText(chip.querySelector<HTMLElement>('.num'), value, format);
  }

  private updateCameraView(i: number): void {
    const layers = this.decor.cameraView;
    if (!layers) return;
    const lat = this.data.lat[i];
    const lon = this.data.lon[i];
    const drone = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
    const sample = this.data.cameraView?.[i] ?? null;
    const directionRayM = CAMERA_DIRECTION_RAY_PX * this.scale() * this.layout.mPerPx;
    const resolved = resolveCameraView(drone, sample, directionRayM);
    if (resolved.status === 'footprint') {
      const poly: Leaflet.LatLngTuple[] = resolved.polygon.map((p) => [p.lat, p.lon]);
      const line: Leaflet.LatLngTuple[] = resolved.sightline.map((p) => [p.lat, p.lon]);
      layers.footprintCasing.setLatLngs(poly);
      layers.footprint.setLatLngs(poly);
      layers.sightlineCasing.setLatLngs(line);
      layers.sightline.setLatLngs(line);
      layers.directionHeadCasing.setLatLngs([]);
      layers.directionHead.setLatLngs([]);
      return;
    }
    if (resolved.status === 'direction') {
      const line: Leaflet.LatLngTuple[] = resolved.sightline.map((p) => [p.lat, p.lon]);
      const head: Leaflet.LatLngTuple[] = resolved.chevron.map((p) => [p.lat, p.lon]);
      layers.footprintCasing.setLatLngs([]);
      layers.footprint.setLatLngs([]);
      layers.sightlineCasing.setLatLngs(line);
      layers.sightline.setLatLngs(line);
      layers.directionHeadCasing.setLatLngs(head);
      layers.directionHead.setLatLngs(head);
      return;
    }
    layers.footprintCasing.setLatLngs([]);
    layers.footprint.setLatLngs([]);
    layers.sightlineCasing.setLatLngs([]);
    layers.sightline.setLatLngs([]);
    layers.directionHeadCasing.setLatLngs([]);
    layers.directionHead.setLatLngs([]);
  }

  setFrame(i: number): Promise<void> {
    this.curIdx = i;
    this.decor.trailCtl.setFrame(i);
    this.decor.drone.setLatLng(this.latlngs[i]);
    this.updateCameraView(i);
    this.updateTransform(i);
    this.updateHud(i);
    this.picker?.refresh();
    // Canvas painting is deferred to requestAnimationFrame
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
  }

  relayout(): void {
    if (this.disposed) return;
    this.layoutMap();
    void this.setFrame(this.curIdx);
  }

  update(next: SceneData): Promise<void> {
    const prev = this.data;
    this.data = next;
    const styleChanged = next.style !== prev.style;
    const sizeChanged = next.width !== prev.width || next.height !== prev.height;
    const trackChanged = next.lat !== prev.lat || next.lon !== prev.lon;
    if (trackChanged) {
      this.latlngs = this.latlngsOf(next);
      this.bb = this.L.latLngBounds(this.latlngs);
    }
    const lookChanged = styleChanged || next.trailColor !== prev.trailColor || sizeChanged;
    const hudScaleChanged = (next.hudScale ?? 1) !== (prev.hudScale ?? 1);
    const hudPositionChanged =
      (next.hudPosition ?? 'top-left') !== (prev.hudPosition ?? 'top-left');
    if (
      lookChanged ||
      hudScaleChanged ||
      hudPositionChanged ||
      next.attribution !== prev.attribution ||
      next.attributionOnMap !== prev.attributionOnMap
    ) {
      this.applyChrome();
    }
    if (styleChanged) {
      // Zoom constraints are per tile layer (topo is native to z17), so a style switch swaps the layer instead of only its URL.
      this.tiles.remove();
      this.tiles = this.makeTileLayer(next.tileUrl, next.tileSource);
      this.tiles.addTo(this.map);
    } else if (next.tileUrl !== prev.tileUrl) {
      this.tiles.setUrl(next.tileUrl);
    }
    const trailChanged =
      next.trailLat !== prev.trailLat ||
      next.trailLon !== prev.trailLon ||
      next.trailFrame !== prev.trailFrame;
    const cameraViewToggled = Boolean(next.cameraViewEnabled) !== Boolean(prev.cameraViewEnabled);
    const referencePointChanged =
      (next.referencePoint?.lat ?? null) !== (prev.referencePoint?.lat ?? null) ||
      (next.referencePoint?.lon ?? null) !== (prev.referencePoint?.lon ?? null);
    if (lookChanged || trailChanged || trackChanged || cameraViewToggled || referencePointChanged) {
      this.rebuildDecor();
    }
    if (
      !hudEq(prev.hud, next.hud) ||
      (prev.headingFormat ?? 'arrow') !== (next.headingFormat ?? 'arrow') ||
      next.hudPills !== prev.hudPills
    ) this.rebuildHud();
    const layoutChanged =
      styleChanged ||
      sizeChanged ||
      trackChanged ||
      next.zoom !== prev.zoom ||
      next.view !== prev.view ||
      next.center.lat !== prev.center.lat ||
      next.center.lon !== prev.center.lon;
    if (layoutChanged) this.layoutMap();
    this.curIdx = Math.max(0, Math.min(this.curIdx, this.latlngs.length - 1));
    return this.setFrame(this.curIdx);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.readyTimer);
    this.readyTimer = undefined;
    this.settleReady();
    this.picker?.dispose();
    this.map.remove();
    this.styleEl.remove();
    this.host.classList.remove(this.scopeClass);
  }
}

export function createScene(
  host: HTMLElement,
  firstData: SceneData,
  deps: { L: LeafletApi; trackPick?: TrackPickHandlers },
): Scene {
  return new SceneState(host, firstData, deps.L, deps.trackPick);
}
