import { hasAltitude, resolveHudLayout } from './config.js';
import type { AppearanceSettings, HudLayout, RenderConfig } from './config.js';
import { decimateTrack } from './decimate.js';
import type { DecimatedTrack } from './decimate.js';
import { unproject } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { planView } from './plan.js';
import type { OverviewPlan } from './plan.js';
import type { SceneData } from './renderer/scene.js';
import { TILE_SOURCES } from './tilesources.js';
import type { FrameChannels } from 'drone-path-core/telemetry-math';

export interface RenderPageOpts
  extends FrameChannels,
    Pick<RenderConfig, 'width' | 'height'>,
    Pick<
      AppearanceSettings,
      'style' | 'view' | 'zoom' | 'trailColor' | 'hud' | 'headingFormat' | 'hudScale' | 'hudPosition'
    > {
  center: LatLon;
  attribution: string;
  decimated: DecimatedTrack;
}

export function planPageOpts(opts: {
  bbox: Bbox;
  width: number;
  height: number;
  config: AppearanceSettings;
  frames: FrameChannels;
  planned?: { overview: OverviewPlan; hud: HudLayout };
  previous?: { zoom: number; decimated: DecimatedTrack };
}): RenderPageOpts {
  const { bbox, width, height, config, frames, planned, previous } = opts;
  const overview = planned?.overview ?? planView(bbox, width, height, config, frames);
  const hud = planned?.hud ?? resolveHudLayout(config.hud, hasAltitude(frames.alt));
  const decimated =
    previous && previous.zoom === overview.zoom
      ? previous.decimated
      : decimateTrack(frames.lat, frames.lon, overview.zoom);
  return {
    width,
    height,
    style: config.style,
    trailColor: config.trailColor,
    view: config.view,
    center: unproject(overview.centerPx.x, overview.centerPx.y, overview.zoom),
    zoom: overview.zoom,
    attribution: TILE_SOURCES[config.style].attribution,
    lat: frames.lat,
    lon: frames.lon,
    alt: frames.alt,
    speed: frames.speed,
    headingDeg: frames.headingDeg,
    hud,
    headingFormat: config.headingFormat,
    hudScale: config.hudScale,
    hudPosition: config.hudPosition,
    decimated,
  };
}

export function buildSceneData(opts: RenderPageOpts, tileBase: string): SceneData {
  const {
    width, height, style, trailColor, view, center, zoom, attribution,
    lat, lon, alt, speed, headingDeg, hud, headingFormat, hudScale, hudPosition, decimated,
  } = opts;
  return {
    style,
    trailColor,
    tileUrl: tileBase + '/' + style + '/{z}/{x}/{y}.png',
    tileSource: TILE_SOURCES[style],
    view,
    width,
    height,
    zoom,
    center: { lat: center.lat, lon: center.lon },
    attribution,
    lat, lon, alt, speed, headingDeg,
    hud,
    headingFormat,
    hudScale,
    hudPosition,
    trailLat: decimated.lat,
    trailLon: decimated.lon,
    trailFrame: decimated.frame,
  };
}
