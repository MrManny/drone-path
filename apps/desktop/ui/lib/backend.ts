import { codedDesktopError } from '../../shared/errors.js';
import type {
  AiAssistantConfig,
  AiAssistantLauncher,
  AiPickFolderResult,
  AiRemoveFolderResult,
  AppBridge as SharedAppBridge,
  ArchiveAvailability,
  ArchiveClipDto,
  ArchiveExportFormat,
  ArchiveExportRequest,
  ArchiveFlightClipDto,
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchivePickFolderResult,
  ArchivePointFramingOptions,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchivePruneOfflineResult,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveRemoveRootResult,
  ArchiveScanProgress,
  ArchiveScanResult,
  ArchiveScanStatus,
  ArchiveShotsAtPointOptions,
  ArchiveShotsAtPointSort,
  ArchiveTrackPoint,
  ExportOutcome,
  ExportOutputPayload,
  InvokeMethodName,
  IpcAck,
  OpenArchiveClipRequest,
  PickOutputResult,
  PickRequest,
  PickResult,
  ReviewTelemetryPlacement,
  TrackSaveRequest,
  UiSession,
  UpdateState,
} from '../../shared/ipc.js';
import type { Locale } from '../../shared/desktop-i18n/loader.js';

export type {
  AiAssistantConfig,
  AiAssistantLauncher,
  AiPickFolderResult,
  AiRemoveFolderResult,
  ArchiveAvailability,
  ArchiveClipDto,
  ArchiveExportFormat,
  ArchiveExportRequest,
  ArchiveFlightClipDto,
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchivePickFolderResult,
  ArchivePointFramingOptions,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchivePruneOfflineResult,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveRemoveRootResult,
  ArchiveScanProgress,
  ArchiveScanResult,
  ArchiveScanStatus,
  ArchiveShotsAtPointOptions,
  ArchiveShotsAtPointSort,
  ArchiveTrackPoint,
  ExportOutcome,
  ExportOutputPayload,
  IpcAck,
  OpenArchiveClipRequest,
  PickOutputResult,
  PickRequest,
  PickResult,
  ReviewTelemetryPlacement,
  TrackSaveRequest,
  UiSession,
  UpdateState,
};
export type ExportAck = IpcAck;

export type AppBridge = SharedAppBridge<Locale>;

declare global {
  interface Window {
    dronepath?: AppBridge;
  }
}

export function tryAppBridge(): AppBridge | null {
  return window.dronepath ?? null;
}

export function appBridge(): AppBridge {
  const bridge = tryAppBridge();
  if (!bridge) throw codedDesktopError('APP_BRIDGE_UNAVAILABLE', 'app bridge unavailable');
  return bridge;
}

export type BridgeArgs<K extends InvokeMethodName> = Parameters<AppBridge[K]>;
export type BridgeResult<K extends InvokeMethodName> = Awaited<ReturnType<AppBridge[K]>>;

/** Returns the bridge method bound to the bridge, or null when the bridge lacks that capability. */
export function tryBridgeMethod<K extends InvokeMethodName>(
  name: K,
): ((...args: BridgeArgs<K>) => Promise<BridgeResult<K>>) | null {
  const bridge = tryAppBridge();
  const method: unknown = bridge?.[name];
  if (typeof method !== 'function') return null;
  return (...args) => Reflect.apply(method, bridge, args) as Promise<BridgeResult<K>>;
}
