import path from 'node:path';

import { z } from 'zod';

import { TILE_BASE, mediaUrlFor } from '#shared/appurls.js';
import type { RenderConfig } from 'drone-path-engine/config';
import { parseAppearanceSettings } from 'drone-path-engine/config';
import { asRecord, parseValue, strictShape } from 'drone-path-core/validation';
import { ERR_NO_TELEMETRY, codedError } from 'drone-path-core/errors';
import { classifyError, codedDesktopError } from '#shared/errors.js';
import type {
  OpenArchiveClipRequest,
  PageVideo,
  PickRequest,
  PickResult,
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
import { isRecordingName } from 'drone-path-engine/recordings';
import { replayAltitude } from './replayaltitude.js';
import { reviewCamera } from './reviewcamera.js';
import { buildSceneData } from 'drone-path-engine/render-page';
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
import type { TrackExportInput } from 'drone-path-core/track-write';
import type { TrackRecord, TrackStream } from 'drone-path-core/track';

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
  if (classifyError(error).code === 'NO_TELEMETRY') return true;
  const message = error instanceof Error ? error.message : '';
  return /^telemetry has fewer than \d+ GPS fixes$/.test(message);
}

export interface PrepareUiSessionDeps extends Partial<PipelineDeps> {
  loadTelemetrySamples?: typeof loadTelemetrySamples;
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

export const prepareUiSession: PrepareUiSessionFn = async (
  videoPath,
  config,
  log,
  onProgress,
  deps,
) => {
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
        fileName: path.basename(videoPath),
        filePath: path.resolve(videoPath),
        recordingDate: prep.probe.creationTime,
        scene,
        replayAltitude: replayAltitude(prep.trackValues, prep.probe.frames, prep.probe.fps.value),
        ...(cameraView ? { cameraView } : {}),
        shots: segmentFlightShots(prep.trackValues),
        video: {
          src: mediaUrlFor(videoPath),
          fps: prep.probe.fps.value,
          frames: prep.probe.frames,
          width: prep.probe.width,
          height: prep.probe.height,
        },
        tileBase: TILE_BASE,
        bbox: prep.tel.bbox,
        durationSec: frameExactDuration(prep.probe),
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
    return {
      session: {
        fileName: path.basename(videoPath),
        filePath: path.resolve(videoPath),
        recordingDate: probe.creationTime,
        scene: null,
        ...(altitude ? { altitude } : {}),
        video: {
          src: mediaUrlFor(videoPath),
          fps: probe.fps.value,
          frames: probe.frames,
          width: probe.width,
          height: probe.height,
        },
        tileBase: TILE_BASE,
        bbox: null,
        durationSec: frameExactDuration(probe),
      },
      telemetry: null,
      track: null,
    };
  }
};

export interface SessionIo {
  isFile(filePath: string): boolean;
  writeTrack(file: string, input: TrackExportInput): void;
}

export interface AppSessionOptions {
  config: RenderConfig;
  pickFile: () => Promise<string | null>;
  io: SessionIo;
  prepare?: PrepareUiSessionFn;
  log?: (msg: string) => void;
  onPreparing?: (videoPath: string) => void;
  onPrepareProgress?: PrepareProgressFn;
  readSharpness?: (videoPath: string) => UiSession['sharpness'];
}

export interface AppSession {
  pick(request: PickRequest): Promise<PickResult>;
  openFile(filePath: string, request: PickRequest): Promise<PickResult>;
  previewFile?(filePath: string, request: PickRequest): Promise<UiSession>;
  getSession(): UiSession | null;
  videoPath(): string | null;
  saveTrack(file: string): void;
}

function isReadableVideo(filePath: string, isFile: (path: string) => boolean): boolean {
  return isRecordingName(filePath) && isFile(filePath);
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

  async function loadResolvedVideo(targetPath: string, request: PickRequest): Promise<PickResult> {
    const resolved = path.resolve(targetPath);
    if (!isReadableVideo(resolved, io.isFile)) {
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
      log(`could not load stored sharpness: ${String(error)}`);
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
    openFile(filePath: string, request: PickRequest): Promise<PickResult> {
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
      if (!prepared.telemetry || !prepared.track) {
        throw codedDesktopError(
          'NO_TELEMETRY',
          `${ERR_NO_TELEMETRY}recording has no GPS flight data`,
        );
      }
      io.writeTrack(file, { document: prepared.telemetry, track: prepared.track });
    },
  };
}
