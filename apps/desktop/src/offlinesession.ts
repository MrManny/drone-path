import path from 'node:path';

import { archiveDbPath } from 'drone-path-archive/paths';
import { scanPhotoTrackRecord } from 'drone-path-archive/scanner';
import type { ScanPhotoMetadata, ScanRecord } from 'drone-path-archive/scanner';
import { archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import type { ArchiveStore } from 'drone-path-archive/store';
import { bearingDeg, haversineM } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import type { TelemetryDocumentInput, TelemetryFrameInput } from 'drone-path-core/telemetry-json';
import type { FrameChannels } from 'drone-path-core/telemetry-math';
import type { TrackRecord, TrackStream } from 'drone-path-core/track';
import type { RenderConfig } from 'drone-path-engine/config';
import { buildSceneData, planPageOpts } from 'drone-path-engine/render-page';
import { TILE_BASE } from '#shared/appurls.js';
import type { PreparedUiSession } from './appsession.js';

interface SamplePoint {
  lat: number;
  lon: number;
  tSec: number;
  segment: number;
}

function flattenTrackPoints(
  track: readonly (readonly { lat: number; lon: number; tSec: number }[])[],
): SamplePoint[] {
  const flat: SamplePoint[] = [];
  for (let segment = 0; segment < track.length; segment++) {
    for (const pt of track[segment]) {
      if (Number.isFinite(pt.lat) && Number.isFinite(pt.lon) && Number.isFinite(pt.tSec)) {
        flat.push({ lat: pt.lat, lon: pt.lon, tSec: pt.tSec, segment });
      }
    }
  }
  flat.sort((a, b) => a.tSec - b.tSec);
  return flat;
}

function interpolateOfflineChannels(
  points: readonly SamplePoint[],
  frames: number,
  fps: number,
): FrameChannels {
  const lat: number[] = new Array(frames).fill(points[0]?.lat ?? 0);
  const lon: number[] = new Array(frames).fill(points[0]?.lon ?? 0);
  const alt: (number | null)[] = new Array(frames).fill(null);
  const speed: (number | null)[] = new Array(frames).fill(null);
  const headingDeg: number[] = new Array(frames).fill(0);

  if (points.length === 0 || frames <= 0 || fps <= 0) {
    return { lat, lon, alt, speed, headingDeg };
  }

  let cursor = 0;
  let lastHeading = 0;
  for (let frame = 0; frame < frames; frame++) {
    const t = frame / fps;
    while (cursor < points.length && points[cursor].tSec <= t) cursor++;
    const prev = points[cursor - 1];
    const next = points[cursor];

    if (prev && next && prev.segment === next.segment) {
      const dt = next.tSec - prev.tSec;
      const alpha = dt > 0 ? Math.max(0, Math.min(1, (t - prev.tSec) / dt)) : 0;
      lat[frame] = prev.lat + (next.lat - prev.lat) * alpha;
      lon[frame] = prev.lon + (next.lon - prev.lon) * alpha;
      if (dt > 0) {
        const distM = haversineM(prev, next);
        speed[frame] = distM / dt;
        if (distM > 0.05) {
          lastHeading = bearingDeg(prev, next);
        }
      }
      headingDeg[frame] = lastHeading;
    } else if (prev) {
      lat[frame] = prev.lat;
      lon[frame] = prev.lon;
      headingDeg[frame] = lastHeading;
    } else if (next) {
      lat[frame] = next.lat;
      lon[frame] = next.lon;
      headingDeg[frame] = lastHeading;
    }
  }

  return { lat, lon, alt, speed, headingDeg };
}

function bboxOfPoints(points: readonly SamplePoint[]): Bbox | null {
  if (points.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lon < minLon) minLon = pt.lon;
    if (pt.lon > maxLon) maxLon = pt.lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

function buildOfflineTelemetry(
  sourceRaw: string | undefined,
  trackSegments: readonly (readonly { tSec: number; lat: number; lon: number }[])[],
  headingDeg: readonly number[],
  frameCount: number,
  fps: number,
  photo: ScanPhotoMetadata | null,
): { telemetry: TelemetryDocumentInput | null; track: TrackStream } | null {
  if (frameCount === 0) return null;
  const source: 'srt' | 'cammeta' = sourceRaw === 'srt' ? 'srt' : 'cammeta';
  const frames: TelemetryFrameInput[] = Array.from({ length: frameCount }, () => ({
    lat: null,
    lng: null,
  }));
  const records: TrackRecord[] = [];
  for (let segIdx = 0; segIdx < trackSegments.length; segIdx++) {
    const seg = trackSegments[segIdx];
    if (seg.length === 0) continue;
    if (records.length > 0) {
      records.push({ tSec: seg[0].tSec, lat: null, lng: null });
    }
    for (const pt of seg) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      const point = { tSec: pt.tSec, lat: pt.lat, lng: pt.lon };
      records.push(photo ? scanPhotoTrackRecord(photo, point) : point);
      const idx = Math.max(0, Math.min(frameCount - 1, Math.round(pt.tSec * fps)));
      frames[idx] = { lat: pt.lat, lng: pt.lon };
    }
  }
  if (records.length === 0) return null;
  const track: TrackStream = {
    records,
    fpsValue: fps,
    frameCount,
  };
  if (photo) {
    return { telemetry: null, track };
  }
  const telemetry: TelemetryDocumentInput = {
    source,
    headingMode: 'cog',
    frameCount,
    frames,
    headingDeg,
  };
  return { telemetry, track };
}

const NO_PHOTO_METADATA: ScanPhotoMetadata = {
  altAbs: null,
  altRel: null,
  gimbalYawDeg: null,
  gimbalPitchDeg: null,
};

function photoMetadataOf(record: ScanRecord): ScanPhotoMetadata | null {
  if (record.mediaType !== 'photo') return null;
  return record.photo ?? NO_PHOTO_METADATA;
}

export function loadOfflineArchiveSession(
  clipPath: string,
  config: RenderConfig,
  options?: {
    dbPath?: string;
    withStore?: <T>(dbPath: string, fn: (store: ArchiveStore) => T) => T;
  },
): PreparedUiSession | null {
  const resolved = path.resolve(clipPath);
  const dbPath = options?.dbPath ?? archiveDbPath();
  const runWithStore = options?.withStore ?? withArchiveStore;
  const key = archiveClipKey(resolved);

  const indexed = runWithStore(dbPath, (store) => {
    const clip = store.getClipByKey(key);
    if (!clip) return null;
    const shots = store.readClipSegments(key);
    const run = store.latestSharpnessRun(key);
    const sharpness = run
      ? store.readSharpnessSamples(run.runId).map(({ tSec, sharpnessScore }) => ({ tSec, sharpnessScore }))
      : undefined;
    return { clip, shots, sharpness };
  });

  if (!indexed) return null;
  const { clip, shots, sharpness } = indexed;
  const { record } = clip;
  const points = flattenTrackPoints(record.track);
  const fpsSpec = record.video?.fps ?? { num: 30, den: 1, value: 30, str: '30' };
  const fps = fpsSpec.value > 0 ? fpsSpec.value : 30;
  const inferredDuration =
    record.video?.durationSec ??
    (record.video && record.video.frames > 0 ? record.video.frames / fps : null) ??
    (points.length > 0 ? points[points.length - 1].tSec : 0);
  const durationSec = Number.isFinite(inferredDuration) && inferredDuration > 0 ? inferredDuration : 0;
  const frames =
    record.video && record.video.frames > 0
      ? record.video.frames
      : Math.max(1, Math.round(durationSec * fps));
  const width = record.video?.width && record.video.width > 0 ? record.video.width : 1920;
  const height = record.video?.height && record.video.height > 0 ? record.video.height : 1080;
  const bbox = record.bbox ?? bboxOfPoints(points);

  let scene = null;
  let telemetryExport: { telemetry: TelemetryDocumentInput | null; track: TrackStream } | null = null;
  if (bbox && points.length > 0) {
    const channels = interpolateOfflineChannels(points, frames, fps);
    const pageOpts = planPageOpts({
      bbox,
      width: config.width,
      height: config.height,
      config,
      frames: channels,
    });
    scene = buildSceneData(pageOpts, TILE_BASE);
    telemetryExport = buildOfflineTelemetry(
      record.telemetry?.source,
      record.track ?? [],
      channels.headingDeg,
      frames,
      fps,
      photoMetadataOf(record),
    );
  }

  return {
    session: {
      fileName: path.basename(resolved),
      filePath: resolved,
      ...(record.mediaType !== undefined ? { mediaType: record.mediaType } : {}),
      offline: true,
      recordingDate: record.cameraCreationTime ?? undefined,
      scene,
      shots,
      ...(sharpness !== undefined ? { sharpness } : {}),
      trackDistanceM: record.telemetry?.trackDistanceM ?? null,
      maxAltitudeM: null,
      fpsSpec,
      video: {
        src: '',
        fps,
        frames,
        width,
        height,
      },
      tileBase: TILE_BASE,
      bbox,
      durationSec,
    },
    telemetry: telemetryExport?.telemetry ?? null,
    track: telemetryExport?.track ?? null,
  };
}
