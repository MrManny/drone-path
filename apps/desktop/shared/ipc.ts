import type { PointFramingSample } from 'drone-path-archive/gaze';
import { SHOTS_AT_POINT_SORTS } from 'drone-path-archive/point-shots';
import type { PointFramingOptions, ShotsAtPointOptions, ShotsAtPointSort } from 'drone-path-archive/point-shots';
import type { MediaType } from 'drone-path-archive/scanner';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import type { ClipSharpnessSample } from 'drone-path-core/sharpness';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import type { AppearanceSettings, ExportRequest, RenderConfig, SettingsPatch } from 'drone-path-engine/config';
import type { PrepareProgress, RecordingSummary } from 'drone-path-engine/pipeline';
import type { CaptureProgress } from 'drone-path-engine/render';
import type { CameraViewSample } from 'drone-path-engine/renderer/cameraview';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { StructuredError } from './errors.js';

export const REVIEW_TELEMETRY_PLACEMENTS = ['outside', 'footage', 'map'] as const;
export type ReviewTelemetryPlacement = (typeof REVIEW_TELEMETRY_PLACEMENTS)[number];
export const DEFAULT_REVIEW_TELEMETRY_PLACEMENT: ReviewTelemetryPlacement = 'outside';

export function isReviewTelemetryPlacement(value: unknown): value is ReviewTelemetryPlacement {
  return (
    typeof value === 'string' &&
    (REVIEW_TELEMETRY_PLACEMENTS as readonly string[]).includes(value)
  );
}

export const IPC_INVOKE_CHANNELS = {
  pickRecording: 'dronepath:pick',
  getSession: 'dronepath:session',
  loadReplayBuildings: 'dronepath:replay:buildings',
  cancelReplayBuildings: 'dronepath:replay:buildings:cancel',
  getLanguage: 'dronepath:language',
  saveLanguage: 'dronepath:language:save',
  getSettings: 'dronepath:settings',
  saveSettings: 'dronepath:settings:save',
  getReviewTelemetry: 'dronepath:review-telemetry',
  saveReviewTelemetry: 'dronepath:review-telemetry:save',
  getReviewTelemetryPlacement: 'dronepath:review-telemetry-placement',
  saveReviewTelemetryPlacement: 'dronepath:review-telemetry-placement:save',
  pickExportOutput: 'dronepath:export:pick-output',
  pickTrackOutput: 'dronepath:track:pick-output',
  saveTrack: 'dronepath:track:save',
  pickStillFrameOutput: 'dronepath:still:pick-output',
  saveStillFrame: 'dronepath:still:save',
  pickNleMarkersOutput: 'dronepath:nle:pick-output',
  saveNleMarkers: 'dronepath:nle:save',
  analyzeClipSharpness: 'dronepath:sharpness:analyze',
  cancelSharpnessAnalysis: 'dronepath:sharpness:cancel',
  startExport: 'dronepath:export:start',
  cancelExport: 'dronepath:export:cancel',
  revealExportOutput: 'dronepath:export:reveal',
  openExportOutput: 'dronepath:export:open',
  listMapPresets: 'dronepath:presets:list',
  saveMapPreset: 'dronepath:presets:save',
  deleteMapPreset: 'dronepath:presets:delete',
  pickRenderOutputDir: 'dronepath:render-queue:pick-dir',
  planBatchRender: 'dronepath:render-queue:plan',
  startBatchRender: 'dronepath:render-queue:start',
  cancelBatchRender: 'dronepath:render-queue:cancel',
  retryBatchRenderItem: 'dronepath:render-queue:retry-item',
  clearBatchRenderQueue: 'dronepath:render-queue:clear',
  getRenderQueue: 'dronepath:render-queue:state',
  getUpdateState: 'dronepath:update:state',
  restartToUpdate: 'dronepath:update:restart',
  closeWindow: 'dronepath:window:close',
  respondStopExport: 'dronepath:window:respond-stop-export',
  ackStopExport: 'dronepath:window:ack-stop-export',
  pickArchiveFolder: 'dronepath:archive:pick-folder',
  listArchiveRoots: 'dronepath:archive:roots',
  removeArchiveRoot: 'dronepath:archive:remove-root',
  scanArchive: 'dronepath:archive:scan',
  cancelArchiveScan: 'dronepath:archive:cancel-scan',
  queryArchive: 'dronepath:archive:query',
  queryArchiveClipPaths: 'dronepath:archive:query-clip-paths',
  archiveTagState: 'dronepath:archive:tag-state',
  editArchiveTag: 'dronepath:archive:edit-tag',
  setArchiveFlightName: 'dronepath:archive:set-flight-name',
  findArchiveAtPoint: 'dronepath:archive:find-at-point',
  findArchiveShotsAtPoint: 'dronepath:archive:find-shots-at-point',
  readArchivePointFraming: 'dronepath:archive:point-framing',
  openArchiveClip: 'dronepath:archive:open-clip',
  previewArchiveClip: 'dronepath:archive:preview-clip',
  revealArchiveClip: 'dronepath:archive:reveal-clip',
  pickArchiveExportOutput: 'dronepath:archive:pick-export-output',
  exportArchive: 'dronepath:archive:export',
  pruneArchiveOffline: 'dronepath:archive:prune-offline',
  resetArchiveIndex: 'dronepath:archive:reset-index',
  getAiAssistantConfig: 'dronepath:ai:config',
  pickAiAllowedFolder: 'dronepath:ai:pick-folder',
  removeAiAllowedFolder: 'dronepath:ai:remove-folder',
} as const;

export const IPC_EVENT_CHANNELS = {
  onExportCapture: 'dronepath:export:capture',
  onExportDone: 'dronepath:export:done',
  onRenderQueueUpdate: 'dronepath:render-queue:update',
  onPreparing: 'dronepath:preparing',
  onPrepareProgress: 'dronepath:preparing:progress',
  onUpdateReady: 'dronepath:update:ready',
  onUpdateRestartFailed: 'dronepath:update:restart-failed',
  onArchiveScanProgress: 'dronepath:archive:scan-progress',
  onSharpnessProgress: 'dronepath:sharpness:progress',
  onConfirmStopExport: 'dronepath:window:confirm-stop-export',
} as const;

export type InvokeMethodName = keyof typeof IPC_INVOKE_CHANNELS;
export type EventMethodName = keyof typeof IPC_EVENT_CHANNELS;
export type IpcInvokeChannel = (typeof IPC_INVOKE_CHANNELS)[InvokeMethodName];
export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[EventMethodName];

// Void push events carry no payload to renderer callbacks.
export const IPC_VOID_EVENT_KEYS: ReadonlySet<EventMethodName> = new Set<EventMethodName>([
  'onPreparing',
  'onUpdateReady',
  'onConfirmStopExport',
]);

export interface PageVideo {
  src: string;
  fps: number;
  frames: number;
  width: number;
  height: number;
}

export interface UiSession {
  fileName: string;
  filePath: string;
  mediaType?: MediaType;
  offline?: boolean;
  recordingDate?: string;
  scene: SceneData | null;
  altitude?: (number | null)[];
  replayAltitude?: number[];
  cameraView?: (CameraViewSample | null)[];
  shots?: KinematicShot[];
  sharpness?: Pick<ClipSharpnessSample, 'tSec' | 'sharpnessScore'>[];
  trackDistanceM?: number | null;
  maxAltitudeM?: number | null;
  fpsSpec?: { num: number; den: number; value: number; str: string };
  video: PageVideo;
  tileBase: string;
  bbox: Bbox | null;
  durationSec: number;
}

export interface PickRequest {
  settings: AppearanceSettings;
}

export type TreeSpecies = 'broadleaved' | 'needleleaved';

export interface ReplayTreeInstance {
  lon: number;
  lat: number;
  height: number;
  crown: number;
  species: TreeSpecies;
  variant: 0 | 1 | 2;
  yaw: number;
  tint: number;
}

export type ReplayBuildingData = FeatureCollection<Polygon | MultiPolygon>;
export type ReplayBuildingsResult = { ok: true; data: ReplayBuildingData; trees: ReplayTreeInstance[] }
  | { ok: false; reason: 'area' | 'unavailable' };

export interface TrackSaveRequest {
  outPath: string;
}

export interface StillFrameSaveRequest {
  outPath: string;
  tSec: number;
}

export const NLE_MARKER_FORMATS = ['csv', 'fcpxml'] as const;
export type NleMarkerFormat = (typeof NLE_MARKER_FORMATS)[number];

export interface NleMarkerInput {
  startSec: number;
  endSec: number;
  label: string;
  note?: string;
  color?: string;
}

export interface SaveNleMarkersRequest {
  outPath: string;
  format: NleMarkerFormat;
  markers: NleMarkerInput[];
}

export interface SharpnessProgress {
  clipPath: string;
  phase: 'running' | 'done' | 'canceled' | 'error';
  samples: number;
  currentSec?: number;
  durationSec?: number;
}

export type AnalyzeSharpnessResult =
  | { ok: true; samples: Pick<ClipSharpnessSample, 'tSec' | 'sharpnessScore'>[]; cached: boolean }
  | IpcCanceled
  | IpcFailure;

export type IpcFailure = { ok: false; canceled?: false } & StructuredError;
export interface IpcCanceled {
  ok: false;
  canceled: true;
}

export type IpcAck = { ok: true } | IpcFailure;
export type PickResult = { ok: true } | IpcCanceled | IpcFailure;
export type PickOutputResult =
  | { ok: true; path: string; exists?: boolean }
  | IpcCanceled
  | IpcFailure;

export interface ExportOutputPayload {
  out: string;
}

export interface UpdateState {
  ready: boolean;
}

export interface LanguageSettings<TLocale extends string = string> {
  preference: string | null;
  locale: TLocale;
}

export type SaveLanguageResult<TLocale extends string = string> =
  | (LanguageSettings<TLocale> & { ok: true })
  | IpcFailure;

export type ExportOutcome =
  | { status: 'ok'; summary: RecordingSummary }
  | ({ status: 'error' } & StructuredError)
  | { status: 'canceled' };

export const SIDECAR_TRACK_FORMATS = ['none', 'gpx', 'kml', 'kmz', 'geojson'] as const;
export type SidecarTrackFormat = (typeof SIDECAR_TRACK_FORMATS)[number];

export interface MapPresetDto {
  id: string;
  name: string;
  builtIn: boolean;
  settings: SettingsPatch;
}

export interface SaveMapPresetRequest {
  name: string;
  settings: SettingsPatch;
}

export type SaveMapPresetResult = { ok: true; preset: MapPresetDto; presets: MapPresetDto[] } | IpcFailure;
export type DeleteMapPresetResult = { ok: true; presets: MapPresetDto[] } | IpcFailure;

export type RenderQueueItemStatus = 'queued' | 'rendering' | 'done' | 'error' | 'canceled';

export interface RenderQueueItemDto {
  id: string;
  clipPath: string;
  fileName: string;
  outPath: string;
  sidecarPath: string | null;
  status: RenderQueueItemStatus;
  fraction: number;
  doneFrames?: number;
  totalFrames?: number;
  error?: StructuredError;
}

export interface RenderQueueStateDto {
  running: boolean;
  canceling: boolean;
  outDir: string | null;
  items: RenderQueueItemDto[];
}

export interface BatchRenderRequest {
  clipPaths: string[];
  outDir: string | null;
  sidecarTrackFormat: SidecarTrackFormat;
  config: RenderConfig;
}

export interface BatchRenderPlanItem {
  clipPath: string;
  fileName: string;
  outPath: string;
  sidecarPath: string | null;
}

export interface BatchRenderPlan {
  outDir: string;
  items: BatchRenderPlanItem[];
  existingPaths: string[];
}

export type PlanBatchRenderResult = ({ ok: true } & BatchRenderPlan) | IpcFailure;
export type PickRenderOutputDirResult = { ok: true; dir: string } | IpcCanceled | IpcFailure;

export type ArchiveAvailability = 'online' | 'offline';
export type ArchiveMediaType = MediaType;
export type ArchiveScanStatus = 'ok' | 'no-telemetry' | 'no-gps' | 'error';

export interface ArchiveTrackPoint {
  lat: number;
  lon: number;
  tSec: number;
}

export interface ArchiveClipDto {
  path: string;
  mediaType: MediaType;
  size: number | null;
  mtimeMs: number | null;
  status: ArchiveScanStatus;
  availability: ArchiveAvailability;
  posterId?: string;
  tags?: string[];
  video: {
    fps: { num: number; den: number; value: number; str: string };
    frames: number;
    width: number;
    height: number;
    durationSec: number | null;
  } | null;
  cameraCreationTime: string | null;
  telemetry: {
    source: string;
    method: string;
    fixCount: number;
    noLock: number;
    trackDistanceM: number;
  } | null;
  bbox: Bbox | null;
  track: ArchiveTrackPoint[][];
  error: string | null;
}

export interface ArchiveFlightClipDto extends ArchiveClipDto {
  splitFromKey: string | null;
}

export interface ArchiveFlightDto {
  flightId: string;
  name?: string;
  clips: ArchiveFlightClipDto[];
  startMs?: number | null;
}

export interface ArchiveQueryFilters {
  bbox?: Bbox;
  afterMs?: number;
  beforeMs?: number;
  minDistanceM?: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  hasGps?: boolean;
  query?: string;
  availability?: ArchiveAvailability;
  mediaType?: MediaType;
  segmentType?: ShotType;
  minSmoothness?: number;
  folderRoot?: string;
  flightId?: string;
  detail?: 'overview' | 'full';
}

export const ARCHIVE_EXPORT_FORMATS = ['gpx', 'geojson', 'kml', 'kmz', 'html'] as const;
export type ArchiveExportFormat = (typeof ARCHIVE_EXPORT_FORMATS)[number];

export interface ArchiveExportRequest {
  outPath: string;
  format: ArchiveExportFormat;
  filters?: ArchiveQueryFilters;
  flightIds?: string[];
  clipPaths?: string[];
  redactLaunchM?: number;
  includeGaze?: boolean;
  offline?: boolean;
}

export interface ArchiveQueryResult {
  flights: ArchiveFlightDto[];
  totalCount: number;
  offlineCount: number;
  offlineRoots?: string[];
}

export interface ArchiveTagEdit {
  path: string;
  operation: 'add' | 'remove';
  tag: string;
}

export interface ArchiveFlightNameEdit {
  flightId: string;
  name: string | null;
}

export interface ArchiveNearHit {
  clip: ArchiveClipDto;
  tSec: number;
  distanceM: number;
  matchType: 'track' | 'gaze';
  footprint?: GroundFootprint;
}

export const ARCHIVE_SHOTS_SORT_VALUES = SHOTS_AT_POINT_SORTS;
export type ArchiveShotsAtPointSort = ShotsAtPointSort;
export type ArchiveShotsAtPointOptions = ShotsAtPointOptions;

export interface ArchivePointShotMatch {
  clip: ArchiveClipDto;
  clipKey: string;
  availability: ArchiveAvailability;
  posterId?: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  motionType: ShotType;
  smoothness: number;
  meanCenterDistancePct: number | null;
  framingStability: number | null;
  closestSampleTimeSec: number | null;
  footprint?: GroundFootprint;
}

export type ArchivePointFramingOptions = PointFramingOptions;
export type ArchivePointFramingSample = PointFramingSample;

export interface ArchiveScanErrorItem {
  path: string;
  message: string;
}

export interface ArchiveScanProgress {
  phase: 'scanning' | 'done' | 'canceled' | 'error';
  scanned: number;
  total?: number;
  currentPath?: string;
  rootPath?: string;
  okCount?: number;
  noGpsCount?: number;
  errorCount?: number;
  errors?: ArchiveScanErrorItem[];
  status: 'running' | 'done' | 'canceled' | 'error';
}

export interface OpenArchiveClipRequest {
  path: string;
  settings: AppearanceSettings;
  seekSec?: number;
}

export type ArchivePickFolderResult =
  | { ok: true; root: string; roots: string[] }
  | IpcCanceled
  | IpcFailure;

export type ArchiveRemoveRootResult = { ok: true; roots: string[] } | IpcFailure;
export type ArchiveScanResult = { ok: true; scanned: number } | IpcFailure;
export type ArchivePruneOfflineResult = { ok: true; removed: number } | IpcFailure;

export interface AiAssistantLauncher {
  command: string;
  baseArgs: string[];
  archiveDb?: string;
}

export interface AiAssistantConfig {
  allowedFolders: string[];
  launcher: AiAssistantLauncher;
}

export type AiPickFolderResult =
  | { ok: true; folder: string; allowedFolders: string[] }
  | IpcCanceled
  | IpcFailure;

export type AiRemoveFolderResult =
  | { ok: true; allowedFolders: string[] }
  | IpcFailure;

export interface IpcInvokeMap<TLocale extends string = string> {
  [IPC_INVOKE_CHANNELS.pickRecording]: {
    args: [request: PickRequest];
    result: PickResult;
  };
  [IPC_INVOKE_CHANNELS.getSession]: {
    args: [];
    result: UiSession | null;
  };
  [IPC_INVOKE_CHANNELS.loadReplayBuildings]: {
    args: [id: string, bounds: Bbox];
    result: ReplayBuildingsResult;
  };
  [IPC_INVOKE_CHANNELS.cancelReplayBuildings]: {
    args: [id: string];
    result: void;
  };
  [IPC_INVOKE_CHANNELS.getLanguage]: {
    args: [];
    result: LanguageSettings<TLocale>;
  };
  [IPC_INVOKE_CHANNELS.saveLanguage]: {
    args: [preference: TLocale | null];
    result: SaveLanguageResult<TLocale>;
  };
  [IPC_INVOKE_CHANNELS.getSettings]: {
    args: [];
    result: RenderConfig;
  };
  [IPC_INVOKE_CHANNELS.saveSettings]: {
    args: [patch: SettingsPatch];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.getReviewTelemetry]: {
    args: [];
    result: boolean;
  };
  [IPC_INVOKE_CHANNELS.saveReviewTelemetry]: {
    args: [show: boolean];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.getReviewTelemetryPlacement]: {
    args: [];
    result: ReviewTelemetryPlacement;
  };
  [IPC_INVOKE_CHANNELS.saveReviewTelemetryPlacement]: {
    args: [placement: ReviewTelemetryPlacement];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.pickExportOutput]: {
    args: [clipPath?: string];
    result: PickOutputResult;
  };
  [IPC_INVOKE_CHANNELS.pickTrackOutput]: {
    args: [];
    result: PickOutputResult;
  };
  [IPC_INVOKE_CHANNELS.saveTrack]: {
    args: [request: TrackSaveRequest];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.pickStillFrameOutput]: {
    args: [tSec: number];
    result: PickOutputResult;
  };
  [IPC_INVOKE_CHANNELS.saveStillFrame]: {
    args: [request: StillFrameSaveRequest];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.pickNleMarkersOutput]: {
    args: [format: NleMarkerFormat];
    result: PickOutputResult;
  };
  [IPC_INVOKE_CHANNELS.saveNleMarkers]: {
    args: [request: SaveNleMarkersRequest];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.analyzeClipSharpness]: {
    args: [clipPath: string];
    result: AnalyzeSharpnessResult;
  };
  [IPC_INVOKE_CHANNELS.cancelSharpnessAnalysis]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.startExport]: {
    args: [request: ExportRequest, clipPath?: string];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.cancelExport]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.revealExportOutput]: {
    args: [payload: ExportOutputPayload];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.openExportOutput]: {
    args: [payload: ExportOutputPayload];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.listMapPresets]: {
    args: [];
    result: MapPresetDto[];
  };
  [IPC_INVOKE_CHANNELS.saveMapPreset]: {
    args: [request: SaveMapPresetRequest];
    result: SaveMapPresetResult;
  };
  [IPC_INVOKE_CHANNELS.deleteMapPreset]: {
    args: [id: string];
    result: DeleteMapPresetResult;
  };
  [IPC_INVOKE_CHANNELS.pickRenderOutputDir]: {
    args: [currentDir?: string | null];
    result: PickRenderOutputDirResult;
  };
  [IPC_INVOKE_CHANNELS.planBatchRender]: {
    args: [request: BatchRenderRequest];
    result: PlanBatchRenderResult;
  };
  [IPC_INVOKE_CHANNELS.startBatchRender]: {
    args: [request: BatchRenderRequest];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.cancelBatchRender]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.retryBatchRenderItem]: {
    args: [itemId: string];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.clearBatchRenderQueue]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.getRenderQueue]: {
    args: [];
    result: RenderQueueStateDto;
  };
  [IPC_INVOKE_CHANNELS.getUpdateState]: {
    args: [];
    result: UpdateState;
  };
  [IPC_INVOKE_CHANNELS.restartToUpdate]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.closeWindow]: {
    args: [];
    result: void;
  };
  [IPC_INVOKE_CHANNELS.respondStopExport]: {
    args: [stop: boolean];
    result: void;
  };
  [IPC_INVOKE_CHANNELS.ackStopExport]: {
    args: [];
    result: void;
  };
  [IPC_INVOKE_CHANNELS.pickArchiveFolder]: {
    args: [];
    result: ArchivePickFolderResult;
  };
  [IPC_INVOKE_CHANNELS.listArchiveRoots]: {
    args: [];
    result: string[];
  };
  [IPC_INVOKE_CHANNELS.removeArchiveRoot]: {
    args: [dir: string];
    result: ArchiveRemoveRootResult;
  };
  [IPC_INVOKE_CHANNELS.scanArchive]: {
    args: [roots?: string[]];
    result: ArchiveScanResult;
  };
  [IPC_INVOKE_CHANNELS.cancelArchiveScan]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.queryArchive]: {
    args: [filters?: ArchiveQueryFilters];
    result: ArchiveQueryResult;
  };
  [IPC_INVOKE_CHANNELS.queryArchiveClipPaths]: {
    args: [filters?: ArchiveQueryFilters];
    result: string[];
  };
  [IPC_INVOKE_CHANNELS.archiveTagState]: {
    args: [knownRevision?: number];
    result: { revision: number; suggestions?: string[] };
  };
  [IPC_INVOKE_CHANNELS.editArchiveTag]: {
    args: [edit: ArchiveTagEdit];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.setArchiveFlightName]: {
    args: [edit: ArchiveFlightNameEdit];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.findArchiveAtPoint]: {
    args: [point: LatLon, radiusM?: number, includeGaze?: boolean];
    result: ArchiveNearHit[];
  };
  [IPC_INVOKE_CHANNELS.findArchiveShotsAtPoint]: {
    args: [point: LatLon, options?: ArchiveShotsAtPointOptions];
    result: ArchivePointShotMatch[];
  };
  [IPC_INVOKE_CHANNELS.readArchivePointFraming]: {
    args: [clipPath: string, point: LatLon, options?: ArchivePointFramingOptions];
    result: ArchivePointFramingSample[];
  };
  [IPC_INVOKE_CHANNELS.openArchiveClip]: {
    args: [request: OpenArchiveClipRequest];
    result: PickResult;
  };
  [IPC_INVOKE_CHANNELS.previewArchiveClip]: {
    args: [request: OpenArchiveClipRequest];
    result: UiSession | null;
  };
  [IPC_INVOKE_CHANNELS.revealArchiveClip]: {
    args: [clipPath: string];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.pickArchiveExportOutput]: {
    args: [format?: ArchiveExportFormat];
    result: PickOutputResult;
  };
  [IPC_INVOKE_CHANNELS.exportArchive]: {
    args: [request: ArchiveExportRequest];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.pruneArchiveOffline]: {
    args: [];
    result: ArchivePruneOfflineResult;
  };
  [IPC_INVOKE_CHANNELS.resetArchiveIndex]: {
    args: [];
    result: IpcAck;
  };
  [IPC_INVOKE_CHANNELS.getAiAssistantConfig]: {
    args: [];
    result: AiAssistantConfig;
  };
  [IPC_INVOKE_CHANNELS.pickAiAllowedFolder]: {
    args: [];
    result: AiPickFolderResult;
  };
  [IPC_INVOKE_CHANNELS.removeAiAllowedFolder]: {
    args: [dir: string];
    result: AiRemoveFolderResult;
  };
}

export interface IpcEventMap {
  [IPC_EVENT_CHANNELS.onExportCapture]: CaptureProgress;
  [IPC_EVENT_CHANNELS.onExportDone]: ExportOutcome;
  [IPC_EVENT_CHANNELS.onRenderQueueUpdate]: RenderQueueStateDto;
  [IPC_EVENT_CHANNELS.onPreparing]: void;
  [IPC_EVENT_CHANNELS.onPrepareProgress]: PrepareProgress;
  [IPC_EVENT_CHANNELS.onUpdateReady]: void;
  [IPC_EVENT_CHANNELS.onUpdateRestartFailed]: StructuredError;
  [IPC_EVENT_CHANNELS.onArchiveScanProgress]: ArchiveScanProgress;
  [IPC_EVENT_CHANNELS.onSharpnessProgress]: SharpnessProgress;
  [IPC_EVENT_CHANNELS.onConfirmStopExport]: void;
}

export type AppBridge<TLocale extends string = string> = {
  [K in InvokeMethodName]: (
    ...args: IpcInvokeMap<TLocale>[(typeof IPC_INVOKE_CHANNELS)[K]]['args']
  ) => Promise<IpcInvokeMap<TLocale>[(typeof IPC_INVOKE_CHANNELS)[K]]['result']>;
} & {
  [K in EventMethodName]: (
    cb: IpcEventMap[(typeof IPC_EVENT_CHANNELS)[K]] extends void
      ? () => void
      : (payload: IpcEventMap[(typeof IPC_EVENT_CHANNELS)[K]]) => void,
  ) => () => void;
};
