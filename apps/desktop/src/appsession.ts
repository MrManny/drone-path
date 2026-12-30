import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { TILE_BASE, mediaUrlFor } from '#shared/appurls.js';
import type { RenderConfig } from 'drone-path-engine/config';
import { parseAppearanceSettings } from 'drone-path-engine/config';
import { asRecord, parseValue, strictShape } from 'drone-path-core/validation';
import { ERR_NO_TELEMETRY, codedError, errorMessage } from 'drone-path-core/errors';
import { haversineM, isGpsFix } from 'drone-path-core/geo';
import {
  MARKER_ITEM_SHAPE,
  serializeDaVinciResolveCsv,
  serializeFcpxmlMarkers,
} from 'drone-path-core/nle-markers';
import type { MarkerRange } from 'drone-path-core/nle-markers';
import { classifyError, codedDesktopError } from '#shared/errors.js';
import { NLE_MARKER_FORMATS } from '#shared/ipc.js';
import type {
  NleMarkerFormat,
  OpenArchiveClipRequest,
  PageVideo,
  PickRequest,
  PickResult,
  SaveNleMarkersRequest,
  StillFrameSaveRequest,
  TrackSaveRequest,
  UiSession,
} from '#shared/ipc.js';

export type { OpenArchiveClipRequest, PageVideo, PickRequest, PickResult, TrackSaveRequest, UiSession };
import type { VideoProbe } from 'drone-path-core/ffmpeg';
import { probeVideo } from 'drone-path-core/ffmpeg';
import { timeAt } from 'drone-path-core/frametime';
import { segmentFlightShots } from 'drone-path-core/shot-segmentation';
import { loadTelemetrySamples } from 'drone-path-core/telemetry';
import type { SourceSamples } from 'drone-path-core/telemetry';
import { computeTelemetryIfFixed } from 'drone-path-core/telemetry-math';
import { isPhoto } from 'drone-path-archive/scanner';
import { photoTrackRecord, readPhotoTelemetry } from 'drone-path-core/photo-telemetry';
import { isRecordingName } from 'drone-path-engine/recordings';
import { replayAltitude } from './replayaltitude.js';
import { reviewCamera } from './reviewcamera.js';
import { buildSceneData, planPageOpts } from 'drone-path-engine/render-page';
import {
  prepareSession,
  recordingPageOpts,
  telemetryExportInput,
  trackExportStream,
} from 'drone-path-engine/pipeline';
import type { LogFn } from 'drone-path-engine/logging';
import type { PipelineDeps, PrepareProgressFn } from 'drone-path-engine/pipeline';
import type { TelemetryDocumentInput } from 'drone-path-core/telemetry-json';
import { trackFormatOf } from 'drone-path-core/track-format';
import { serializeGeoJsonTracks } from 'drone-path-core/track-geojson';
import { serializeGpxTracks } from 'drone-path-core/track-gpx';
import { serializeKmlTracks } from 'drone-path-core/track-kml';
import { kmzBytes } from 'drone-path-core/track-kmz';
import type { TrackExportInput } from 'drone-path-core/track-write';
import type { TrackRecord, TrackStream, TrackWaypoint } from 'drone-path-core/track';

export function frameExactDuration(probe: VideoProbe): number {
  return timeAt(probe.frames, probe.fps.value);
}

export function parsePickRequest(raw: unknown): PickRequest {
  const input = asRecord(raw);
  return { settings: parseAppearanceSettings(input.settings) };
}

const OPEN_ARCHIVE_CLIP_SHAPE = {
  path: z.unknown().optional(),
  settings: z.unknown().optional(),
  seekSec: z.unknown().optional(),
} as z.ZodRawShape;

export function parseOpenArchiveClipRequest(raw: unknown): OpenArchiveClipRequest {
  const input = parseValue(
    strictShape(OPEN_ARCHIVE_CLIP_SHAPE, {
      invalid: 'invalid open archive clip request',
      unknownKey: (key) => `unknown open archive clip request key ${key}`,
    }),
    raw,
  );
  const clipPath = parseValue(
    z
      .string({ error: () => 'invalid open archive clip request: path' })
      .refine((value) => value.trim().length > 0, {
        error: () => 'invalid open archive clip request: path',
      }),
    input.path,
  );
  const settings = parseAppearanceSettings(input.settings);
  const seekSec =
    input.seekSec === undefined
      ? undefined
      : parseValue(
          z.number({ error: () => 'invalid open archive clip request: seekSec' }).finite().min(0),
          input.seekSec,
        );
  return seekSec === undefined
    ? { path: clipPath, settings }
    : { path: clipPath, settings, seekSec };
}

const TRACK_SAVE_SHAPE = {
  outPath: z.unknown().optional(),
} as z.ZodRawShape;

export function parseTrackSaveRequest(raw: unknown): TrackSaveRequest {
  const request = parseValue(
    strictShape(TRACK_SAVE_SHAPE, {
      invalid: 'invalid track save request',
      unknownKey: (key) => `unknown track save request key ${key}`,
    }),
    raw,
  );
  const outPath = parseValue(
    z
      .string({ error: () => 'invalid track save request: outPath' })
      .min(1, { error: () => 'invalid track save request: outPath' }),
    request.outPath,
  );
  if (!path.isAbsolute(outPath)) {
    throw codedDesktopError('OUTPUT_PATH_ABSOLUTE', `output path must be absolute: ${outPath}`);
  }
  try {
    trackFormatOf(outPath);
  } catch (e) {
    throw codedDesktopError(
      'INVALID_REQUEST',
      `invalid track save request: outPath must be a .gpx, .geojson, .kml, .kmz or .json file: ${outPath}`,
      undefined,
      e,
    );
  }
  return { outPath };
}

const STILL_FRAME_SAVE_SHAPE = {
  outPath: z.unknown().optional(),
  tSec: z.unknown().optional(),
} as z.ZodRawShape;

export function parseStillFrameSaveRequest(raw: unknown): StillFrameSaveRequest {
  const request = parseValue(
    strictShape(STILL_FRAME_SAVE_SHAPE, {
      invalid: 'invalid still frame save request',
      unknownKey: (key) => `unknown still frame save request key ${key}`,
    }),
    raw,
  );
  const outPath = parseValue(
    z
      .string({ error: () => 'invalid still frame save request: outPath' })
      .min(1, { error: () => 'invalid still frame save request: outPath' }),
    request.outPath,
  );
  if (!path.isAbsolute(outPath)) {
    throw codedDesktopError('OUTPUT_PATH_ABSOLUTE', `output path must be absolute: ${outPath}`);
  }
  const ext = path.extname(outPath).toLowerCase();
  if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') {
    throw codedDesktopError(
      'INVALID_REQUEST',
      `invalid still frame save request: outPath must be a .png or .jpg file: ${outPath}`,
    );
  }
  const tSec = parseValue(
    z.number({ error: () => 'invalid still frame save request: tSec' }).finite().min(0),
    request.tSec,
  );
  return { outPath, tSec };
}

const NLE_MARKER_ITEM_SCHEMA = strictShape(MARKER_ITEM_SHAPE, {
  invalid: 'invalid NLE marker item',
  unknownKey: (key) => `unknown NLE marker item key ${key}`,
});

const SAVE_NLE_MARKERS_SCHEMA = strictShape(
  {
    outPath: z.string().min(1, { error: () => 'invalid NLE marker export request: outPath' }),
    format: z.enum(NLE_MARKER_FORMATS),
    markers: z.array(NLE_MARKER_ITEM_SCHEMA).min(1, { error: () => 'at least one marker is required' }),
  },
  {
    invalid: 'invalid NLE marker export request',
    unknownKey: (key) => `unknown NLE marker export request key ${key}`,
  },
);

export function parseSaveNleMarkersRequest(raw: unknown): SaveNleMarkersRequest {
  const parsed = parseValue(SAVE_NLE_MARKERS_SCHEMA, raw);
  if (!path.isAbsolute(parsed.outPath)) {
    throw codedDesktopError('OUTPUT_PATH_ABSOLUTE', `output path must be absolute: ${parsed.outPath}`);
  }
  const ext = path.extname(parsed.outPath).toLowerCase();
  if (ext !== `.${parsed.format}`) {
    throw codedDesktopError(
      'INVALID_REQUEST',
      `NLE marker path extension (${ext || 'none'}) does not match format ${parsed.format}`,
    );
  }
  return parsed;
}

export function parseNleMarkerFormat(raw: unknown): NleMarkerFormat {
  return parseValue(z.enum(NLE_MARKER_FORMATS), raw);
}

function computeTrackDistanceM(records: readonly TrackRecord[]): number | null {
  let distance = 0;
  let prevLat: number | null = null;
  let prevLon: number | null = null;
  let fixes = 0;
  for (const record of records) {
    if (
      typeof record.lat === 'number' &&
      Number.isFinite(record.lat) &&
      typeof record.lng === 'number' &&
      Number.isFinite(record.lng)
    ) {
      if (prevLat !== null && prevLon !== null) {
        distance += haversineM({ lat: prevLat, lon: prevLon }, { lat: record.lat, lon: record.lng });
      }
      prevLat = record.lat;
      prevLon = record.lng;
      fixes += 1;
    } else {
      prevLat = null;
      prevLon = null;
    }
  }
  return fixes >= 2 ? distance : null;
}

function computeMaxAltitudeM(records: readonly TrackRecord[]): number | null {
  let maxAlt = -Infinity;
  for (const record of records) {
    const alt = record.altRel ?? record.altAbs ?? null;
    if (typeof alt === 'number' && Number.isFinite(alt) && alt > maxAlt) {
      maxAlt = alt;
    }
  }
  return Number.isFinite(maxAlt) ? maxAlt : null;
}

const MAX_ALTITUDE_GAP_SEC = 3;

function frameAltitudes(
  records: readonly TrackRecord[],
  frames: number,
  fps: number,
): (number | null)[] | undefined {
  if (frames <= 0 || fps <= 0) return undefined;
  const samples = records
    .flatMap((record) => {
      const alt = record.altRel ?? record.altAbs ?? null;
      return typeof alt === 'number' && Number.isFinite(alt) && Number.isFinite(record.tSec)
        ? [{ time: record.tSec, altitude: alt }]
        : [];
    })
    .sort((a, b) => a.time - b.time);
  if (samples.length === 0) return undefined;

  let next = 0;
  return Array.from({ length: frames }, (_, frame) => {
    const time = timeAt(frame, fps);
    while (next < samples.length && samples[next].time <= time) next++;
    const before = samples[next - 1];
    const after = samples[next];
    if (!before) return after.time - time <= MAX_ALTITUDE_GAP_SEC ? after.altitude : null;
    if (!after) return time - before.time <= MAX_ALTITUDE_GAP_SEC ? before.altitude : null;
    const span = after.time - before.time;
    if (span <= 0) return before.altitude;
    if (span > MAX_ALTITUDE_GAP_SEC) {
      if (time - before.time <= MAX_ALTITUDE_GAP_SEC) return before.altitude;
      if (after.time - time <= MAX_ALTITUDE_GAP_SEC) return after.altitude;
      return null;
    }
    const fraction = (time - before.time) / span;
    return before.altitude + (after.altitude - before.altitude) * fraction;
  });
}

function isNoGpsTelemetryError(error: unknown): boolean {
  return classifyError(error).code === 'NO_TELEMETRY';
}

export interface PrepareUiSessionDeps extends Partial<PipelineDeps> {
  loadTelemetrySamples?: typeof loadTelemetrySamples;
  readPhotoTelemetry?: typeof readPhotoTelemetry;
}

export type PrepareUiSessionFn = (
  videoPath: string,
  config: RenderConfig,
  log: LogFn,
  onProgress: PrepareProgressFn | undefined,
  deps?: PrepareUiSessionDeps,
) => Promise<PreparedUiSession>;

export interface PreparedUiSession {
  session: UiSession;
  telemetry: TelemetryDocumentInput | null;
  // Fix-faithful records for the track formats; main-side only, never sent
  // over IPC. The .json document keeps reading `telemetry`.
  track: TrackStream | null;
}

type MapFreeSession = Omit<UiSession, 'scene' | 'bbox' | 'trackDistanceM'>;

// No-GPS fallback: the media still opens, just without map, track, or exports.
function withoutMap(base: MapFreeSession): PreparedUiSession {
  return {
    session: { ...base, scene: null, bbox: null, trackDistanceM: null },
    telemetry: null,
    track: null,
  };
}

function photoMedia(
  photoPath: string,
  dimensions: { width: number; height: number } | null,
): MapFreeSession {
  return {
    fileName: path.basename(photoPath),
    filePath: path.resolve(photoPath),
    mediaType: 'photo',
    offline: false,
    video: {
      src: mediaUrlFor(photoPath),
      fps: 1,
      frames: 1,
      width: dimensions?.width ?? 0,
      height: dimensions?.height ?? 0,
    },
    tileBase: TILE_BASE,
    durationSec: 0,
  };
}

function recordingMedia(videoPath: string, probe: VideoProbe): MapFreeSession {
  return {
    fileName: path.basename(videoPath),
    filePath: path.resolve(videoPath),
    offline: false,
    recordingDate: probe.creationTime,
    fpsSpec: probe.fps,
    video: {
      src: mediaUrlFor(videoPath),
      fps: probe.fps.value,
      frames: probe.frames,
      width: probe.width,
      height: probe.height,
    },
    tileBase: TILE_BASE,
    durationSec: frameExactDuration(probe),
  };
}

async function preparePhotoSession(
  photoPath: string,
  config: RenderConfig,
  log: LogFn,
  deps?: PrepareUiSessionDeps,
): Promise<PreparedUiSession> {
  const readPhoto = deps?.readPhotoTelemetry ?? readPhotoTelemetry;
  try {
    const photo = await readPhoto(path.resolve(photoPath));
    const alt = photo.altRel ?? photo.altAbs ?? null;
    if (photo.lat === null || photo.lng === null || !isGpsFix(photo.lat, photo.lng)) {
      log('telemetry: photo has no GPS fixes; opening photo without map');
      return withoutMap({
        ...photoMedia(photoPath, photo.dimensions),
        recordingDate: photo.createdAt ?? undefined,
        ...(alt !== null ? { altitude: [alt] } : {}),
        maxAltitudeM: alt,
      });
    }
    const heading = photo.gimbalYawDeg ?? photo.flightYawDeg ?? 0;
    const bbox = {
      minLat: photo.lat,
      maxLat: photo.lat,
      minLon: photo.lng,
      maxLon: photo.lng,
    };
    const pageOpts = planPageOpts({
      bbox,
      width: config.width,
      height: config.height,
      config,
      frames: {
        lat: [photo.lat],
        lon: [photo.lng],
        alt: [alt],
        speed: [0],
        headingDeg: [heading],
      },
    });
    const scene = buildSceneData(pageOpts, TILE_BASE);
    const trackRecord = photoTrackRecord(photo);
    const cameraView = reviewCamera([trackRecord], scene.lat, scene.lon, 1, 1);
    return {
      session: {
        ...photoMedia(photoPath, photo.dimensions),
        recordingDate: photo.createdAt ?? undefined,
        scene,
        altitude: [alt],
        ...(cameraView ? { cameraView } : {}),
        trackDistanceM: null,
        maxAltitudeM: alt,
        bbox,
      },
      telemetry: null,
      track: { records: [trackRecord], fpsValue: 1, frameCount: 1 },
    };
  } catch (error) {
    if (!isNoGpsTelemetryError(error)) throw error;
    log('telemetry: photo has no GPS fixes; opening photo without map');
    return withoutMap({ ...photoMedia(photoPath, null), maxAltitudeM: null });
  }
}

export const prepareUiSession: PrepareUiSessionFn = async (
  videoPath,
  config,
  log,
  onProgress,
  deps,
) => {
  if (isPhoto(videoPath)) {
    return preparePhotoSession(videoPath, config, log, deps);
  }
  let capturedProbe: VideoProbe | null = null;
  let capturedSamples: SourceSamples | null = null;
  const baseProbeVideo = deps?.probeVideo ?? probeVideo;
  const loadSamples = deps?.loadTelemetrySamples ?? loadTelemetrySamples;
  const customLoadTelemetry = deps?.loadTelemetrySamples ? undefined : deps?.loadTelemetry;

  try {
    const prep = await prepareSession(videoPath, config, log, {
      onProgress,
      deps: {
        ...deps,
        probeVideo: async (tools, file, logger) => {
          capturedProbe = await baseProbeVideo(tools, file, logger);
          return capturedProbe;
        },
        loadTelemetry:
          customLoadTelemetry ??
          (async (file, spec) => {
            capturedSamples = await loadSamples(
              spec.tools,
              file,
              spec.durationSec,
              spec.camMeta,
            );
            if (!capturedSamples) {
              throw codedError(`${ERR_NO_TELEMETRY}no CAM meta (DVTM) stream and no .SRT sidecar`, {
                code: 'NO_TELEMETRY',
              });
            }
            const telemetry = computeTelemetryIfFixed(capturedSamples, {
              frames: spec.frames,
              fpsValue: spec.fpsValue,
            });
            if (!telemetry) {
              throw codedError(`${ERR_NO_TELEMETRY}no GPS fix pairs`, {
                code: 'NO_TELEMETRY',
              });
            }
            return {
              telemetry,
              frameValues: capturedSamples.frameValues,
              trackValues: capturedSamples.trackValues,
              protoFile: capturedSamples.protoFile,
              gimbalDevice: capturedSamples.gimbalDevice,
            };
          }),
      },
    });
    const scene = buildSceneData(recordingPageOpts(prep, config), TILE_BASE);
    const cameraView = reviewCamera(
      prep.trackValues,
      scene.lat,
      scene.lon,
      prep.probe.frames,
      prep.probe.fps.value,
    );
    return {
      session: {
        ...recordingMedia(videoPath, prep.probe),
        scene,
        replayAltitude: replayAltitude(prep.trackValues, prep.probe.frames, prep.probe.fps.value),
        ...(cameraView ? { cameraView } : {}),
        shots: segmentFlightShots(prep.trackValues),
        trackDistanceM: computeTrackDistanceM(prep.trackValues),
        maxAltitudeM: computeMaxAltitudeM(prep.trackValues),
        bbox: prep.tel.bbox,
      },
      telemetry: telemetryExportInput(prep),
      track: trackExportStream(prep),
    };
  } catch (error) {
    const probe = capturedProbe as VideoProbe | null;
    const samples = capturedSamples as SourceSamples | null;
    if (!probe || !isNoGpsTelemetryError(error)) throw error;
    const altitude = samples
      ? frameAltitudes(samples.trackValues, probe.frames, probe.fps.value)
      : undefined;
    log('telemetry: no GPS fixes; opening recording without map');
    return withoutMap({
      ...recordingMedia(videoPath, probe),
      ...(altitude ? { altitude } : {}),
      maxAltitudeM: samples ? computeMaxAltitudeM(samples.trackValues) : null,
    });
  }
};

export interface SessionIo {
  isFile(filePath: string): boolean;
  writeTrack(file: string, input: TrackExportInput): void;
  writePhotoTrack?: (file: string, waypoint: TrackWaypoint) => void;
  writeTextFile?: (file: string, content: string) => void;
}

export function photoWaypointOf(session: UiSession, track: TrackStream): TrackWaypoint | null {
  const record = track.records.find(
    (entry) =>
      typeof entry.lat === 'number' &&
      Number.isFinite(entry.lat) &&
      typeof entry.lng === 'number' &&
      Number.isFinite(entry.lng),
  );
  if (!record || record.lat === null || record.lat === undefined || record.lng === null || record.lng === undefined) {
    return null;
  }
  return {
    lat: record.lat,
    lon: record.lng,
    altM: record.altAbs ?? null,
    altRelM: record.altRel ?? null,
    time: session.recordingDate ?? null,
    name: session.fileName,
    gimbalYawDeg: record.gimbalYawDeg ?? record.yawDeg ?? null,
    gimbalPitchDeg: record.gimbalPitchDeg ?? null,
  };
}

export function serializePhotoTrack(
  format: Exclude<ReturnType<typeof trackFormatOf>, 'json'>,
  waypoint: TrackWaypoint,
): string | Buffer {
  switch (format) {
    case 'gpx':
      return serializeGpxTracks([], [waypoint]);
    case 'geojson':
      return serializeGeoJsonTracks([], [waypoint]);
    case 'kml':
      return serializeKmlTracks([], [waypoint]);
    case 'kmz':
      return kmzBytes(serializeKmlTracks([], [waypoint]));
  }
}

export function writePhotoTrackFile(file: string, waypoint: TrackWaypoint): void {
  const format = trackFormatOf(file);
  if (format === 'json') {
    throw codedDesktopError(
      'PHOTO_TELEMETRY_JSON_UNSUPPORTED',
      'telemetry JSON export is not supported for photos; choose .gpx, .geojson, .kml, or .kmz',
    );
  }
  const bytes = serializePhotoTrack(format, waypoint);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

export interface AppSessionOptions {
  config: RenderConfig;
  pickFile: () => Promise<string | null>;
  io: SessionIo;
  prepare?: PrepareUiSessionFn;
  loadOfflineSession?: (videoPath: string, config: RenderConfig) => PreparedUiSession | null;
  extractStillFrame?: (videoPath: string, outPath: string, tSec: number) => Promise<void>;
  log?: (msg: string) => void;
  onPreparing?: (videoPath: string) => void;
  onPrepareProgress?: PrepareProgressFn;
  readSharpness?: (videoPath: string) => UiSession['sharpness'];
}

export interface OpenFileRequest extends PickRequest {
  offlineOnly?: boolean;
}

export interface AppSession {
  pick(request: PickRequest): Promise<PickResult>;
  openFile(filePath: string, request: OpenFileRequest): Promise<PickResult>;
  previewFile?(filePath: string, request: PickRequest): Promise<UiSession>;
  getSession(): UiSession | null;
  videoPath(): string | null;
  saveTrack(file: string): void;
  saveStillFrame?(outPath: string, tSec: number): Promise<void>;
  saveNleMarkers?(request: SaveNleMarkersRequest): void;
  updateSharpness?(clipPath: string, samples: UiSession['sharpness']): void;
}

export function isOpenableMedia(filePath: string): boolean {
  return isRecordingName(filePath) || isPhoto(filePath);
}

function isReadableVideo(filePath: string, isFile: (path: string) => boolean): boolean {
  return isOpenableMedia(filePath) && isFile(filePath);
}

export function createAppSession(options: AppSessionOptions): AppSession {
  const { config, pickFile, io } = options;
  const prepare = options.prepare ?? prepareUiSession;
  const log = options.log ?? ((): void => {});
  const onPreparing = options.onPreparing ?? ((): void => {});
  const onPrepareProgress = options.onPrepareProgress ?? ((): void => {});
  let prepared: PreparedUiSession | null = null;
  let videoPath: string | null = null;
  let picking = false;

  async function loadResolvedVideo(targetPath: string, request: OpenFileRequest): Promise<PickResult> {
    const resolved = path.resolve(targetPath);
    if (request.offlineOnly || !isReadableVideo(resolved, io.isFile)) {
      const offlinePrepared = options.loadOfflineSession?.(resolved, {
        ...config,
        ...request?.settings,
      });
      if (offlinePrepared) {
        prepared = offlinePrepared;
        videoPath = resolved;
        log(`loaded offline metadata: ${resolved}`);
        return { ok: true };
      }
      log(`rejected: ${resolved}`);
      return {
        ok: false,
        code: 'NOT_READABLE_MP4',
        detail: `not a readable .mp4 file: ${resolved}`,
        params: { name: path.basename(resolved) },
      };
    }
    onPreparing(resolved);
    const next = await prepare(resolved, { ...config, ...request.settings }, log, onPrepareProgress);
    let sharpness: UiSession['sharpness'];
    try {
      sharpness = options.readSharpness?.(resolved);
    } catch (error) {
      log(`could not load stored sharpness: ${errorMessage(error)}`);
    }
    prepared = sharpness === undefined
      ? next
      : { ...next, session: { ...next.session, sharpness } };
    videoPath = resolved;
    log(`loaded: ${resolved}`);
    return { ok: true };
  }

  async function runExclusive(work: () => Promise<PickResult>): Promise<PickResult> {
    if (picking) {
      return { ok: false, code: 'PICK_IN_PROGRESS', detail: 'a pick is already in progress' };
    }
    picking = true;
    try {
      return await work();
    } catch (e) {
      const failure = classifyError(e);
      log(`error: ${failure.detail ?? failure.code}`);
      return { ok: false, ...failure };
    } finally {
      picking = false;
    }
  }

  return {
    pick(request: PickRequest): Promise<PickResult> {
      return runExclusive(async () => {
        const picked = await pickFile();
        if (picked === null) return { ok: false, canceled: true };
        return loadResolvedVideo(picked, request);
      });
    },
    openFile(filePath: string, request: OpenFileRequest): Promise<PickResult> {
      return runExclusive(() => loadResolvedVideo(filePath, request));
    },
    async previewFile(filePath: string, request: PickRequest): Promise<UiSession> {
      const resolved = path.resolve(filePath);
      if (!isReadableVideo(resolved, io.isFile)) {
        throw codedDesktopError(
          'NOT_READABLE_MP4',
          `not a readable .mp4 file: ${resolved}`,
          { name: path.basename(resolved) },
        );
      }
      const next = await prepare(resolved, { ...config, ...request.settings }, log, undefined);
      return next.session;
    },
    getSession: () => prepared?.session ?? null,
    videoPath: () => videoPath,
    saveTrack(file: string): void {
      if (!prepared) throw codedDesktopError('NO_RECORDING', 'no recording loaded');
      if (!prepared.track) {
        throw codedDesktopError(
          'NO_TELEMETRY',
          `${ERR_NO_TELEMETRY}recording has no GPS flight data`,
        );
      }
      const format = trackFormatOf(file);
      if (format === 'json') {
        if (!prepared.telemetry) {
          throw codedDesktopError(
            'PHOTO_TELEMETRY_JSON_UNSUPPORTED',
            'telemetry JSON export is not supported for photos; choose .gpx, .geojson, .kml, or .kmz',
          );
        }
        io.writeTrack(file, { document: prepared.telemetry, track: prepared.track });
        return;
      }
      if (prepared.telemetry) {
        io.writeTrack(file, { document: prepared.telemetry, track: prepared.track });
        return;
      }
      const waypoint = photoWaypointOf(prepared.session, prepared.track);
      if (!waypoint) {
        throw codedDesktopError(
          'NO_TELEMETRY',
          `${ERR_NO_TELEMETRY}recording has no GPS flight data`,
        );
      }
      const writePhoto = io.writePhotoTrack ?? writePhotoTrackFile;
      writePhoto(file, waypoint);
    },
    async saveStillFrame(outPath: string, tSec: number): Promise<void> {
      if (!prepared || !videoPath) throw codedDesktopError('NO_RECORDING', 'no recording loaded');
      if (prepared.session.offline) {
        throw codedDesktopError(
          'ARCHIVE_CLIP_OFFLINE',
          `recording is offline or missing: ${videoPath}`,
          { name: path.basename(videoPath), path: videoPath },
        );
      }
      if (!options.extractStillFrame) {
        throw new Error('still frame extraction is not configured');
      }
      const clampedSec = Math.max(0, Math.min(prepared.session.durationSec, tSec));
      await options.extractStillFrame(videoPath, outPath, clampedSec);
    },
    saveNleMarkers(request: SaveNleMarkersRequest): void {
      if (!prepared) throw codedDesktopError('NO_RECORDING', 'no recording loaded');
      const current = prepared.session;
      const fps = current.fpsSpec ?? {
        num: Math.max(1, Math.round(current.video.fps || 30)),
        den: 1,
        value: current.video.fps > 0 ? current.video.fps : 30,
        str: String(current.video.fps > 0 ? current.video.fps : 30),
      };
      const durationSec = current.durationSec > 0 ? current.durationSec : 1;
      const ranges: MarkerRange[] = request.markers.map((marker) => {
        const startSec = Math.max(0, Math.min(durationSec, marker.startSec));
        const endSec = Math.max(startSec, Math.min(durationSec, marker.endSec));
        return {
          clipPath: current.filePath,
          clipName: current.fileName,
          fps,
          durationSec,
          startSec,
          endSec,
          label: marker.label,
          ...(marker.note !== undefined ? { note: marker.note } : {}),
          ...(marker.color !== undefined ? { color: marker.color } : {}),
        };
      });
      const content =
        request.format === 'csv'
          ? serializeDaVinciResolveCsv(ranges)
          : serializeFcpxmlMarkers(ranges);
      const writeText =
        io.writeTextFile ??
        ((file: string, text: string) => {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, text, 'utf8');
        });
      writeText(request.outPath, content);
    },
    updateSharpness(clipPath: string, samples: UiSession['sharpness']): void {
      if (!prepared || !videoPath) return;
      if (path.resolve(clipPath) !== path.resolve(videoPath)) return;
      prepared = {
        ...prepared,
        session: {
          ...prepared.session,
          sharpness: samples,
        },
      };
    },
  };
}
