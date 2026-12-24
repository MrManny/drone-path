'use client';

import type { CSSProperties, RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type {
  ArchivePointFramingSample,
  ReviewTelemetryPlacement,
  UiSession,
} from '../../shared/ipc.js';
import { tryBridgeMethod } from '../lib/backend.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { TimelineInitialRange } from './useTimelineViewport.js';
import type { LiveHudSource } from '../lib/stripreadout.js';
import type { ReviewMapMode, StageLayout } from '../lib/layout.js';
import type { PipRect } from '../lib/piplayout.js';
import { stepPinnedZoom } from '../lib/mapzoom.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import { restyleSession } from '../lib/restylemeta.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { timelineData, timelineScrubReadout } from '../lib/timelinedata.js';
import type { ReplayDisplayState } from '../components/MapCard.js';
import type { TimelinePanelProps } from '../components/TimelinePanel.js';
import type { TransportBarProps } from '../components/TransportBar.js';
import { usePlayback } from './usePlayback.js';
import { useReviewFullscreen } from './useReviewFullscreen.js';
import { useLocale, useTranslation } from '../lib/i18n.js';

export interface PlayerViewControls {
  pause: () => void;
  togglePlay: () => void;
  stepBy: (deltaFrames: number) => void;
  scrubTo: (i: number) => void;
  prevShot: () => void;
  nextShot: () => void;
  zoomStep: (delta: 1 | -1) => void;
  toggleFullscreen: () => void;
  exitFullscreen: () => void;
}

export interface UsePlayerViewOptions {
  session: UiSession;
  sharpnessOverride?: UiSession['sharpness'];
  mapMode: ReviewMapMode;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  initialSeekSec?: number;
  referencePoint?: LatLon | null;
  highlightRange?: TimelineInitialRange | null;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
  onOpenRecording?: () => void;
  modalOpen?: boolean;
  active?: boolean;
}

export interface PlayerViewModel {
  layout: StageLayout;
  railWidth: number | null;
  setRailWidth: (width: number | null) => void;
  mainStyle: CSSProperties | undefined;
  stageProps: {
    video: UiSession['video'];
    offline: boolean;
    ready: boolean;
    fileName: string;
    onOpenRecording?: () => void;
    sceneData: (ReturnType<typeof restyleSession> & { hudPills: false; attributionOnMap: false }) | null;
    telemetrySource?: Partial<LiveHudSource> | null;
    layout: StageLayout;
    mapOpen: boolean;
    videoRef: RefObject<HTMLVideoElement | null>;
    videoFrameRef: RefObject<HTMLDivElement | null>;
    fullscreen: boolean;
    onToggleFullscreen: () => void;
    onScrubTo: (frameIndex: number) => void;
    ready: boolean;
    playing: boolean;
    fps: number;
    frames: number;
    durationSec: number;
    onScene: ReturnType<typeof usePlayback>['handleScene'];
    onReplayFrame: ReturnType<typeof usePlayback>['handleReplayFrame'];
    onReplayCamera: (camera: ReplayCameraControls | null) => void;
    onReplayDisplayChange: (display: ReplayDisplayState) => void;
    replayAltitude: UiSession['replayAltitude'];
    onPlayState: (playing: boolean) => void;
    onTogglePlay: () => void;
    frame: ReturnType<typeof usePlayback>['frame'];
    showTelemetry: boolean;
    telemetryPlacement: ReviewTelemetryPlacement;
    cameraViewEnabled: boolean;
    onToggleCameraView?: () => void;
    zoomControls: ZoomControls;
    railWidth: number | null;
    onRailWidthChange: (width: number | null) => void;
    pipRect: PipRect | null;
    onPipRectChange: (rect: PipRect | null) => void;
    trackSeek: TrackSeek;
  };
  transport: Omit<TransportBarProps, 'dispatch'>;
  timeline: Omit<TimelinePanelProps, 'dispatch'>;
  controls: PlayerViewControls;
  hotkeyTiming: { fps: number; frames: number };
}

export function usePlayerView({
  session,
  sharpnessOverride,
  mapMode,
  settings,
  onSettingsChange,
  initialSeekSec,
  referencePoint,
  highlightRange = null,
  showTelemetry = true,
  telemetryPlacement = DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  cameraViewEnabled = false,
  onToggleCameraView,
  onOpenRecording,
  modalOpen = false,
  active = true,
}: UsePlayerViewOptions): PlayerViewModel {
  const t = useTranslation();
  const locale = useLocale();
  const { video, durationSec } = session;
  const offline = Boolean(session.offline);
  const { style } = settings;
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
  const [framingState, setFramingState] = useState<{
    key: string;
    samples: ArchivePointFramingSample[];
  } | null>(null);
  const [framingSequence] = useState(createRequestSequence);
  const refLat = referencePoint?.lat;
  const refLon = referencePoint?.lon;
  const framingKey =
    refLat !== undefined && refLon !== undefined
      ? `${session.filePath}|${refLat}|${refLon}`
      : null;

  useEffect(() => {
    if (framingKey === null || refLat === undefined || refLon === undefined) {
      framingSequence.invalidate();
      return;
    }
    const readFraming = tryBridgeMethod('readArchivePointFraming');
    if (!readFraming) return;
    const isLatest = framingSequence.next();
    let cancelled = false;
    void readFraming(session.filePath, { lat: refLat, lon: refLon })
      .then((samples) => {
        if (cancelled || !isLatest()) return;
        setFramingState({ key: framingKey, samples });
      })
      .catch(() => {
        if (cancelled || !isLatest()) return;
        setFramingState({ key: framingKey, samples: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [framingKey, framingSequence, refLat, refLon, session.filePath]);

  const effectiveSession = useMemo(
    () =>
      sharpnessOverride !== undefined
        ? { ...session, sharpness: sharpnessOverride }
        : session,
    [session, sharpnessOverride],
  );
  const activePointFraming =
    framingKey !== null && framingState?.key === framingKey ? framingState.samples : undefined;
  const data = useMemo(
    () => timelineData(effectiveSession, activePointFraming),
    [activePointFraming, effectiveSession],
  );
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
  } = usePlayback(video, durationSec, initialSeekSec, scrubReadout, hasMap, offline);

  const layout: StageLayout = hasMap && mapMode === 'pip' ? 'overlay' : 'split';
  const [railWidth, setRailWidth] = useState<number | null>(null);
  const [pipRect, setPipRect] = useState<PipRect | null>(null);
  const videoFrameRef = useRef<HTMLDivElement>(null);
  const { isFullscreen, toggleFullscreen, exitFullscreen } = useReviewFullscreen({
    targetRef: videoFrameRef,
    offline,
    modalOpen,
    active,
  });

  // One step pins the level the map shows as the fixed "Zoom" setting (#270).
  // A refusal reason is keyed to the level it was announced at, so it can
  // never speak for a level that arrived through another entry point (#271).
  const [zoomNotice, setZoomNotice] = useState<{ zoom: number; delta: 1 | -1 } | null>(null);
  const currentZoom = sceneData?.zoom ?? settings.zoom;
  const stepZoom = useCallback(
    (delta: 1 | -1) => {
      if (!sceneData) return;
      const pinned = stepPinnedZoom(sceneData.zoom, delta, style);
      if (pinned === null) {
        setZoomNotice({ zoom: sceneData.zoom, delta });
        return;
      }
      setZoomNotice(null);
      onSettingsChange({ ...settings, zoom: pinned });
    },
    [settings, style, sceneData, onSettingsChange],
  );
  const zoomNoticeText =
    zoomNotice?.zoom !== currentZoom
      ? ''
      : zoomNotice.delta < 0
        ? t('zoomStepper.alreadyAtMinimum')
        : t('zoomStepper.alreadyAtMaximum');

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

  const jumpToShot = useCallback(
    (direction: -1 | 1) => {
      const shots = data.shots;
      if (shots.length === 0 || !(video.fps > 0)) return;
      const nowSec = frame.get() / video.fps;
      if (direction > 0) {
        const next = shots.find((shot) => shot.startSec > nowSec + 0.15);
        if (next) scrubTo(Math.round(next.startSec * video.fps));
      } else {
        let prev = null;
        for (const shot of shots) {
          if (shot.startSec < nowSec - 0.35) prev = shot;
          else break;
        }
        if (prev) scrubTo(Math.round(prev.startSec * video.fps));
      }
    },
    [data.shots, frame, scrubTo, video.fps],
  );

  const maxFrame = Math.max(0, video.frames - 1);
  const controls: PlayerViewControls = {
    pause: () => videoRef.current?.pause(),
    togglePlay,
    stepBy,
    scrubTo,
    prevShot: () => jumpToShot(-1),
    nextShot: () => jumpToShot(1),
    zoomStep: hasMap ? stepReviewZoom : () => {},
    toggleFullscreen,
    exitFullscreen,
  };

  return {
    layout,
    railWidth,
    setRailWidth,
    mainStyle: hasMap && railWidth !== null ? ({ '--rail-w': `${railWidth}px` } as CSSProperties) : undefined,
    stageProps: {
      video,
      offline,
      ready,
      fileName: session.fileName,
      onOpenRecording,
      sceneData,
      telemetrySource,
      layout,
      mapOpen: hasMap && mapMode !== 'off',
      videoRef,
      videoFrameRef,
      fullscreen: isFullscreen,
      onToggleFullscreen: toggleFullscreen,
      onScrubTo: scrubTo,
      ready,
      playing,
      fps: video.fps,
      frames: video.frames,
      durationSec,
      onScene: handleScene,
      onReplayFrame: handleReplayFrame,
      onReplayCamera: handleReplayCamera,
      onReplayDisplayChange: handleReplayDisplayChange,
      replayAltitude: session.replayAltitude,
      onPlayState: setPlaying,
      onTogglePlay: togglePlay,
      frame,
      showTelemetry,
      telemetryPlacement,
      cameraViewEnabled,
      onToggleCameraView,
      zoomControls: { style, onStep: stepZoom, notice: zoomNoticeText },
      railWidth,
      onRailWidthChange: setRailWidth,
      pipRect,
      onPipRectChange: setPipRect,
      trackSeek,
    },
    transport: {
      ready,
      offline,
      playing,
      fullscreen: isFullscreen,
      onToggleFullscreen: toggleFullscreen,
      fps: video.fps,
      durationSec,
      timeRef,
      ...(hasMap ? { mapCredits } : {}),
    },
    timeline: {
      offline,
      fps: video.fps,
      frames: video.frames,
      durationSec,
      maxFrame,
      scrubTo,
      scrubRef,
      frame,
      src: video.src,
      data,
      highlightRange,
      scrubReadout,
    },
    controls,
    hotkeyTiming: { fps: video.fps, frames: video.frames },
  };
}
