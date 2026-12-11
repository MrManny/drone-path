'use client';

import type { CSSProperties, RefObject } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type { ReviewTelemetryPlacement, UiSession } from '../../shared/ipc.js';
import type { LiveHudSource } from '../lib/stripreadout.js';
import type { PlaybackActionHandlers } from '../hooks/usePlayerHotkeys.js';
import type { StageLayout } from '../lib/layout.js';
import type { PipRect } from '../lib/piplayout.js';
import { stepPinnedZoom } from '../lib/mapzoom.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import { restyleSession } from '../lib/restylemeta.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { timelineData, timelineScrubReadout } from '../lib/timelinedata.js';
import type { ReplayDisplayState } from '../components/MapCard.js';
import type { TimelinePanelProps } from '../components/TimelinePanel.js';
import type { TransportBarProps } from '../components/TransportBar.js';
import { usePlayback } from './usePlayback.js';
import { useLocale, useTranslation } from '../lib/i18n.js';

export interface PlayerViewControls {
  togglePlay: () => void;
  stepBy: (deltaFrames: number) => void;
  scrubTo: (i: number) => void;
  swap: () => void;
  zoomStep: (delta: 1 | -1) => void;
}

export interface UsePlayerViewOptions {
  session: UiSession;
  mapOpen: boolean;
  onMapOpenChange: (open: boolean) => void;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  initialSeekSec?: number;
  referencePoint?: LatLon | null;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
}

export interface PlayerViewModel {
  layout: StageLayout;
  railWidth: number | null;
  setRailWidth: (width: number | null) => void;
  mainStyle: CSSProperties | undefined;
  stageProps: {
    video: UiSession['video'];
    sceneData: (ReturnType<typeof restyleSession> & { hudPills: false; attributionOnMap: false }) | null;
    telemetrySource?: Partial<LiveHudSource> | null;
    layout: StageLayout;
    mapOpen: boolean;
    onSwapLayout: () => void;
    videoRef: RefObject<HTMLVideoElement | null>;
    onScene: ReturnType<typeof usePlayback>['handleScene'];
    onReplayFrame: ReturnType<typeof usePlayback>['handleReplayFrame'];
    onReplayCamera: (camera: ReplayCameraControls | null) => void;
    onReplayDisplayChange: (display: ReplayDisplayState) => void;
    replayAltitude: UiSession['replayAltitude'];
    onPlayState: (playing: boolean) => void;
    frame: ReturnType<typeof usePlayback>['frame'];
    showTelemetry: boolean;
    telemetryPlacement: ReviewTelemetryPlacement;
    cameraViewEnabled: boolean;
    onToggleCameraView?: () => void;
    zoomControls: {
      zoom: number;
      style: RenderConfig['style'];
      onStep: (delta: 1 | -1) => void;
      notice: string;
    };
    railWidth: number | null;
    onRailWidthChange: (width: number | null) => void;
    pipRect: PipRect | null;
    onPipRectChange: (rect: PipRect | null) => void;
    trackSeek: TrackSeek;
  };
  transport: Omit<TransportBarProps, 'dispatch'>;
  timeline: Omit<TimelinePanelProps, 'dispatch'>;
  controls: PlayerViewControls;
  hotkeyHandlers: Omit<PlaybackActionHandlers, never>;
  hotkeyTiming: { fps: number; frames: number };
}

export function usePlayerView({
  session,
  mapOpen,
  onMapOpenChange,
  settings,
  onSettingsChange,
  initialSeekSec,
  referencePoint,
  showTelemetry = true,
  telemetryPlacement = DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  cameraViewEnabled = false,
  onToggleCameraView,
}: UsePlayerViewOptions): PlayerViewModel {
  const t = useTranslation();
  const locale = useLocale();
  const { video, durationSec } = session;
  const { style, zoom } = settings;
  const hasMap = session.scene !== null;
  const sceneData = useMemo(
    () =>
      hasMap
        ? {
            ...restyleSession(session, settings),
            hudPills: false as const,
            attributionOnMap: false as const,
            ...(session.cameraView ? { cameraView: session.cameraView } : {}),
            ...(referencePoint ? { referencePoint } : {}),
          }
        : null,
    [hasMap, session, settings, referencePoint],
  );
  const telemetrySource = useMemo<Partial<LiveHudSource> | null>(
    () => sceneData ?? (session.altitude ? { alt: session.altitude } : null),
    [sceneData, session.altitude],
  );
  const data = useMemo(() => timelineData(session), [session]);
  const scrubReadout = (index: number) => timelineScrubReadout(index, video.fps, durationSec, data, t, locale);
  const {
    ready,
    playing,
    setPlaying,
    frame,
    scrubTo,
    stepBy,
    togglePlay,
    handleScene,
    handleReplayFrame,
    videoRef,
    scrubRef,
    timeRef,
    playheadRef,
  } = usePlayback(video, durationSec, initialSeekSec, scrubReadout, hasMap);

  const [layout, setLayout] = useState<StageLayout>('split');
  const [railWidth, setRailWidth] = useState<number | null>(null);
  const [pipRect, setPipRect] = useState<PipRect | null>(null);
  const swap = useCallback(() => {
    if (!mapOpen) {
      setLayout('overlay');
      onMapOpenChange(true);
      return;
    }
    setLayout((prev) => (prev === 'split' ? 'overlay' : 'split'));
  }, [mapOpen, onMapOpenChange]);

  // One step pins the level the map shows as the fixed "Zoom" setting (#270).
  // A refusal reason is keyed to the level it was announced at, so it can
  // never speak for a level that arrived through another entry point (#271).
  const [zoomNotice, setZoomNotice] = useState<{ level: number; direction: 1 | -1 } | null>(null);
  const currentZoom = sceneData?.zoom ?? settings.zoom;
  const stepZoom = useCallback(
    (delta: 1 | -1) => {
      if (!sceneData) return;
      const pinned = stepPinnedZoom(sceneData.zoom, delta, style);
      if (pinned === null) {
        setZoomNotice({
          level: sceneData.zoom,
          direction: delta,
        });
        return;
      }
      setZoomNotice(null);
      onSettingsChange({ ...settings, zoom: pinned });
    },
    [settings, style, sceneData, onSettingsChange],
  );
  const zoomNoticeText =
    zoomNotice !== null && zoomNotice.level === currentZoom
      ? zoomNotice.direction > 0
        ? t('zoomStepper.alreadyAtMaximum')
        : t('zoomStepper.alreadyAtMinimum')
      : '';

  const replayCameraRef = useRef<ReplayCameraControls | null>(null);
  const handleReplayCamera = useCallback((camera: ReplayCameraControls | null) => {
    replayCameraRef.current = camera;
  }, []);
  const [replayDisplay, setReplayDisplay] = useState<ReplayDisplayState>({
    active3d: false,
    buildings: false,
  });
  const handleReplayDisplayChange = useCallback((next: ReplayDisplayState) => {
    setReplayDisplay((prev) =>
      prev.active3d === next.active3d && prev.buildings === next.buildings ? prev : next,
    );
  }, []);
  const mapCredits = useMemo(
    () => ({
      mode: replayDisplay.active3d ? ('3d' as const) : ('2d' as const),
      style,
      buildings: replayDisplay.buildings,
    }),
    [replayDisplay.active3d, replayDisplay.buildings, style],
  );

  const stepReviewZoom = useCallback(
    (delta: 1 | -1) => {
      const camera = replayCameraRef.current;
      if (camera) camera.adjust('zoom', delta);
      else stepZoom(delta);
    },
    [stepZoom],
  );

  const trackSeek = useMemo(() => ({ fps: video.fps, seekTo: scrubTo }), [video.fps, scrubTo]);

  const maxFrame = Math.max(0, video.frames - 1);
  const controls: PlayerViewControls = {
    togglePlay,
    stepBy,
    scrubTo,
    swap: hasMap ? swap : () => {},
    zoomStep: hasMap ? stepReviewZoom : () => {},
  };

  return {
    layout: hasMap ? layout : 'split',
    railWidth,
    setRailWidth,
    mainStyle: hasMap && railWidth !== null ? ({ '--rail-w': `${railWidth}px` } as CSSProperties) : undefined,
    stageProps: {
      video,
      sceneData,
      telemetrySource,
      layout: hasMap ? layout : 'split',
      mapOpen: hasMap && mapOpen,
      onSwapLayout: swap,
      videoRef,
      onScene: handleScene,
      onReplayFrame: handleReplayFrame,
      onReplayCamera: handleReplayCamera,
      onReplayDisplayChange: handleReplayDisplayChange,
      replayAltitude: session.replayAltitude,
      onPlayState: setPlaying,
      frame,
      showTelemetry,
      telemetryPlacement,
      cameraViewEnabled,
      onToggleCameraView,
      zoomControls: { zoom, style, onStep: stepZoom, notice: zoomNoticeText },
      railWidth,
      onRailWidthChange: setRailWidth,
      pipRect,
      onPipRectChange: setPipRect,
      trackSeek,
    },
    transport: {
      ready,
      playing,
      fps: video.fps,
      durationSec,
      timeRef,
      ...(hasMap ? { mapCredits } : {}),
    },
    timeline: {
      fps: video.fps,
      frames: video.frames,
      durationSec,
      maxFrame,
      scrubTo,
      scrubRef,
      playheadRef,
      frame,
      src: video.src,
      data,
      scrubReadout,
    },
    controls,
    hotkeyHandlers: controls,
    hotkeyTiming: { fps: video.fps, frames: video.frames },
  };
}
