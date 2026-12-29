import fs from 'node:fs';
import path from 'node:path';

import { ERR_OUTPUT_VERIFICATION, codedError, errorMessage } from 'drone-path-core/errors';
import { renderCanceledError } from './render-cancellation.js';
import type { Bbox } from 'drone-path-core/geo';
import { probeVideo } from 'drone-path-core/ffmpeg';
import { outputMatchesSource, verifyOutput } from './ffmpeg-output.js';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { VideoProbe } from 'drone-path-core/ffmpeg';
import type { GimbalDeviceConstants } from 'drone-path-core/cammeta-decode';
import { videoBaseName } from './recordings.js';
import { pathKey, uniquePath } from './paths.js';
import { loadTelemetry } from 'drone-path-core/telemetry';
import type { FrameChannels, Telemetry } from 'drone-path-core/telemetry-math';
import type { TelemetryDocumentInput, TelemetryFrameInput } from 'drone-path-core/telemetry-json';
import { writeTrackFile } from 'drone-path-core/track-write';
import type { TrackRecord, TrackStream } from 'drone-path-core/track';
import { prefetchTiles } from './tiles.js';
import type { PrefetchStats } from './tiles.js';
import {
  INITIAL_PREPARE_PROGRESS,
  PREPARE_STAGE_ORDER,
  planView,
} from './plan.js';
import type { OverviewPlan, PrepareProgress, PrepareStage } from './plan.js';
import { buildSceneData, planPageOpts } from './render-page.js';
import type { RenderPageOpts } from './render-page.js';
import { renderVideo } from './render.js';
import type { CaptureProgress } from './render.js';
import type { HudLayout, RenderConfig } from './config.js';
import { effectiveZoomOut, hasAltitude, resolveHudLayout } from './config.js';
import {
  fixCountLabel,
  noLockCountLabel,
  telemetrySummary,
  trackDistanceLabel,
} from 'drone-path-core/telemetry-summary';
import type { TelemetrySummary } from 'drone-path-core/telemetry-summary';
import type { LogFn } from './logging.js';

export { INITIAL_PREPARE_PROGRESS };
export type { PrepareProgress, PrepareStage };

export type PrepareProgressFn = (progress: PrepareProgress) => void;

export interface RecordingSummary
  extends Partial<
      Pick<
        TelemetrySummary,
        'source' | 'method' | 'headingMode' | 'noLock' | 'trackDistanceM'
      >
    >,
    Partial<
      Pick<RenderConfig, 'width' | 'height' | 'style' | 'view' | 'zoom' | 'zoomOut'>
    > {
  video: string;
  out: string;
  status: 'ok' | 'skipped' | 'error';
  // The --json wire key is frozen as 'fixes', so only its type derives from
  // TelemetrySummary (see the field-by-field mapping in buildOkSummary).
  fixes?: TelemetrySummary['fixCount'];
  introFrames?: number;
  outroFrames?: number;
  hud?: HudLayout;
  frames?: number;
  fps?: string;
  bbox?: Bbox;
  zoomFixed?: boolean;
  tilesDownloaded?: number;
  verified?: boolean;
  elapsedSec: number;
  error?: string;
}

interface BatchResult {
  ok: number;
  skipped: number;
  failed: number;
}

export function outputPathFor(videoPath: string, config: RenderConfig): string {
  const base = videoBaseName(videoPath);
  const name = `${base}${config.outSuffix}.mp4`;
  return config.outDir
    ? path.join(config.outDir, name)
    : path.join(path.dirname(videoPath), name);
}

interface PlannedOutput {
  out: string;
  plain: string;
}

export function planOutputs(videos: string[], config: RenderConfig): PlannedOutput[] {
  const used = new Set<string>();
  return videos.map((video) => {
    const plain = outputPathFor(video, config);
    const key = pathKey(plain);
    if (!used.has(key)) {
      used.add(key);
      return { out: plain, plain };
    }
    const ext = path.extname(plain);
    const stem = path.basename(plain, ext);
    const out = uniquePath(path.dirname(plain), stem, ext, (candidate) =>
      used.has(pathKey(candidate)),
    );
    used.add(pathKey(out));
    return { out, plain };
  });
}

function resolveHud(config: RenderConfig, tel: Telemetry, log: LogFn): HudLayout {
  const hud = resolveHudLayout(config.hud, hasAltitude(tel.frames.map((f) => f.alt)));
  if (config.hud.alt && !hud.alt) {
    log('hud: altitude unavailable in this telemetry source (chip disabled)');
  }
  return hud;
}

export function frameChannelsOf(tel: Telemetry): FrameChannels {
  const lat: number[] = [];
  const lon: number[] = [];
  tel.frames.forEach((frame, i) => {
    if (frame.fix === null) {
      throw new Error(`telemetry frame ${i} has no GPS position`);
    }
    lat.push(frame.fix.lat);
    lon.push(frame.fix.lon);
  });
  return {
    lat,
    lon,
    alt: tel.frames.map((f) => f.alt),
    speed: tel.frames.map((f) => f.speed),
    headingDeg: tel.frames.map((f) => f.headingDeg),
  };
}

function describeView(
  config: RenderConfig,
  overview: OverviewPlan,
  tilesLabel: string,
): string {
  const zoomNote = config.zoom
    ? ' (fixed)'
    : config.zoomOut
      ? ` (-${config.zoomOut})`
      : '';
  return (
    `view: ${config.view} at zoom ${overview.zoom}${zoomNote}, ` +
    `${overview.tiles.length} tiles (${tilesLabel})`
  );
}

function mtimeOf(outPath: string): number | null {
  try {
    return fs.statSync(outPath).mtimeMs;
  } catch {
    return null;
  }
}

function removePartialOutput(
  outPath: string,
  mtimeBefore: number | null,
  log: LogFn,
): void {
  const mtimeNow = mtimeOf(outPath);
  if (mtimeNow !== null && (mtimeBefore === null || mtimeNow !== mtimeBefore)) {
    try {
      // Retry brief Windows file-lock release delays after killing ffmpeg.
      fs.rmSync(outPath, { force: true, maxRetries: 5, retryDelay: 50 });
      log(`removed partial output: ${outPath}`);
    } catch (e) {
      log(`warning: could not remove partial output ${outPath}: ${errorMessage(e)}`);
    }
  }
}

async function renderWithOutputCleanup(
  outPath: string,
  log: LogFn,
  render: () => Promise<void>,
): Promise<void> {
  const mtimeBefore = mtimeOf(outPath);
  try {
    await render();
  } catch (e) {
    removePartialOutput(outPath, mtimeBefore, log);
    throw e;
  }
}

// resolveDeps supplies cacheDir separately. The export job test checks that
// callers omit it from the tile-warming options.
export type TileWarmFn = (
  options: Omit<Parameters<typeof prefetchTiles>[0], 'cacheDir'>,
) => ReturnType<typeof prefetchTiles>;

export interface PipelineDeps {
  probeVideo: typeof probeVideo;
  loadTelemetry: typeof loadTelemetry;
  prefetchTiles: TileWarmFn;
  renderVideo: typeof renderVideo;
  verifyOutput: typeof verifyOutput;
  outputMatchesSource: typeof outputMatchesSource;
}

const realDeps: Omit<PipelineDeps, 'prefetchTiles'> = {
  probeVideo,
  loadTelemetry,
  renderVideo,
  verifyOutput,
  outputMatchesSource,
};

function resolveDeps(
  overrides: Partial<PipelineDeps> | undefined,
  tileCache: string,
): PipelineDeps {
  return {
    probeVideo: overrides?.probeVideo ?? realDeps.probeVideo,
    loadTelemetry: overrides?.loadTelemetry ?? realDeps.loadTelemetry,
    prefetchTiles:
      overrides?.prefetchTiles ??
      ((options) => prefetchTiles({ ...options, cacheDir: tileCache })),
    renderVideo: overrides?.renderVideo ?? realDeps.renderVideo,
    verifyOutput: overrides?.verifyOutput ?? realDeps.verifyOutput,
    outputMatchesSource: overrides?.outputMatchesSource ?? realDeps.outputMatchesSource,
  };
}

interface PipelineOptions {
  deps?: Partial<PipelineDeps>;
  tools?: FfmpegToolPaths;
  signal?: AbortSignal;
  onProgress?: PrepareProgressFn;
  onCapture?: (progress: CaptureProgress) => void;
}

interface PreparedRecording {
  width: number;
  height: number;
  probe: VideoProbe;
  tel: Telemetry;
  frameValues: TelemetryFrameInput[];
  trackValues: TrackRecord[];
  protoFile: string | null;
  gimbalDevice: GimbalDeviceConstants | null;
  hud: HudLayout;
  overview: OverviewPlan;
  frames: FrameChannels;
}

type PrepareReporter = (stage: PrepareStage) => void;

function createPrepareReporter(
  onProgress: PrepareProgressFn = () => {},
): PrepareReporter {
  return (stage) =>
    onProgress({
      stage,
      done: PREPARE_STAGE_ORDER.indexOf(stage),
      total: PREPARE_STAGE_ORDER.length,
    });
}

interface PrepareStageEnv {
  videoPath: string;
  config: RenderConfig;
  log: LogFn;
  deps: PipelineDeps;
  tools: FfmpegToolPaths;
  report: PrepareReporter;
}

async function probeStage(
  env: PrepareStageEnv,
): Promise<VideoProbe> {
  const { videoPath, log, deps, tools, report } = env;
  report('probe');
  const probe = await deps.probeVideo(tools, videoPath, log);
  log(
    `source: ${path.basename(videoPath)}  ${probe.width}x${probe.height} @ ${probe.fps.str} fps, ${probe.frames} frames`,
  );
  return probe;
}

async function telemetryStage(
  env: PrepareStageEnv,
  probe: VideoProbe,
): Promise<{
  tel: Telemetry;
  frameValues: TelemetryFrameInput[];
  trackValues: TrackRecord[];
  protoFile: string | null;
  gimbalDevice: GimbalDeviceConstants | null;
  hud: HudLayout;
}> {
  const { videoPath, config, log, deps, tools, report } = env;
  report('telemetry');
  const loaded = await deps.loadTelemetry(videoPath, {
    frames: probe.frames,
    fpsValue: probe.fps.value,
    durationSec: probe.durationSec,
    camMeta: probe.camMeta,
    tools,
  });
  const tel = loaded.telemetry;
  const summary = telemetrySummary(tel);
  log(
    `telemetry: ${summary.source} (${summary.method}), ${fixCountLabel(summary.fixCount)}, ` +
      `heading=${summary.headingMode}, track ${trackDistanceLabel(summary.trackDistanceM)}` +
      (summary.noLock ? `, ${noLockCountLabel(summary.noLock)}` : ''),
  );
  const hud = resolveHud(config, tel, log);
  return {
    tel,
    frameValues: loaded.frameValues,
    trackValues: loaded.trackValues,
    protoFile: loaded.protoFile,
    gimbalDevice: loaded.gimbalDevice,
    hud,
  };
}

async function viewPlanStage(
  env: PrepareStageEnv,
  tel: Telemetry,
  frames: FrameChannels,
): Promise<OverviewPlan> {
  const { config, log, report } = env;
  report('plan');
  const overview = planView(tel.bbox, config.width, config.height, config, frames);
  log(describeView(config, overview, config.style));
  return overview;
}

async function tileWarmStage(
  deps: PipelineDeps,
  config: RenderConfig,
  overview: OverviewPlan,
  log: LogFn,
  signal?: AbortSignal,
): Promise<PrefetchStats> {
  if (signal?.aborted) throw renderCanceledError();
  let tileStats: PrefetchStats;
  try {
    tileStats = await deps.prefetchTiles({
      style: config.style,
      tiles: overview.tiles,
      log,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw renderCanceledError(err);
    throw err;
  }
  if (signal?.aborted) throw renderCanceledError();
  if (tileStats.downloaded) {
    log(`tiles: ${tileStats.downloaded} downloaded, ${tileStats.failed} placeholders`);
  }
  return tileStats;
}

async function prepareWithEnv(env: PrepareStageEnv): Promise<PreparedRecording> {
  const { width, height } = env.config;

  const probe = await probeStage(env);
  const { tel, frameValues, trackValues, protoFile, gimbalDevice, hud } = await telemetryStage(
    env,
    probe,
  );
  const frames = frameChannelsOf(tel);
  const overview = await viewPlanStage(env, tel, frames);

  return {
    width,
    height,
    probe,
    tel,
    frameValues,
    trackValues,
    protoFile,
    gimbalDevice,
    hud,
    overview,
    frames,
  };
}

export async function prepareSession(
  videoPath: string,
  config: RenderConfig,
  log: LogFn,
  options: PipelineOptions = {},
): Promise<PreparedRecording> {
  return prepareWithEnv({
    videoPath,
    config,
    log,
    deps: resolveDeps(options.deps, config.tileCache),
    tools: options.tools ?? resolveFfmpegTools(config),
    report: createPrepareReporter(options.onProgress),
  });
}

const SPEED_READOUT_HZ = 5;

function speedReadoutFrames(speed: FrameChannels['speed'], fps: number): FrameChannels['speed'] {
  let interval = -1;
  let readout: number | null = null;
  // Anchor updates to video time so seeks, playback and export agree at every frame.
  return speed.map((value, frame) => {
    const nextInterval = Math.floor(frame * SPEED_READOUT_HZ / fps);
    if (nextInterval !== interval) {
      interval = nextInterval;
      readout = value;
    }
    return readout;
  });
}

export function recordingPageOpts(
  prep: PreparedRecording,
  config: RenderConfig,
): RenderPageOpts {
  return planPageOpts({
    bbox: prep.tel.bbox,
    width: prep.width,
    height: prep.height,
    config,
    frames: { ...prep.frames, speed: speedReadoutFrames(prep.frames.speed, prep.probe.fps.value) },
    planned: {
      overview: prep.overview,
      hud: prep.hud,
    },
  });
}

interface RunContext extends PreparedRecording {
  videoPath: string;
  outPath: string;
  config: RenderConfig;
  log: LogFn;
  tileStats: PrefetchStats;
}

interface RunStageEnv {
  ctx: RunContext;
  deps: PipelineDeps;
  tools: FfmpegToolPaths;
  options: PipelineOptions;
}

function buildOkSummary(ctx: RunContext, elapsedSec: number): RecordingSummary {
  const { config, probe, tel, hud, overview, tileStats } = ctx;
  const telemetry = telemetrySummary(tel);
  return {
    video: ctx.videoPath,
    out: ctx.outPath,
    status: 'ok',
    width: ctx.width,
    height: ctx.height,
    style: config.style,
    view: config.view,
    introFrames: 0,
    outroFrames: 0,
    hud,
    // Map telemetry fields explicitly so renaming a TelemetrySummary field preserves its --json key.
    source: telemetry.source,
    method: telemetry.method,
    headingMode: telemetry.headingMode,
    fixes: telemetry.fixCount,
    noLock: telemetry.noLock,
    trackDistanceM: telemetry.trackDistanceM,
    frames: probe.frames,
    fps: probe.fps.str,
    bbox: tel.bbox,
    zoom: overview.zoom,
    zoomFixed: config.zoom > 0,
    zoomOut: effectiveZoomOut(config),
    tilesDownloaded: tileStats.downloaded,
    verified: true,
    elapsedSec,
  };
}

async function verifyRenderedOutput(env: RunStageEnv): Promise<void> {
  const { ctx, deps, tools } = env;
  const verify = await deps.verifyOutput(tools, ctx.outPath, ctx.probe.frames, ctx.probe.fps.value);
  if (!verify.ok) {
    throw codedError(
      `${ERR_OUTPUT_VERIFICATION}got ${verify.frames} frames @ ${verify.fps ?? 'unknown'}, ` +
        `expected ${ctx.probe.frames} @ ${ctx.probe.fps.str}`,
      {
        code: 'OUTPUT_VERIFICATION',
        params: {
          frames: verify.frames,
          fps: verify.fps ?? 'unknown',
          expectedFrames: ctx.probe.frames,
          expectedFps: ctx.probe.fps.str,
        },
      },
    );
  }
  ctx.log('verified: frame count and frame rate match the source');
}

async function renderToOutput(env: RunStageEnv): Promise<void> {
  const { ctx, deps, tools, options } = env;
  const sceneData = buildSceneData(recordingPageOpts(ctx, ctx.config), '');
  fs.mkdirSync(path.dirname(ctx.outPath), { recursive: true });
  await renderWithOutputCleanup(ctx.outPath, ctx.log, async () => {
    await deps.renderVideo({
      sceneData,
      codec: ctx.config.codec,
      quality: ctx.config.quality,
      preset: ctx.config.preset,
      tileCache: ctx.config.tileCache,
      tools,
      frames: ctx.probe.frames,
      fpsStr: ctx.probe.fps.str,
      workers: ctx.config.workers,
      outPath: ctx.outPath,
      signal: options.signal,
      log: ctx.log,
      onCapture: options.onCapture,
    });
    await verifyRenderedOutput(env);
  });
}

export function telemetryExportInput(prep: PreparedRecording): TelemetryDocumentInput {
  return {
    source: prep.tel.source,
    headingMode: prep.tel.headingMode,
    frameCount: prep.probe.frames,
    protoFile: prep.protoFile,
    gimbalDevice: prep.gimbalDevice,
    frames: prep.frameValues,
    headingDeg: prep.tel.frames.map((frame) => frame.headingDeg),
  };
}

// The track formats read the fix-faithful records (which carry positions and
// source times for every telemetry source); the .json document keeps its own
// record stream.
export function trackExportStream(prep: PreparedRecording): TrackStream {
  return {
    records: prep.trackValues,
    fpsValue: prep.probe.fps.value,
    frameCount: prep.probe.frames,
  };
}

function writeTrackExport(
  file: string,
  prep: PreparedRecording,
  log: LogFn,
): void {
  writeTrackFile(file, { document: telemetryExportInput(prep), track: trackExportStream(prep) });
  log(`track: wrote ${file}`);
}

export async function processRecording(
  videoPath: string,
  config: RenderConfig,
  log: LogFn,
  outPath: string = outputPathFor(videoPath, config),
  options: PipelineOptions = {},
): Promise<RecordingSummary> {
  const t0 = Date.now();
  const deps = resolveDeps(options.deps, config.tileCache);
  const tools = options.tools ?? resolveFfmpegTools(config);
  if (options.signal?.aborted) throw renderCanceledError();

  const prep = await prepareWithEnv({
    videoPath,
    config,
    log,
    deps,
    tools,
    report: createPrepareReporter(options.onProgress),
  });

  if (options.signal?.aborted) throw renderCanceledError();

  if (config.trackOut) {
    writeTrackExport(config.trackOut, prep, log);
  }

  const tileStats = await tileWarmStage(deps, config, prep.overview, log, options.signal);
  const ctx: RunContext = {
    ...prep,
    videoPath,
    outPath,
    config,
    log,
    tileStats,
  };
  await renderToOutput({ ctx, deps, tools, options });
  return buildOkSummary(ctx, Math.round((Date.now() - t0) / 1000));
}

const SKIP_CHECK_CONCURRENCY = 4;
const FATAL_SPAWN_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR', 'ENOEXEC']);

type SkipCheckOutcome =
  | { status: 'checked'; skip: boolean }
  | { status: 'error'; error: unknown }
  | { status: 'unsettled' };

interface SkipCheckBatch {
  outcomes: SkipCheckOutcome[];
  fatalError: unknown;
  hasFatalError: boolean;
}

function hasCodeProp(value: unknown): value is { code?: unknown } {
  return typeof value === 'object' && value !== null && 'code' in value;
}

// Spawn failures (ENOENT, EACCES, non-numeric cause codes) affect every clip,
// whereas numeric exit codes or generic errors only reject a single recording.
function isFatalSkipError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current !== null && current !== undefined; depth++) {
    if (hasCodeProp(current)) {
      const { code } = current;
      if (typeof code === 'string' && FATAL_SPAWN_CODES.has(code)) return true;
      if (depth === 0 && code === null) return true;
      if (
        depth > 0 &&
        code !== undefined &&
        typeof code !== 'number' &&
        code !== 'ABORT_ERR' &&
        code !== 'RENDER_CANCELED'
      ) {
        return true;
      }
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

async function waitWithSignal(promise: Promise<unknown>, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    await promise;
    return;
  }
  if (signal.aborted) throw renderCanceledError();
  await new Promise<void>((resolve, reject) => {
    const onAbort = (): void => reject(renderCanceledError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function checkSkipCandidates(
  videos: readonly string[],
  plans: readonly PlannedOutput[],
  deps: PipelineDeps,
  tools: FfmpegToolPaths,
  signal?: AbortSignal,
): Promise<SkipCheckBatch> {
  if (signal?.aborted) throw renderCanceledError();
  const outcomes: SkipCheckOutcome[] = Array.from(
    { length: videos.length },
    () => ({ status: 'unsettled' }),
  );
  let nextIndex = 0;
  let hasFatalError = false;
  let fatalError: unknown = null;

  async function worker(): Promise<void> {
    while (!hasFatalError && !signal?.aborted) {
      const idx = nextIndex++;
      if (idx >= videos.length) return;
      const video = videos[idx];
      const plan = plans[idx];
      try {
        const matched = signal
          ? await deps.outputMatchesSource(tools, video, plan.out, signal)
          : await deps.outputMatchesSource(tools, video, plan.out);
        outcomes[idx] = { status: 'checked', skip: matched };
      } catch (err) {
        outcomes[idx] = { status: 'error', error: err };
        if (!signal?.aborted && !hasFatalError && isFatalSkipError(err)) {
          hasFatalError = true;
          fatalError = err;
        }
      }
    }
  }

  const workerCount = Math.min(SKIP_CHECK_CONCURRENCY, videos.length);
  const pool = Promise.all(Array.from({ length: workerCount }, () => worker()));
  await waitWithSignal(pool, signal);
  if (signal?.aborted) throw renderCanceledError();
  return { outcomes, fatalError, hasFatalError };
}

export async function runBatch(
  videos: string[],
  config: RenderConfig,
  log: LogFn,
  emit: (summary: RecordingSummary) => void,
  options: PipelineOptions = {},
): Promise<BatchResult> {
  const result: BatchResult = { ok: 0, skipped: 0, failed: 0 };
  const deps = resolveDeps(options.deps, config.tileCache);
  const tools = options.tools ?? resolveFfmpegTools(config);

  if (config.trackOut && videos.length > 1) {
    throw new Error('--track-out writes one file per run: give a single recording');
  }

  const plans = planOutputs(videos, config);
  const skipBatch =
    config.skipExisting && videos.length > 0
      ? await checkSkipCandidates(videos, plans, deps, tools, options.signal)
      : null;

  function collisionWarning(base: string, plan: PlannedOutput): void {
    if (plan.out !== plan.plain) {
      log(
        `warning: output name collision for ${base} - writing ${path.basename(plan.out)} instead`,
      );
    }
  }

  function skipDecision(idx: number, plan: PlannedOutput): 'skipped' | null {
    if (!skipBatch) return null;
    const outcome = skipBatch.outcomes[idx];
    if (outcome.status === 'error') throw outcome.error;
    if (outcome.status === 'checked' && outcome.skip) {
      log(`SKIP  ${plan.out}  (exists and matches the source)`);
      return 'skipped';
    }
    if (skipBatch.hasFatalError) throw skipBatch.fatalError;
    return null;
  }

  async function runOne(video: string, plan: PlannedOutput): Promise<RecordingSummary> {
    return processRecording(video, config, log, plan.out, { ...options, deps, tools });
  }

  for (const [idx, video] of videos.entries()) {
    const base = path.basename(video);
    log(`=== ${base} ===`);

    const plan = plans[idx];
    collisionWarning(base, plan);
    try {
      if (skipDecision(idx, plan) !== null) {
        emit({ video, out: plan.out, status: 'skipped', elapsedSec: 0 });
        result.skipped++;
        continue;
      }
      const summary = await runOne(video, plan);
      emit(summary);
      log(`OK  ${plan.out}  (${summary.frames} frames @ ${summary.fps}, ${summary.elapsedSec} s)`);
      result.ok++;
    } catch (e) {
      const message = errorMessage(e);
      log(`ERROR  ${base}: ${message}`);
      emit({
        video,
        out: plan.out,
        status: 'error',
        elapsedSec: 0,
        error: message,
      });
      result.failed++;
    }
  }

  return result;
}
