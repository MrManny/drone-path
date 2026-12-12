'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import { DEFAULT_CONFIG, settingsPatchOf } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import {
  DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  isReviewTelemetryPlacement,
} from '../../shared/ipc.js';
import type { ArchiveClipDto, PickResult, ReviewTelemetryPlacement } from '../../shared/ipc.js';
import { ArchiveWorkspace } from '../components/ArchiveWorkspace.js';
import type { LoadedPlayerSession } from '../components/ArchiveWorkspace.js';
import { ModalHost } from '../components/ModalHost.js';
import { useAppModals } from '../hooks/useAppModals.js';
import { useArchiveWorkspace } from '../hooks/useArchiveWorkspace.js';
import { useLanguageSettings } from '../hooks/useLanguageSettings.js';
import { usePersistedPreference } from '../hooks/usePersistedPreference.js';
import type { PersistedPreference } from '../hooks/usePersistedPreference.js';
import { appBridge, tryAppBridge } from '../lib/backend.js';
import { LanguageProvider } from '../lib/i18n.js';
import { normalizeZoom, resetZoom } from '../lib/mapzoom.js';
import { pickRecordingFlow } from '../lib/pickflow.js';
import { pickReducer } from '../lib/pickstate.js';

const SETTINGS_PREFERENCE: PersistedPreference<RenderConfig> = {
  initial: DEFAULT_CONFIG,
  load: (bridge) => bridge.getSettings(),
  // Stored settings may predate the Zoom field rule (#271).
  accept: normalizeZoom,
  save: (bridge, next) => bridge.saveSettings(settingsPatchOf(next)),
};

const REVIEW_TELEMETRY_PREFERENCE: PersistedPreference<boolean> = {
  initial: true,
  load: (bridge) => bridge.getReviewTelemetry?.(),
  accept: (loaded) => (typeof loaded === 'boolean' ? loaded : undefined),
  save: (bridge, next) => bridge.saveReviewTelemetry?.(next),
};

const REVIEW_TELEMETRY_PLACEMENT_PREFERENCE: PersistedPreference<ReviewTelemetryPlacement, unknown> = {
  initial: DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  load: (bridge) => bridge.getReviewTelemetryPlacement?.(),
  accept: (loaded) => (isReviewTelemetryPlacement(loaded) ? loaded : undefined),
  save: (bridge, next) => bridge.saveReviewTelemetryPlacement?.(next),
};

export default function Page() {
  const [pickState, dispatch] = useReducer(pickReducer, { kind: 'idle' });
  const [loaded, setLoaded] = useState<LoadedPlayerSession | null>(null);
  const [settings, handleSettingsChange, setSettings] = usePersistedPreference(SETTINGS_PREFERENCE);
  const [reviewTelemetry, changeReviewTelemetry] = usePersistedPreference(REVIEW_TELEMETRY_PREFERENCE);
  const [reviewTelemetryPlacement, handleChangeReviewTelemetryPlacement] = usePersistedPreference(
    REVIEW_TELEMETRY_PLACEMENT_PREFERENCE,
  );
  const modals = useAppModals();
  const language = useLanguageSettings();
  const { dialogs, openExport, openTrackSave, resetForRecording } = modals;
  const { dispatchDialog } = dialogs;
  const nextId = useRef(0);
  const picking = useRef(false);
  const openAttemptRef = useRef(0);
  const archive = useArchiveWorkspace();

  const handleToggleReviewTelemetry = useCallback(() => {
    changeReviewTelemetry(!reviewTelemetry);
  }, [changeReviewTelemetry, reviewTelemetry]);

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge) return;
    const offPreparing = bridge.onPreparing?.(() => dispatch({ type: 'preparing' }));
    const offProgress = bridge.onPrepareProgress?.((progress) =>
      dispatch({ type: 'progress', progress }),
    );
    return () => {
      offPreparing?.();
      offProgress?.();
    };
  }, []);

  const openWith = useCallback(
    (
      openFn: (openSettings: RenderConfig) => Promise<PickResult>,
      initialSeekSec?: number,
      referencePoint?: LatLon,
    ) => {
      if (picking.current) return;
      picking.current = true;
      const attempt = ++openAttemptRef.current;
      dispatch({ type: 'pick' });
      // A freshly opened recording always prepares and opens at auto-fit zoom (#270).
      const openSettings = { ...settings, zoom: 0 };
      void (async () => {
        try {
          const event = await pickRecordingFlow(
            {
              pickRecording: () => openFn(openSettings),
              getSession: () => appBridge().getSession(),
            },
            (session) => {
              if (attempt !== openAttemptRef.current) return;
              nextId.current += 1;
              setLoaded({
                id: nextId.current,
                value: session,
                initialSeekSec,
                ...(referencePoint ? { referencePoint } : {}),
              });
              setSettings((prev) => resetZoom(prev));
              resetForRecording();
            },
          );
          if (attempt !== openAttemptRef.current) return;
          dispatch(event);
        } finally {
          if (attempt === openAttemptRef.current) {
            picking.current = false;
          }
        }
      })();
    },
    [settings, resetForRecording, setSettings],
  );

  const handlePick = useCallback(() => {
    openWith((openSettings) =>
      appBridge().pickRecording({ settings: settingsPatchOf(openSettings) }),
    );
  }, [openWith]);

  const handleOpenArchiveClip = useCallback(
    (clipPath: string, seekSec?: number, referencePoint?: LatLon) => {
      openWith(
        (openSettings) =>
          appBridge().openArchiveClip({
            path: clipPath,
            settings: settingsPatchOf(openSettings),
            ...(seekSec !== undefined ? { seekSec } : {}),
          }),
        seekSec,
        referencePoint,
      );
    },
    [openWith],
  );

  const handleOpenFolder = useCallback(() => {
    void archive.addFolder();
  }, [archive]);

  const handleBackToMap = useCallback(() => {
    openAttemptRef.current += 1;
    picking.current = false;
    setLoaded(null);
    resetForRecording();
    dispatch({ type: 'reset' });
  }, [resetForRecording]);

  const handleExportArchiveClip = useCallback(
    (clip: ArchiveClipDto) => {
      if (picking.current) return;
      openExport(settings, clip);
    },
    [openExport, settings],
  );

  const dismissOpen = useCallback(() => dispatch({ type: 'dismiss' }), []);
  const openHelp = useCallback(() => dispatchDialog({ type: 'openHelp' }), [dispatchDialog]);
  const openUpdate = useCallback(() => dispatchDialog({ type: 'openUpdate' }), [dispatchDialog]);

  // Exit closes the window through the app shell's close path, so a running
  // export still gets its confirmation prompt.
  const handleExit = useCallback(() => {
    void tryAppBridge()
      ?.closeWindow()
      .catch(() => {});
  }, []);

  return (
    <LanguageProvider locale={language.locale}>
      <ArchiveWorkspace
        archive={archive}
        locale={language.locale}
        loaded={loaded}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        reviewTelemetry={reviewTelemetry}
        onToggleReviewTelemetry={handleToggleReviewTelemetry}
        reviewTelemetryPlacement={reviewTelemetryPlacement}
        onChangeReviewTelemetryPlacement={handleChangeReviewTelemetryPlacement}
        openState={pickState}
        onOpen={handlePick}
        onOpenFolder={handleOpenFolder}
        onOpenClip={handleOpenArchiveClip}
        onBackToMap={handleBackToMap}
        onExportMapVideo={handleExportArchiveClip}
        onExportVideo={() => openExport(settings)}
        onExportTelemetry={openTrackSave}
        onHelp={openHelp}
        onOpenUpdate={modals.update.phase === 'idle' ? undefined : openUpdate}
        onExit={handleExit}
        onDismissOpenState={dismissOpen}
        dialogs={dialogs}
      />
      <ModalHost
        modals={modals}
        session={loaded?.value ?? null}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        language={language}
        folders={{
          roots: archive.roots,
          offlineRoots: archive.offlineRoots,
          offlineCount: archive.offlineCount,
          scanning: archive.scanning,
          pruning: archive.pruning,
          lastPrunedCount: archive.lastPrunedCount,
          scanProgress: archive.scanProgress,
          error: archive.error,
          onAddFolder: handleOpenFolder,
          onRemoveFolder: (dir) => void archive.removeFolder(dir),
          onRescan: () => void archive.rescan(),
          onCancelScan: () => void archive.cancelScan(),
          onPruneOffline: archive.pruneOffline,
          onDismissPruneStatus: archive.dismissPruneStatus,
          onDismissError: archive.dismissError,
        }}
      />
    </LanguageProvider>
  );
}
