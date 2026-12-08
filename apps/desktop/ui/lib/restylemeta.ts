import { bearingDeg } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import { appearanceOf } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import { buildSceneData, planPageOpts } from 'drone-path-engine/render-page';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { restyleSceneData } from 'drone-path-engine/restyle';
import type { RestyleMeta } from 'drone-path-engine/restyle';
import { TILE_BASE } from '../../shared/appurls.js';
import type { ArchiveClipDto, ArchiveTrackPoint, UiSession } from '../../shared/ipc.js';
import { getExampleFlight } from './exampleflight.js';

export function restyleMeta(session: UiSession): RestyleMeta {
  if (!session.bbox) {
    throw new Error('session has no map bbox');
  }
  return {
    fps: session.video.fps,
    frames: session.video.frames,
    tileBase: session.tileBase,
    bbox: session.bbox,
  };
}

export function restyleSession(
  session: UiSession,
  config: RenderConfig,
  size?: { width: number; height: number },
): SceneData {
  if (!session.scene) {
    throw new Error('session has no map scene');
  }
  return restyleSceneData(session.scene, appearanceOf(config), restyleMeta(session), size);
}

function bboxOfPoints(points: readonly ArchiveTrackPoint[]): Bbox {
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let minLon = points[0].lon;
  let maxLon = points[0].lon;
  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

function headingForTrack(points: readonly ArchiveTrackPoint[]): number[] {
  return points.map((_, i) => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(points.length - 1, i + 1)];
    if (before.lat === after.lat && before.lon === after.lon) return 0;
    return bearingDeg(before, after);
  });
}

export function examplePreviewScene(
  config: RenderConfig,
  size?: { width: number; height: number },
): SceneData {
  const example = getExampleFlight();
  return restyleSceneData(example.baseScene, appearanceOf(config), example.meta, size);
}

export function archivePreviewFrames(clip: ArchiveClipDto): number {
  const count = clip.track.reduce((sum, segment) => sum + segment.length, 0);
  return count > 0 ? count : getExampleFlight().frames;
}

export interface ArchiveClipPreviewTelemetry {
  alt?: (number | null)[];
  speed?: (number | null)[];
  headingDeg?: number[];
}

export function archiveClipScene(
  clip: ArchiveClipDto,
  config: RenderConfig,
  size?: { width: number; height: number },
  telemetry?: ArchiveClipPreviewTelemetry,
): SceneData {
  const points = clip.track.flat();
  if (points.length === 0) return examplePreviewScene(config, size);
  const alt =
    telemetry?.alt && telemetry.alt.length === points.length
      ? telemetry.alt
      : points.map(() => null);
  const speed =
    telemetry?.speed && telemetry.speed.length === points.length
      ? telemetry.speed
      : points.map(() => null);
  const headingDeg =
    telemetry?.headingDeg && telemetry.headingDeg.length === points.length
      ? telemetry.headingDeg
      : headingForTrack(points);
  const planned = planPageOpts({
    bbox: clip.bbox ?? bboxOfPoints(points),
    width: size?.width ?? config.width,
    height: size?.height ?? config.height,
    config: appearanceOf(config),
    frames: {
      lat: points.map((pt) => pt.lat),
      lon: points.map((pt) => pt.lon),
      alt,
      speed,
      headingDeg,
    },
  });
  return buildSceneData(planned, TILE_BASE);
}
