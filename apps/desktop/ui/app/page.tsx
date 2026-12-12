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
import { appBridge, tryAppBridge } from '../lib/backend.js';
import { LanguageProvider } from '../lib/i18n.js';
import { normalizeZoom, resetZoom } from '../lib/mapzoom.js';
import { pickRecordingFlow } from '../lib/pickflow.js';
import { pickReducer } from '../lib/pickstate.js';

export default function Page() {
  const [pickState, dispatch] = useReducer(pickReducer, { kind: 'idle' });
  const [loaded, setLoaded] = useState<LoadedPlayerSession | null>(null);
  const [settings, setSettings] = useState<RenderConfig>(DEFAULT_CONFIG);
  const [reviewTelemetry, setReviewTelemetry] = useState(true);
  const [reviewTelemetryPlacement, setReviewTelemetryPlacement] = useState<ReviewTelemetryPlacement>(
    DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  );
  const modals = useAppModals();
  const language = useLanguageSettings();
  const { dialogs, openExport, openTrackSave, resetForRecording } = modals;
  const { dispatchDialog } = dialogs;
  const nextId = useRef(0);
  const picking = useRef(false);
  const openAttemptRef = useRef(0);
  const settingsVersion = useRef(0);
  const reviewTelemetryVersion = useRef(0);
  const reviewTelemetryPlacementVersion = useRef(0);
  const archive = useArchiveWorkspace();

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge) return;
    let cancelled = false;
    const version = settingsVersion.current;
    void (async () => {
      try {
        const resolved = await bridge.getSettings();
        // Stored settings may predate the Zoom field rule (#271).
        if (!cancelled && settingsVersion.current === version) {
          setSettings(normalizeZoom(resolved));
        }
      } catch {
        // Keep defaults if loading settings fails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge?.getReviewTelemetry) return;
    let cancelled = false;
    const version = reviewTelemetryVersion.current;
    void (async () => {
      try {
        const resolved = await bridge.getReviewTelemetry();
        if (!cancelled && reviewTelemetryVersion.current === version && typeof resolved === 'boolean') {
          setReviewTelemetry(resolved);
        }
      } catch {
        // Keep default (true) if loading preference fails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge?.getReviewTelemetryPlacement) return;
    let cancelled = false;
    const version = reviewTelemetryPlacementVersion.current;
    void (async () => {
      try {
        const resolved = await bridge.getReviewTelemetryPlacement();
        if (
          !cancelled &&
          reviewTelemetryPlacementVersion.current === version &&
          isReviewTelemetryPlacement(resolved)
        ) {
          setReviewTelemetryPlacement(resolved);
        }
      } catch {
        // Keep default ('outside') if loading preference fails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSettingsChange = useCallback((next: RenderConfig) => {
    settingsVersion.current += 1;
    setSettings(next);
    void tryAppBridge()
      ?.saveSettings(settingsPatchOf(next))
      .catch(() => {});
  }, []);

  const handleToggleReviewTelemetry = useCallback(() => {
    reviewTelemetryVersion.current += 1;
    setReviewTelemetry((prev) => {
      const next = !prev;
      void tryAppBridge()
        ?.saveReviewTelemetry?.(next)
        .catch(() => {});
      return next;
    });
  }, []);

  const handleChangeReviewTelemetryPlacement = useCallback((next: ReviewTelemetryPlacement) => {
    reviewTelemetryPlacementVersion.current += 1;
    setReviewTelemetryPlacement(next);
    void tryAppBridge()
      ?.saveReviewTelemetryPlacement?.(next)
      .catch(() => {});
  }, []);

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
    [settings, resetForRecording],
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
