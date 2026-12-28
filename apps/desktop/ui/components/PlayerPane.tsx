'use client';

import type { ReactNode, RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import type {
  ArchiveFlightDto,
  NleMarkerFormat,
  NleMarkerInput,
  ReviewTelemetryPlacement,
  SharpnessProgress,
  UiSession,
} from '../../shared/ipc.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import { usePlayerView } from '../hooks/usePlayerView.js';
import { useReplaceConfirm } from '../hooks/useReplaceConfirm.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { tryAppBridge, tryBridgeMethod } from '../lib/backend.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import { useTranslation } from '../lib/i18n.js';
import type { ReviewMapMode } from '../lib/layout.js';
import { ConfirmReplaceDialog } from './ConfirmReplaceDialog.js';
import { Notice } from './Notice.js';
import { PlayerHeader } from './PlayerHeader.js';
import { PlayerInspector } from './PlayerInspector.js';
import type { PlayerInspectorTab } from './PlayerInspector.js';
import { PlayerStage } from './PlayerStage.js';
import { TimelinePanel } from './TimelinePanel.js';
import { TransportBar } from './TransportBar.js';

const NARROW_SIDE_BY_SIDE_PX = 1040;

export interface PlayerPaneProps {
  session: UiSession;
  flight?: ArchiveFlightDto | null;
  mapMode: ReviewMapMode;
  onChangeMapMode?: (mode: ReviewMapMode) => void;
  onReturnToAtlas?: () => void;
  onSelectClip?: (clipPath: string) => void;
  onOpenRecording?: () => void;
  onExportTelemetry?: () => void;
  inspectorRequest?: { tab: PlayerInspectorTab; nonce: number } | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  initialSeekSec?: number;
  referencePoint?: LatLon | null;
  highlightRange?: TimelineInitialRange | null;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
  notice: ReactNode;
  dispatch: (action: HotkeyAction) => void;
  controlsRef: RefObject<PlayerViewControls | null>;
  modalOpen?: boolean;
  active?: boolean;
}

export function PlayerPane({
  session,
  flight = null,
  mapMode,
  onChangeMapMode,
  onReturnToAtlas,
  onSelectClip,
  onOpenRecording,
  onExportTelemetry,
  inspectorRequest = null,
  settings,
  onSettingsChange,
  initialSeekSec,
  referencePoint,
  highlightRange,
  showTelemetry,
  telemetryPlacement,
  cameraViewEnabled,
  onToggleCameraView,
  notice,
  dispatch,
  controlsRef,
  modalOpen = false,
  active = true,
}: PlayerPaneProps) {
  const t = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrowWindow, setNarrowWindow] = useState(false);
  const [inspectorState, setInspectorState] = useState<{
    open: boolean;
    tab: PlayerInspectorTab;
  }>(() => ({
    open: inspectorRequest !== null && inspectorRequest.nonce > 0,
    tab: inspectorRequest?.tab ?? 'shots',
  }));
  const [appliedInspectorNonce, setAppliedInspectorNonce] = useState(inspectorRequest?.nonce ?? 0);
  if (inspectorRequest && inspectorRequest.nonce !== appliedInspectorNonce) {
    setAppliedInspectorNonce(inspectorRequest.nonce);
    setInspectorState({ open: true, tab: inspectorRequest.tab });
  }
  const activeInspectorTab: PlayerInspectorTab | null = inspectorState.open
    ? inspectorState.tab
    : null;
  const handleToggleInspectorTab = useCallback((tab: PlayerInspectorTab) => {
    setInspectorState((prev) =>
      prev.open && prev.tab === tab ? { open: false, tab } : { open: true, tab },
    );
  }, []);
  const handleSelectInspectorTab = useCallback((tab: PlayerInspectorTab) => {
    setInspectorState((prev) => (prev.tab === tab ? prev : { ...prev, tab }));
  }, []);
  const [sharpnessOverride, setSharpnessOverride] = useState<UiSession['sharpness']>(undefined);
  const [sharpnessProgress, setSharpnessProgress] = useState<SharpnessProgress | null>(null);
  const [savingStill, setSavingStill] = useState(false);
  const [exportingNle, setExportingNle] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null,
  );
  const { promptPath: replacePromptPath, confirmReplace, answerReplace } = useReplaceConfirm();

  useEffect(() => {
    if (!replacePromptPath) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        answerReplace(false);
        return;
      }
      if (event.key !== 'Tab' && event.key !== 'Enter' && event.key !== ' ') {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [answerReplace, replacePromptPath]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const sync = (width: number) => {
      if (width > 0) setNarrowWindow(width < NARROW_SIDE_BY_SIDE_PX);
    };
    sync(el.getBoundingClientRect().width);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? el.getBoundingClientRect().width;
      sync(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge?.onSharpnessProgress) return;
    return bridge.onSharpnessProgress((progress) => {
      if (progress.clipPath === session.filePath) {
        setSharpnessProgress(progress);
      }
    });
  }, [session.filePath]);

  const effectiveMapMode: ReviewMapMode =
    narrowWindow && mapMode === 'sidebar' ? 'pip' : mapMode;

  const view = usePlayerView({
    session,
    sharpnessOverride,
    mapMode: effectiveMapMode,
    settings,
    onSettingsChange,
    initialSeekSec,
    referencePoint,
    highlightRange,
    showTelemetry,
    telemetryPlacement,
    cameraViewEnabled,
    onToggleCameraView,
    onOpenRecording,
    modalOpen: modalOpen || replacePromptPath !== null,
    active,
  });

  useLayoutEffect(() => {
    controlsRef.current = view.controls;
    return () => {
      if (controlsRef.current === view.controls) {
        controlsRef.current = null;
      }
    };
  });

  const handleSaveStillFrame = useCallback(async () => {
    const pick = tryBridgeMethod('pickStillFrameOutput');
    const save = tryBridgeMethod('saveStillFrame');
    if (!pick || !save) return;
    setSavingStill(true);
    setActionNotice(null);
    try {
      const tSec =
        session.video.fps > 0 ? view.stageProps.frame.get() / session.video.fps : 0;
      const picked = await pick(tSec);
      if (!picked.ok) return;
      if (picked.exists && !(await confirmReplace(picked.path))) return;
      const saved = await save({ outPath: picked.path, tSec });
      if (saved.ok) {
        setActionNotice({ kind: 'info', text: t('playerPane.stillSaved') });
      } else {
        setActionNotice({ kind: 'error', text: t('playerPane.stillFailed') });
      }
    } finally {
      setSavingStill(false);
    }
  }, [confirmReplace, session.video.fps, t, view.stageProps.frame]);

  const handleExportNleMarkers = useCallback(
    async (format: NleMarkerFormat, markers: NleMarkerInput[]) => {
      const pick = tryBridgeMethod('pickNleMarkersOutput');
      const save = tryBridgeMethod('saveNleMarkers');
      if (!pick || !save || markers.length === 0) return;
      setExportingNle(true);
      setActionNotice(null);
      try {
        const picked = await pick(format);
        if (!picked.ok) return;
        if (picked.exists && !(await confirmReplace(picked.path))) return;
        const saved = await save({ outPath: picked.path, format, markers });
        if (saved.ok) {
          setActionNotice({ kind: 'info', text: t('playerPane.nleExported') });
        } else {
          setActionNotice({ kind: 'error', text: t('playerPane.nleExportFailed') });
        }
      } finally {
        setExportingNle(false);
      }
    },
    [confirmReplace, t],
  );

  const handleAnalyzeSharpness = useCallback(async () => {
    const analyze = tryBridgeMethod('analyzeClipSharpness');
    if (!analyze) return;
    setActionNotice(null);
    const result = await analyze(session.filePath);
    if (result.ok) {
      setSharpnessOverride(result.samples);
      setSharpnessProgress(null);
    } else if (!('canceled' in result && result.canceled)) {
      setSharpnessProgress(null);
      setActionNotice({ kind: 'error', text: t('playerPane.sharpnessFailed') });
    } else {
      setSharpnessProgress(null);
    }
  }, [session.filePath, t]);

  const handleCancelSharpness = useCallback(() => {
    const cancel = tryBridgeMethod('cancelSharpnessAnalysis');
    if (cancel) void cancel();
  }, []);

  const handleSeekToSec = useCallback(
    (sec: number) => {
      if (session.video.fps > 0) {
        view.controls.scrubTo(Math.round(sec * session.video.fps));
      }
    },
    [session.video.fps, view.controls],
  );

  const combinedNotice = (
    <>
      {notice}
      {actionNotice ? (
        <Notice
          tone={actionNotice.kind === 'error' ? 'danger' : 'info'}
          onDismiss={() => setActionNotice(null)}
        >
          {actionNotice.text}
        </Notice>
      ) : null}
    </>
  );

  const isPhoto = session.mediaType === 'photo';

  return (
    <div ref={rootRef} className="explorer-player" style={view.mainStyle}>
      <PlayerHeader
        fileName={session.fileName}
        filePath={session.filePath}
        flight={flight}
        onReturnToAtlas={onReturnToAtlas}
        onSelectClip={onSelectClip}
        mapMode={mapMode}
        effectiveMapMode={effectiveMapMode}
        narrowWindow={narrowWindow}
        hasMap={session.scene !== null}
        onChangeMapMode={onChangeMapMode}
        activeInspectorTab={isPhoto ? null : activeInspectorTab}
        onToggleInspectorTab={isPhoto ? undefined : handleToggleInspectorTab}
      />
      <div className="player-workspace-body">
        <div className="player-main-column">
          <PlayerStage
            {...view.stageProps}
            isPhoto={isPhoto}
            notice={combinedNotice}
            dispatch={dispatch}
            onSaveStillFrame={isPhoto ? undefined : handleSaveStillFrame}
            savingStill={savingStill}
          />
          {!isPhoto ? (
            <>
              <TransportBar
                dispatch={dispatch}
                {...view.transport}
                onSaveStillFrame={handleSaveStillFrame}
                savingStill={savingStill}
              />
              <TimelinePanel
                {...view.timeline}
                sharpnessProgress={sharpnessProgress}
                onAnalyzeSharpness={handleAnalyzeSharpness}
                onCancelSharpness={handleCancelSharpness}
              />
            </>
          ) : null}
        </div>
        {!isPhoto ? (
          <div
            hidden={!inspectorState.open}
            style={inspectorState.open ? { display: 'contents' } : { display: 'none' }}
          >
            <PlayerInspector
              key={session.filePath}
              session={session}
              flight={flight}
              settings={settings}
              onSettingsChange={onSettingsChange}
              frame={view.stageProps.frame}
              onSeekToSec={handleSeekToSec}
              onExportNleMarkers={handleExportNleMarkers}
              exportingNle={exportingNle}
              onExportTelemetry={onExportTelemetry}
              activeTab={inspectorState.tab}
              onSelectTab={handleSelectInspectorTab}
              requestedTab={inspectorRequest?.tab}
              requestedTabNonce={inspectorRequest?.nonce}
            />
          </div>
        ) : null}
      </div>
      {replacePromptPath ? (
        <ConfirmReplaceDialog path={replacePromptPath} onAnswer={answerReplace} />
      ) : null}
    </div>
  );
}
