import os from 'node:os';
import path from 'node:path';

import type { LatLon } from 'drone-path-core/geo';
import { TRACK_FORMAT_VALUES } from 'drone-path-core/track-format';
import {
  parseExportRequest,
  parseSettingsPatch,
} from 'drone-path-engine/config';
import type { ExportRequest, RenderConfig } from 'drone-path-engine/config';
import { outputPathFor } from 'drone-path-engine/pipeline';
import { isRecordingName, videoBaseName } from 'drone-path-engine/recordings';

import { codedDesktopError } from '#shared/errors.js';
import type { StructuredError } from '#shared/errors.js';
import {
  ARCHIVE_EXPORT_FORMATS,
  IPC_EVENT_CHANNELS,
  SIDECAR_TRACK_FORMATS,
  isReviewTelemetryPlacement,
} from '#shared/ipc.js';
import type {
  AiAssistantConfig,
  AiAssistantLauncher,
  AnalyzeSharpnessResult,
  ArchiveAvailability,
  ArchiveExportFormat,
  ArchiveNearHit,
  ArchivePointFramingOptions,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveShotsAtPointOptions,
  BatchRenderPlan,
  ExportOutcome,
  IpcAck,
  MapPresetDto,
  NleMarkerFormat,
  RenderQueueStateDto,
  ReviewTelemetryPlacement,
  SidecarTrackFormat,
} from '#shared/ipc.js';
import type { MapPresetsStore } from './mappresets.js';
import type { RenderQueue, RenderQueueBatchInput } from './renderqueue.js';
import type { ArchivePosters } from './archiveposters.js';
import { parseArchiveExportRequest } from './archiveservice.js';
import type { ArchiveService } from './archiveservice.js';
import type { AppSession, PickResult, UiSession } from './appsession.js';
import {
  isOpenableMedia,
  parseNleMarkerFormat,
  parseOpenArchiveClipRequest,
  parsePickRequest,
  parseSaveNleMarkersRequest,
  parseStillFrameSaveRequest,
  parseTrackSaveRequest,
} from './appsession.js';
import {
  addAiAllowedFolder,
  addArchiveRoot,
  applyAppState,
  emptyAppState,
  rememberOpenedFile,
  removeAiAllowedFolder,
  removeArchiveRoot,
} from './appstate.js';
import type { AppState } from './appstate.js';
import { createCloseGuard } from './closeguard.js';
import type { CloseGuard } from './closeguard.js';
import { isLocale, resolveLocale, translator } from '#shared/desktop-i18n/messages.js';
import type { LanguageSettings, Locale, Translate } from '#shared/desktop-i18n/messages.js';
import { DESKTOP_MCP_FLAG } from './mcplauncher.js';
import { createOutputGuard } from './outputguard.js';

export interface ShellWindow {
  on(event: 'close', listener: (event: { preventDefault(): void }) => void): void;
  isDestroyed(): boolean;
  close(): void;
  webContents: {
    send(channel: string, payload?: unknown): void;
  };
}

export interface NavigationWebContents {
  on(
    event: 'will-navigate' | 'will-redirect',
    listener: (event: { preventDefault(): void }, url: string) => void,
  ): void;
}

export interface HeaderSession {
  webRequest: {
    onHeadersReceived(
      listener: (
        details: { url: string; responseHeaders?: Record<string, string[]> },
        callback: (response: { responseHeaders?: Record<string, string[]> }) => void,
      ) => void,
    ): void;
  };
}

export interface ExportRunnerPort {
  start(videoPath: string, request: ExportRequest): void;
  cancel(): void;
  running(): boolean;
}

export interface UpdateController {
  restart(deps: { onError: (failure: StructuredError) => void }): IpcAck;
}

export interface InitUpdatesOptions {
  log: (message: string) => void;
  onReady: () => void;
}

export interface AppStateStore {
  read(): AppState;
  write(state: AppState): void;
  saveSafely(state: AppState): void;
}

export interface ShellControllerOptions {
  config: RenderConfig;
  appState?: AppState;
  stateStore: AppStateStore;
  systemLanguages: readonly string[];
  dirExists: (dirPath: string) => boolean;
  confirmStopExport: (win: ShellWindow | null, t: Translate) => Promise<boolean>;
  dismissStopExportPrompt?: () => void;
  quitApp: () => void;
  log: (message: string) => void;
  aiLauncher?: AiAssistantLauncher;
}

export interface IpcController {
  pickRecording(raw: unknown): Promise<PickResult>;
  getSession(): UiSession | null;
  getSettings(): RenderConfig;
  saveSettings(raw: unknown): void;
  getReviewTelemetry(): boolean;
  saveReviewTelemetry(raw: unknown): void;
  getReviewTelemetryPlacement(): ReviewTelemetryPlacement;
  saveReviewTelemetryPlacement(raw: unknown): void;
  getLanguage(): LanguageSettings;
  saveLanguage(preference: unknown): LanguageSettings;
  beginExportPick(clipPath?: unknown): { defaultPath: string; t: Translate };
  approveExportOut(outPath: string): void;
  startExport(raw: unknown, clipPath?: unknown): void;
  cancelExport(): void;
  listMapPresets(): MapPresetDto[];
  saveMapPreset(raw: unknown): { preset: MapPresetDto; presets: MapPresetDto[] };
  deleteMapPreset(id: unknown): MapPresetDto[];
  beginRenderOutputDirPick(currentDir?: unknown): { defaultPath: string | undefined; t: Translate };
  approveRenderOutputDir(dirPath: string): void;
  planBatchRender(raw: unknown): BatchRenderPlan;
  startBatchRender(raw: unknown): void;
  cancelBatchRender(): void;
  retryBatchRenderItem(itemId: unknown): void;
  clearBatchRenderQueue(): void;
  getRenderQueue(): RenderQueueStateDto;
  beginTrackPick(): {
    defaultPath: string;
    formats: readonly (typeof TRACK_FORMAT_VALUES)[number][];
    defaultFormat: (typeof TRACK_FORMAT_VALUES)[number];
    t: Translate;
  };
  approveTrackOut(outPath: string): void;
  saveTrack(raw: unknown): string;
  beginStillFramePick(): { defaultPath: string; t: Translate };
  approveStillOut(outPath: string): void;
  saveStillFrame(raw: unknown): Promise<string>;
  beginNleMarkersPick(format?: unknown): { defaultPath: string; format: NleMarkerFormat; t: Translate };
  approveNleOut(outPath: string): void;
  saveNleMarkers(raw: unknown): string;
  analyzeClipSharpness(clipPath?: unknown): Promise<AnalyzeSharpnessResult>;
  cancelSharpnessAnalysis(): void;
  resolveKnownOutput(payload: unknown): string;
  getUpdateState(): { ready: boolean };
  restartUpdate(): IpcAck;
  closeWindow(): void;
  listArchiveRoots(): string[];
  addArchiveRoot(dir: string): { root: string; roots: string[] };
  removeArchiveRoot(dir: unknown): string[];
  scanArchive(roots?: unknown): Promise<{ scanned: number }>;
  cancelArchiveScan(): void;
  queryArchive(filters?: unknown): ArchiveQueryResult;
  queryArchiveClipPaths(filters?: unknown): string[];
  archiveTagState(knownRevision?: unknown): ReturnType<ArchiveService['tagState']>;
  editArchiveTag(raw: unknown): void;
  setArchiveFlightName(raw: unknown): void;
  findArchiveAtPoint(point: unknown, radiusM?: unknown, includeGaze?: unknown): ArchiveNearHit[];
  findArchiveShotsAtPoint(point: unknown, options?: unknown): ArchivePointShotMatch[];
  readArchivePointFraming(clipPath: unknown, point: unknown, options?: unknown): ArchivePointFramingSample[];
  openArchiveClip(raw: unknown): Promise<PickResult>;
  previewArchiveClip(raw: unknown): Promise<UiSession | null>;
  resolveArchiveClipForReveal(clipPath: unknown): string;
  beginArchiveExportPick(format?: unknown): {
    defaultPath: string;
    format: ArchiveExportFormat;
    t: Translate;
  };
  approveArchiveExportOut(outPath: string): void;
  exportArchive(raw: unknown): string;
  pruneArchiveOffline(): number;
  resetArchiveIndex(): void;
  getAiAssistantConfig(): AiAssistantConfig;
  addAiAllowedFolder(dir: string): { folder: string; allowedFolders: string[] };
  removeAiAllowedFolder(dir: unknown): string[];
  liveWindow(): ShellWindow | null;
  translator(): Translate;
}

export interface ShellController {
  ipc: IpcController;
  closeGuard: CloseGuard;
  setWindow(win: ShellWindow | null): void;
  liveWindow(): ShellWindow | null;
  attachSession(session: AppSession | null): void;
  attachArchiveService(service: ArchiveService | null): void;
  attachArchivePosters(posters: ArchivePosters | null): void;
  resolveArchivePoster(posterId: string): Promise<string | null>;
  resolveArchivePreview(posterId: string): Promise<string | null>;
  getArchiveRoots(): string[];
  addArchiveRootState(dir: string): string[];
  removeArchiveRootState(dir: string): string[];
  videoPath(): string | null;
  attachExportRunner(runner: ExportRunnerPort | null): void;
  attachRenderQueue(queue: RenderQueue | null): void;
  attachPresetsStore(store: MapPresetsStore | null): void;
  attachUpdates(updates: UpdateController | null): void;
  markUpdateReady(): void;
  rememberPickedFile(filePath: string): void;
  rememberedOpenDir(): string | undefined;
  locale(): Locale;
  translator(): Translate;
  sendToWindow(channel: string, payload?: unknown): void;
  handleExportDone(outcome: ExportOutcome): void;
  handleRenderQueueItemDone(outPath: string, sidecarPath: string | null): void;
  handleRenderQueueUpdate(state: RenderQueueStateDto): void;
  getConfig(): RenderConfig;
}

/** Owns desktop shell state transitions, persistence policies, and narrow IPC/close-guard ports. */
export function createShellController(options: ShellControllerOptions): ShellController {
  let win: ShellWindow | null = null;
  let session: AppSession | null = null;
  let archiveService: ArchiveService | null = null;
  let archivePosters: ArchivePosters | null = null;
  let exportRunner: ExportRunnerPort | null = null;
  let renderQueue: RenderQueue | null = null;
  let presetsStore: MapPresetsStore | null = null;
  let wasRenderQueueRunning = false;
  let updates: UpdateController | null = null;
  let updateReady = false;
  let appState: AppState = options.appState ?? emptyAppState();
  let config: RenderConfig = applyAppState(options.config, appState);
  const outputs = createOutputGuard();
  let pendingExportVideo: string | null | undefined;

  function requireArchiveService(): ArchiveService {
    if (!archiveService) throw new Error('archive service not initialized');
    return archiveService;
  }

  function isAvailableOnline(
    service: ArchiveService,
    resolved: string,
    availability: ArchiveAvailability | null,
    requireFile: boolean,
  ): boolean {
    return availability !== 'offline' && (!requireFile || service.fileExists(resolved));
  }

  // Without an archive service, clips outside the library count as online.
  function isClipOnline(resolved: string, requireFile: boolean): boolean {
    if (!archiveService) return true;
    return isAvailableOnline(
      archiveService,
      resolved,
      archiveService.clipAvailability(resolved),
      requireFile,
    );
  }

  function offlineClipError(resolved: string): Error {
    return codedDesktopError(
      'ARCHIVE_CLIP_OFFLINE',
      `recording is offline or missing: ${resolved}`,
      { name: path.basename(resolved), path: resolved },
    );
  }

  // Defaults stay lenient because callers also accept clips outside the archive.
  function assertClipAvailable(
    resolved: string,
    {
      requireIndexed = false,
      requireService = false,
      requireFile,
    }: {
      requireIndexed?: boolean;
      requireService?: boolean;
      requireFile: boolean;
    },
  ): void {
    const service = requireService ? requireArchiveService() : archiveService;
    if (!service) return;
    const availability = service.clipAvailability(resolved);
    if (requireIndexed && availability === null) {
      throw codedDesktopError(
        'FS_NOT_FOUND',
        `archive clip not found: ${resolved}`,
        { name: path.basename(resolved) },
      );
    }
    if (!isAvailableOnline(service, resolved, availability, requireFile)) {
      throw offlineClipError(resolved);
    }
  }

  function resolveArchivePlayback(raw: unknown) {
    if (!session) throw new Error('session not initialized');
    const request = parseOpenArchiveClipRequest(raw);
    const resolved = path.resolve(request.path);
    assertClipAvailable(resolved, { requireFile: isOpenableMedia(resolved) });
    return { session, resolved, settings: request.settings };
  }

  function liveWindow(): ShellWindow | null {
    return win && !win.isDestroyed() ? win : null;
  }

  function currentLocale(): Locale {
    return resolveLocale(appState.language, options.systemLanguages);
  }

  function currentTranslator(): Translate {
    return translator(currentLocale());
  }

  function sendToWindow(channel: string, payload?: unknown): void {
    liveWindow()?.webContents.send(channel, payload);
  }

  function requireVideo(): string {
    const video = session ? session.videoPath() : null;
    if (!video) throw codedDesktopError('NO_RECORDING', 'no recording loaded');
    return video;
  }

  function resolveExportVideo(clipPath: unknown): string {
    if (clipPath === undefined) return requireVideo();
    if (typeof clipPath !== 'string' || clipPath.trim().length === 0) {
      throw codedDesktopError('INVALID_REQUEST', 'clip path must not be empty');
    }
    const resolved = path.resolve(clipPath);
    if (!isRecordingName(resolved)) {
      throw codedDesktopError(
        'NOT_READABLE_MP4',
        `not a readable .mp4 file: ${resolved}`,
        { name: path.basename(resolved) },
      );
    }
    assertClipAvailable(resolved, { requireFile: true });
    return resolved;
  }

  function exportDefaultFor(video: string): string {
    const outDir = config.outDir
      ? path.resolve(path.dirname(video), config.outDir)
      : null;
    return outputPathFor(video, { ...config, outDir });
  }

  function languageSettings(): LanguageSettings {
    const preference = isLocale(appState.language) ? appState.language : null;
    return { preference, locale: resolveLocale(preference, options.systemLanguages) };
  }

  const closeGuard = createCloseGuard({
    isExportRunning: () =>
      exportRunner?.running() === true || renderQueue?.running() === true,
    cancelExport: () => {
      exportRunner?.cancel();
      renderQueue?.cancel();
    },
    confirmStopExport: () => options.confirmStopExport(liveWindow(), currentTranslator()),
    dismissStopExportPrompt: () => options.dismissStopExportPrompt?.(),
    closeWindow: () => {
      const target = liveWindow();
      if (!target) return false;
      target.close();
      return true;
    },
    quitApp: options.quitApp,
    log: options.log,
  });

  function handleExportDone(outcome: ExportOutcome): void {
    if (outcome.status === 'ok') outputs.recordExportOut(outcome.summary.out);
    closeGuard.onExportSettled(outcome, (result) =>
      sendToWindow(IPC_EVENT_CHANNELS.onExportDone, result),
    );
  }

  function handleRenderQueueItemDone(outPath: string, sidecarPath: string | null): void {
    outputs.recordExportOut(outPath);
    if (sidecarPath) outputs.recordTrackOut(sidecarPath);
  }

  function handleRenderQueueUpdate(state: RenderQueueStateDto): void {
    sendToWindow(IPC_EVENT_CHANNELS.onRenderQueueUpdate, state);
    if (wasRenderQueueRunning && !state.running) {
      closeGuard.onExportSettled({ status: 'canceled' }, () => {});
    }
    wasRenderQueueRunning = state.running;
  }

  function parseBatchRenderInput(raw: unknown): RenderQueueBatchInput {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw codedDesktopError('INVALID_REQUEST', 'invalid batch render request');
    }
    const obj = raw as Record<string, unknown>;
    if (!Array.isArray(obj.clipPaths) || obj.clipPaths.length === 0) {
      throw codedDesktopError('INVALID_REQUEST', 'at least one clip is required to render');
    }
    const seen = new Set<string>();
    const clipPaths: string[] = [];
    for (const candidate of obj.clipPaths) {
      const resolved = resolveExportVideo(candidate);
      if (!seen.has(resolved)) {
        seen.add(resolved);
        clipPaths.push(resolved);
      }
    }
    const sidecarRaw = obj.sidecarTrackFormat ?? 'none';
    if (
      typeof sidecarRaw !== 'string' ||
      !(SIDECAR_TRACK_FORMATS as readonly string[]).includes(sidecarRaw)
    ) {
      throw codedDesktopError('INVALID_REQUEST', `unsupported sidecar track format: ${String(sidecarRaw)}`);
    }
    let outDir: string | null = null;
    if (obj.outDir !== null && obj.outDir !== undefined && obj.outDir !== '') {
      if (typeof obj.outDir !== 'string' || !path.isAbsolute(obj.outDir)) {
        throw codedDesktopError('OUTPUT_NOT_APPROVED', 'render output folder must be an absolute path');
      }
      const resolvedDir = path.resolve(obj.outDir);
      const isDefaultClipDir = clipPaths.some((clip) => path.dirname(clip) === resolvedDir);
      if (!isDefaultClipDir && !outputs.isApprovedRenderDir(resolvedDir)) {
        throw codedDesktopError('OUTPUT_NOT_APPROVED', 'output folder was not approved by folder picker');
      }
      outDir = resolvedDir;
    }
    const parsed = parseExportRequest(
      { outPath: path.join(outDir ?? path.dirname(clipPaths[0]), 'placeholder.mp4'), config: obj.config },
      config,
    );
    return {
      clipPaths,
      outDir,
      sidecarTrackFormat: sidecarRaw as SidecarTrackFormat,
      config: parsed.config,
    };
  }

  const ipc: IpcController = {
    async pickRecording(raw: unknown): Promise<PickResult> {
      if (!session) throw new Error('session not initialized');
      const result = await session.pick(parsePickRequest(raw));
      if (result.ok) {
        outputs.clearPending();
        pendingExportVideo = undefined;
      }
      return result;
    },
    getSession: () => session?.getSession() ?? null,
    getSettings: () => config,
    saveSettings(raw: unknown): void {
      const settings = parseSettingsPatch(raw, 'settings');
      appState = { ...appState, settings };
      config = applyAppState(config, appState);
      // The look still applies when the state file cannot be written.
      options.stateStore.saveSafely(appState);
    },
    getReviewTelemetry: () => appState.reviewTelemetry,
    saveReviewTelemetry(raw: unknown): void {
      if (typeof raw !== 'boolean') {
        throw new Error(`invalid review telemetry setting: ${String(raw)}`);
      }
      appState = { ...appState, reviewTelemetry: raw };
      options.stateStore.saveSafely(appState);
    },
    getReviewTelemetryPlacement: () => appState.reviewTelemetryPlacement,
    saveReviewTelemetryPlacement(raw: unknown): void {
      if (!isReviewTelemetryPlacement(raw)) {
        throw new Error(`invalid review telemetry placement: ${String(raw)}`);
      }
      appState = { ...appState, reviewTelemetryPlacement: raw };
      options.stateStore.saveSafely(appState);
    },
    getLanguage: () => languageSettings(),
    saveLanguage(preference: unknown): LanguageSettings {
      if (preference !== null && !isLocale(preference)) {
        throw codedDesktopError('INVALID_LANGUAGE', 'invalid app language');
      }
      const nextState: AppState = { ...appState, language: preference };
      // Language save writes strictly first so a write failure keeps the previous preference.
      options.stateStore.write(nextState);
      appState = nextState;
      return languageSettings();
    },
    beginExportPick(clipPath?: unknown): { defaultPath: string; t: Translate } {
      outputs.clearPendingExport();
      pendingExportVideo = undefined;
      const video = resolveExportVideo(clipPath);
      pendingExportVideo = clipPath === undefined ? null : video;
      return { defaultPath: exportDefaultFor(video), t: currentTranslator() };
    },
    approveExportOut(outPath: string): void {
      outputs.approveExport(outPath);
    },
    startExport(raw: unknown, clipPath?: unknown): void {
      if (!exportRunner) throw new Error('export runner not initialized');
      if (renderQueue?.running()) {
        throw codedDesktopError('EXPORT_ALREADY_RUNNING', 'a render is already running');
      }
      const video = resolveExportVideo(clipPath);
      const request = parseExportRequest(raw, config);
      const targetKey = clipPath === undefined ? null : video;
      if (pendingExportVideo !== undefined && pendingExportVideo !== targetKey) {
        throw codedDesktopError('OUTPUT_NOT_APPROVED', 'output path was not approved by save dialog');
      }
      const approved = outputs.consumeExport(request.outPath);
      pendingExportVideo = undefined;
      exportRunner.start(video, { ...request, outPath: approved });
    },
    cancelExport(): void {
      if (!exportRunner) throw new Error('export runner not initialized');
      exportRunner.cancel();
    },
    listMapPresets(): MapPresetDto[] {
      return presetsStore ? presetsStore.list() : [];
    },
    saveMapPreset(raw: unknown): { preset: MapPresetDto; presets: MapPresetDto[] } {
      if (!presetsStore) throw new Error('presets store not initialized');
      return presetsStore.save(raw);
    },
    deleteMapPreset(id: unknown): MapPresetDto[] {
      if (!presetsStore) throw new Error('presets store not initialized');
      return presetsStore.remove(id);
    },
    beginRenderOutputDirPick(currentDir?: unknown): { defaultPath: string | undefined; t: Translate } {
      const candidate =
        typeof currentDir === 'string' && path.isAbsolute(currentDir) && options.dirExists(currentDir)
          ? currentDir
          : session?.videoPath()
            ? path.dirname(session.videoPath()!)
            : appState.lastOpenDir && options.dirExists(appState.lastOpenDir)
              ? appState.lastOpenDir
              : undefined;
      return { defaultPath: candidate, t: currentTranslator() };
    },
    approveRenderOutputDir(dirPath: string): void {
      outputs.approveRenderDir(dirPath);
    },
    planBatchRender(raw: unknown): BatchRenderPlan {
      if (!renderQueue) throw new Error('render queue not initialized');
      return renderQueue.plan(parseBatchRenderInput(raw));
    },
    startBatchRender(raw: unknown): void {
      if (!renderQueue) throw new Error('render queue not initialized');
      if (exportRunner?.running()) {
        throw codedDesktopError('EXPORT_ALREADY_RUNNING', 'a render is already running');
      }
      renderQueue.start(parseBatchRenderInput(raw));
    },
    cancelBatchRender(): void {
      if (!renderQueue) throw new Error('render queue not initialized');
      renderQueue.cancel();
    },
    retryBatchRenderItem(itemId: unknown): void {
      if (!renderQueue) throw new Error('render queue not initialized');
      if (typeof itemId !== 'string' || itemId.trim().length === 0) {
        throw codedDesktopError('INVALID_REQUEST', 'render queue item id is required');
      }
      renderQueue.retryItem(itemId);
    },
    clearBatchRenderQueue(): void {
      if (!renderQueue) throw new Error('render queue not initialized');
      renderQueue.clearCompleted();
    },
    getRenderQueue(): RenderQueueStateDto {
      return renderQueue
        ? renderQueue.state()
        : { running: false, canceling: false, outDir: null, items: [] };
    },
    beginTrackPick(): {
      defaultPath: string;
      formats: readonly (typeof TRACK_FORMAT_VALUES)[number][];
      defaultFormat: (typeof TRACK_FORMAT_VALUES)[number];
      t: Translate;
    } {
      outputs.clearPendingTrack();
      const video = requireVideo();
      const exportDefault = exportDefaultFor(video);
      if (session?.getSession()?.mediaType === 'photo') {
        return {
          defaultPath: path.join(path.dirname(exportDefault), `${videoBaseName(video)}.gpx`),
          formats: TRACK_FORMAT_VALUES.filter((format) => format !== 'json'),
          defaultFormat: 'gpx',
          t: currentTranslator(),
        };
      }
      // The export dialog's default folder, named after the recording
      // (<basename>.telemetry.json); the typed name selects the format by its
      // extension, with the telemetry document as the bare-name default.
      return {
        defaultPath: path.join(path.dirname(exportDefault), `${videoBaseName(video)}.telemetry.json`),
        formats: TRACK_FORMAT_VALUES,
        defaultFormat: 'json',
        t: currentTranslator(),
      };
    },
    approveTrackOut(outPath: string): void {
      outputs.approveTrack(outPath);
    },
    saveTrack(raw: unknown): string {
      if (!session) throw new Error('session not initialized');
      requireVideo();
      const request = parseTrackSaveRequest(raw);
      const approved = outputs.consumeTrack(request.outPath);
      session.saveTrack(approved);
      outputs.recordTrackOut(approved);
      return approved;
    },
    beginStillFramePick(): { defaultPath: string; t: Translate } {
      outputs.clearPendingStill();
      const video = requireVideo();
      const current = session?.getSession();
      if (current?.offline) {
        throw offlineClipError(video);
      }
      const exportDefault = exportDefaultFor(video);
      return {
        defaultPath: path.join(path.dirname(exportDefault), `${videoBaseName(video)}_still.png`),
        t: currentTranslator(),
      };
    },
    approveStillOut(outPath: string): void {
      outputs.approveStill(outPath);
    },
    async saveStillFrame(raw: unknown): Promise<string> {
      if (!session?.saveStillFrame) throw new Error('still frame export not initialized');
      requireVideo();
      const request = parseStillFrameSaveRequest(raw);
      const approved = outputs.consumeStill(request.outPath);
      await session.saveStillFrame(approved, request.tSec);
      outputs.recordStillOut(approved);
      return approved;
    },
    beginNleMarkersPick(format?: unknown): {
      defaultPath: string;
      format: NleMarkerFormat;
      t: Translate;
    } {
      outputs.clearPendingNle();
      const video = requireVideo();
      const targetFormat: NleMarkerFormat =
        format === undefined ? 'csv' : parseNleMarkerFormat(format);
      const exportDefault = exportDefaultFor(video);
      const base = `${videoBaseName(video)}_markers.${targetFormat}`;
      const baseDir = options.dirExists(path.dirname(exportDefault))
        ? path.dirname(exportDefault)
        : (appState.lastOpenDir && options.dirExists(appState.lastOpenDir)
            ? appState.lastOpenDir
            : os.homedir());
      return {
        defaultPath: path.join(baseDir, base),
        format: targetFormat,
        t: currentTranslator(),
      };
    },
    approveNleOut(outPath: string): void {
      outputs.approveNle(outPath);
    },
    saveNleMarkers(raw: unknown): string {
      if (!session?.saveNleMarkers) throw new Error('NLE marker export not initialized');
      requireVideo();
      const request = parseSaveNleMarkersRequest(raw);
      const approved = outputs.consumeNle(request.outPath);
      session.saveNleMarkers({ ...request, outPath: approved });
      outputs.recordNleOut(approved);
      return approved;
    },
    async analyzeClipSharpness(clipPath?: unknown): Promise<AnalyzeSharpnessResult> {
      const target =
        clipPath === undefined
          ? requireVideo()
          : typeof clipPath === 'string' && clipPath.trim().length > 0
            ? path.resolve(clipPath)
            : (() => {
                throw codedDesktopError('INVALID_REQUEST', 'clip path must not be empty');
              })();
      assertClipAvailable(target, { requireFile: true });
      const service = requireArchiveService();
      if (!service.analyzeSharpness) {
        throw new Error('sharpness analysis not initialized');
      }
      const result = await service.analyzeSharpness(target);
      if (result.ok) {
        session?.updateSharpness?.(target, result.samples);
      }
      return result;
    },
    cancelSharpnessAnalysis(): void {
      archiveService?.cancelSharpness?.();
    },
    resolveKnownOutput: (payload: unknown): string => outputs.knownOutputOf(payload),
    getUpdateState: () => ({ ready: updateReady }),
    restartUpdate(): IpcAck {
      if (!updates) {
        return {
          ok: false,
          code: 'UPDATES_UNAVAILABLE',
          detail: 'this build does not self-update',
        };
      }
      // No pendingClose here: the prompt never opens over a running export, and
      // a failed restart must not poison the export close guard.
      return updates.restart({
        onError: (failure) => sendToWindow(IPC_EVENT_CHANNELS.onUpdateRestartFailed, failure),
      });
    },
    closeWindow(): void {
      liveWindow()?.close();
    },
    listArchiveRoots(): string[] {
      return archiveService ? archiveService.listRoots() : [...appState.archiveRoots];
    },
    addArchiveRoot(dir: string): { root: string; roots: string[] } {
      const resolved = path.resolve(dir);
      const roots = requireArchiveService().addRoot(resolved);
      return { root: resolved, roots };
    },
    removeArchiveRoot(dir: unknown): string[] {
      return requireArchiveService().removeRoot(dir as string);
    },
    scanArchive(roots?: unknown): Promise<{ scanned: number }> {
      return requireArchiveService().scan(roots as string[] | undefined);
    },
    cancelArchiveScan(): void {
      archiveService?.cancelScan();
    },
    queryArchive(filters?: unknown): ArchiveQueryResult {
      return requireArchiveService().query(filters as ArchiveQueryFilters | undefined);
    },
    queryArchiveClipPaths(filters?: unknown): string[] {
      return requireArchiveService().queryClipPaths(filters as ArchiveQueryFilters | undefined);
    },
    archiveTagState(knownRevision?: unknown) {
      return requireArchiveService().tagState(knownRevision);
    },
    editArchiveTag(raw: unknown): void {
      requireArchiveService().editTag(raw);
    },
    setArchiveFlightName(raw: unknown): void {
      requireArchiveService().setFlightName(raw);
    },
    findArchiveAtPoint(
      point: unknown,
      radiusM?: unknown,
      includeGaze?: unknown,
    ): ArchiveNearHit[] {
      return requireArchiveService().findAtPoint(
        point as LatLon,
        radiusM as number | undefined,
        includeGaze as boolean | undefined,
      );
    },
    findArchiveShotsAtPoint(
      point: unknown,
      queryOptions?: unknown,
    ): ArchivePointShotMatch[] {
      return requireArchiveService().findShotsAtPoint(
        point as LatLon,
        queryOptions as ArchiveShotsAtPointOptions | undefined,
      );
    },
    readArchivePointFraming(
      clipPath: unknown,
      point: unknown,
      framingOptions?: unknown,
    ): ArchivePointFramingSample[] {
      return requireArchiveService().readPointFraming(
        clipPath as string,
        point as LatLon,
        framingOptions as ArchivePointFramingOptions | undefined,
      );
    },
    async openArchiveClip(raw: unknown): Promise<PickResult> {
      if (!session) throw new Error('session not initialized');
      const request = parseOpenArchiveClipRequest(raw);
      const resolved = path.resolve(request.path);
      const isOnlineFile = isClipOnline(resolved, isOpenableMedia(resolved));
      const result = await session.openFile(
        resolved,
        isOnlineFile
          ? { settings: request.settings }
          : { settings: request.settings, offlineOnly: true },
      );
      if (result.ok) {
        if (!isOnlineFile && !session.getSession()?.offline) {
          throw offlineClipError(resolved);
        }
        outputs.clearPending();
        pendingExportVideo = undefined;
        return result;
      }
      if (!isOnlineFile) {
        throw offlineClipError(resolved);
      }
      return result;
    },
    async previewArchiveClip(raw: unknown): Promise<UiSession | null> {
      const { session, resolved, settings } = resolveArchivePlayback(raw);
      return (await session.previewFile?.(resolved, { settings })) ?? null;
    },
    resolveArchiveClipForReveal(clipPath: unknown): string {
      if (typeof clipPath !== 'string' || clipPath.trim().length === 0) {
        throw codedDesktopError('INVALID_REQUEST', 'clip path must not be empty');
      }
      const resolved = path.resolve(clipPath);
      assertClipAvailable(resolved, {
        requireIndexed: true,
        requireService: true,
        requireFile: true,
      });
      return resolved;
    },
    beginArchiveExportPick(format?: unknown): {
      defaultPath: string;
      format: ArchiveExportFormat;
      t: Translate;
    } {
      outputs.clearPendingArchiveExport();
      const targetFormat: ArchiveExportFormat =
        format === undefined
          ? 'gpx'
          : ARCHIVE_EXPORT_FORMATS.find((candidate) => candidate === format) ??
            (() => {
              throw codedDesktopError('INVALID_REQUEST', 'invalid archive export format');
            })();
      const lastDir = appState.lastOpenDir;
      const baseDir =
        (lastDir && options.dirExists(lastDir) ? lastDir : undefined) ??
        appState.archiveRoots.find((dir) => options.dirExists(dir)) ??
        os.homedir();
      return {
        defaultPath: path.join(baseDir, `archive.${targetFormat}`),
        format: targetFormat,
        t: currentTranslator(),
      };
    },
    approveArchiveExportOut(outPath: string): void {
      outputs.approveArchiveExport(outPath);
    },
    exportArchive(raw: unknown): string {
      const request = parseArchiveExportRequest(raw);
      const approved = outputs.consumeArchiveExport(request.outPath);
      requireArchiveService().exportArchive({ ...request, outPath: approved });
      outputs.recordArchiveExportOut(approved);
      return approved;
    },
    pruneArchiveOffline(): number {
      return requireArchiveService().pruneOffline();
    },
    resetArchiveIndex(): void {
      requireArchiveService().resetIndex();
    },
    getAiAssistantConfig(): AiAssistantConfig {
      const launcher = options.aiLauncher ?? {
        command: process.execPath,
        baseArgs: [DESKTOP_MCP_FLAG],
      };
      return {
        allowedFolders: [...appState.aiAllowedFolders],
        launcher: {
          command: launcher.command,
          baseArgs: [...launcher.baseArgs],
          ...(launcher.archiveDb ? { archiveDb: launcher.archiveDb } : {}),
        },
      };
    },
    addAiAllowedFolder(dir: string): { folder: string; allowedFolders: string[] } {
      const resolved = path.resolve(dir);
      const nextState = addAiAllowedFolder(appState, resolved);
      options.stateStore.write(nextState);
      appState = nextState;
      return { folder: resolved, allowedFolders: [...appState.aiAllowedFolders] };
    },
    removeAiAllowedFolder(dir: unknown): string[] {
      if (typeof dir !== 'string' || dir.trim().length === 0) {
        throw codedDesktopError('INVALID_REQUEST', 'allowed folder must be a non-empty path');
      }
      const nextState = removeAiAllowedFolder(appState, dir);
      options.stateStore.write(nextState);
      appState = nextState;
      return [...appState.aiAllowedFolders];
    },
    liveWindow,
    translator: currentTranslator,
  };

  return {
    ipc,
    closeGuard,
    setWindow(nextWin: ShellWindow | null): void {
      win = nextWin;
    },
    liveWindow,
    attachSession(nextSession: AppSession | null): void {
      session = nextSession;
    },
    attachArchiveService(nextService: ArchiveService | null): void {
      if (archiveService && archiveService !== nextService) {
        archiveService.close?.();
      }
      archiveService = nextService;
    },
    attachArchivePosters(nextPosters: ArchivePosters | null): void {
      archivePosters = nextPosters;
    },
    resolveArchivePoster(posterId: string): Promise<string | null> {
      return archivePosters ? archivePosters.resolvePoster(posterId) : Promise.resolve(null);
    },
    resolveArchivePreview(posterId: string): Promise<string | null> {
      return archivePosters ? archivePosters.resolvePreview(posterId) : Promise.resolve(null);
    },
    getArchiveRoots: () => [...appState.archiveRoots],
    addArchiveRootState(dir: string): string[] {
      const next = addArchiveRoot(appState, dir);
      options.stateStore.write(next);
      appState = next;
      return [...appState.archiveRoots];
    },
    removeArchiveRootState(dir: string): string[] {
      const next = removeArchiveRoot(appState, dir);
      options.stateStore.write(next);
      appState = next;
      return [...appState.archiveRoots];
    },
    videoPath: () => session?.videoPath() ?? null,
    attachExportRunner(runner: ExportRunnerPort | null): void {
      exportRunner = runner;
    },
    attachRenderQueue(queue: RenderQueue | null): void {
      renderQueue = queue;
    },
    attachPresetsStore(store: MapPresetsStore | null): void {
      presetsStore = store;
    },
    attachUpdates(nextUpdates: UpdateController | null): void {
      updates = nextUpdates;
    },
    markUpdateReady(): void {
      updateReady = true;
    },
    rememberPickedFile(filePath: string): void {
      appState = rememberOpenedFile(appState, filePath);
      options.stateStore.saveSafely(appState);
    },
    rememberedOpenDir(): string | undefined {
      const dir = appState.lastOpenDir;
      return dir && options.dirExists(dir) ? dir : undefined;
    },
    locale: currentLocale,
    translator: currentTranslator,
    sendToWindow,
    handleExportDone,
    handleRenderQueueItemDone,
    handleRenderQueueUpdate,
    getConfig: () => config,
  };
}
