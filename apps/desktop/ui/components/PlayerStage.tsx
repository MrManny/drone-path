'use client';

import { useTranslation } from '../lib/i18n.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from 'react';

import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type { PageVideo, ReviewTelemetryPlacement } from '../../shared/ipc.js';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { PipContainerSize, PipRect, PipResizeHandle } from '../lib/piplayout.js';
import { movePipRect, resizePipRect, resolvePipRect } from '../lib/piplayout.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { SplitBounds } from '../lib/splitwidth.js';
import {
  DEFAULT_SPLIT_BOUNDS,
  SPLIT_LARGE_STEP_PX,
  SPLIT_STEP_PX,
  clampSplitWidth,
  fitSplitWidth,
  resolveSplitWidth,
  splitBoundsForStage,
} from '../lib/splitwidth.js';
import type { FrameSource } from '../lib/framestore.js';
import type { HotkeyAction } from '../lib/hotkeys.js';
import type { LiveHudSource } from '../lib/stripreadout.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { useFullscreenActivity } from '../hooks/useFullscreenActivity.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { HardDrive, PanelRightOpen, WifiOff } from 'lucide-react';
import { BusyStatus } from './BusyStatus.js';
import { FullscreenControls } from './FullscreenControls.js';
import { MapCard } from './MapCard.js';
import type { PipLayoutControls, ReplayDisplayState } from './MapCard.js';
import { ReviewTelemetryOverlay } from './ReviewTelemetryOverlay.js';

interface PipContainerBounds extends PipContainerSize {
  left: number;
  top: number;
}

function measureVideoBox(stage: HTMLDivElement, videoPane: HTMLDivElement): PipContainerBounds | null {
  const width = videoPane.clientWidth;
  const height = videoPane.clientHeight;
  if (width <= 0 || height <= 0) return null;
  if (videoPane.offsetParent === stage) {
    return {
      left: videoPane.offsetLeft + videoPane.clientLeft,
      top: videoPane.offsetTop + videoPane.clientTop,
      width,
      height,
    };
  }
  const stageRect = stage.getBoundingClientRect();
  const paneRect = videoPane.getBoundingClientRect();
  if (stageRect.width > 0 && paneRect.width > 0) {
    return {
      left: Math.round(paneRect.left - stageRect.left + videoPane.clientLeft),
      top: Math.round(paneRect.top - stageRect.top + videoPane.clientTop),
      width,
      height,
    };
  }
  return {
    left: videoPane.offsetLeft + videoPane.clientLeft,
    top: videoPane.offsetTop + videoPane.clientTop,
    width,
    height,
  };
}

function sameBox(a: PipContainerBounds | null, b: PipContainerBounds | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function beginWindowDrag(
  event: ReactPointerEvent<HTMLElement>,
  cleanupRef: RefObject<(() => void) | null>,
  setDragging: (dragging: boolean) => void,
  onMove: (event: PointerEvent) => void,
): boolean {
  if (typeof event.button === 'number' && event.button !== 0) return false;
  event.preventDefault();
  cleanupRef.current?.();
  event.currentTarget.setPointerCapture?.(event.pointerId);
  setDragging(true);

  const stop = (): void => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    setDragging(false);
    if (cleanupRef.current === stop) cleanupRef.current = null;
  };
  cleanupRef.current = stop;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  return true;
}

interface PlayerStageProps {
  video: PageVideo;
  isPhoto?: boolean;
  offline?: boolean;
  ready?: boolean;
  fileName?: string;
  onOpenRecording?: () => void;
  sceneData: SceneData | null;
  telemetrySource?: Partial<LiveHudSource> | null;
  layout: StageLayout;
  mapOpen?: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  videoFrameRef?: RefObject<HTMLDivElement | null>;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onScrubTo?: (frameIndex: number) => void;
  playing?: boolean;
  fps?: number;
  frames?: number;
  durationSec?: number;
  onSaveStillFrame?: () => void;
  savingStill?: boolean;
  dispatch?: (action: HotkeyAction) => void;
  onScene: (scene: Scene) => void;
  onReplayFrame: (sink: ((frame: number) => void) | null) => void;
  onReplayCamera?: (camera: ReplayCameraControls | null) => void;
  onReplayDisplayChange?: (display: ReplayDisplayState) => void;
  replayAltitude?: number[];
  onPlayState: (playing: boolean) => void;
  onTogglePlay?: () => void;
  notice: ReactNode;
  frame?: FrameSource;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
  zoomControls?: ZoomControls;
  railWidth?: number | null;
  onRailWidthChange?: (width: number | null) => void;
  pipRect?: PipRect | null;
  onPipRectChange?: (rect: PipRect | null) => void;
  trackSeek?: TrackSeek;
  transportBar?: ReactNode;
  railOpen?: boolean;
  railHeader?: ReactNode;
  railContent?: ReactNode;
  mapHiddenInRail?: boolean;
  onExpandRail?: () => void;
}

export function PlayerStage({
  video,
  isPhoto = false,
  offline = false,
  ready = false,
  fileName,
  onOpenRecording,
  sceneData,
  telemetrySource,
  layout,
  mapOpen = true,
  videoRef,
  videoFrameRef,
  fullscreen = false,
  onToggleFullscreen,
  onScrubTo,
  playing = false,
  fps,
  frames,
  durationSec,
  onSaveStillFrame,
  savingStill = false,
  dispatch,
  onScene,
  onReplayFrame,
  onReplayCamera,
  onReplayDisplayChange,
  replayAltitude,
  onPlayState,
  onTogglePlay,
  notice,
  frame,
  showTelemetry = true,
  telemetryPlacement = DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  cameraViewEnabled = false,
  onToggleCameraView,
  zoomControls,
  railWidth,
  onRailWidthChange,
  pipRect,
  onPipRectChange,
  trackSeek,
  transportBar,
  railOpen,
  railHeader,
  railContent,
  mapHiddenInRail = false,
  onExpandRail,
}: PlayerStageProps) {
  const t = useTranslation();
  const [videoLoading, setVideoLoading] = useState(true);
  const [mediaAspect, setMediaAspect] = useState<{ src: string; ratio: number } | null>(null);
  const [internalRailWidth, setInternalRailWidth] = useState<number | null>(null);
  const [internalPipRect, setInternalPipRect] = useState<PipRect | null>(null);
  const [bounds, setBounds] = useState<SplitBounds>(DEFAULT_SPLIT_BOUNDS);
  const [videoBox, setVideoBox] = useState<PipContainerBounds | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pipDragging, setPipDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const videoPaneRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const pipDragCleanupRef = useRef<(() => void) | null>(null);
  const { controlsHidden, markActivity, setFocusWithin } = useFullscreenActivity(fullscreen);

  const activeRailWidth = railWidth !== undefined ? railWidth : internalRailWidth;
  const setWidth = onRailWidthChange ?? setInternalRailWidth;
  const currentWidth = resolveSplitWidth(activeRailWidth, bounds);
  const videoAspectRatio = mediaAspect?.src === video.src ? mediaAspect.ratio : video.width / video.height;
  const frameStyle =
    Number.isFinite(videoAspectRatio) && videoAspectRatio > 0
      ? ({ '--video-aspect': videoAspectRatio } as CSSProperties)
      : undefined;

  const activePipRect = pipRect !== undefined ? pipRect : internalPipRect;
  const setPip = onPipRectChange ?? setInternalPipRect;

  const hasMap = sceneData !== null;
  const effectiveLayout = hasMap ? layout : 'split';
  const showRail = railOpen ?? (hasMap && mapOpen && effectiveLayout === 'split');

  const boundsRef = useLatestRef(bounds);
  const activeWidthRef = useLatestRef(activeRailWidth);
  const setWidthRef = useLatestRef(setWidth);
  const videoBoxRef = useLatestRef(videoBox);
  const activePipRef = useLatestRef(activePipRect);
  const setPipRef = useLatestRef(setPip);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const syncBounds = (measuredWidth: number): void => {
      const next = splitBoundsForStage(measuredWidth);
      setBounds((prev) => (prev.min === next.min && prev.max === next.max ? prev : next));
      const custom = activeWidthRef.current;
      if (measuredWidth > 0 && custom !== null && !fullscreen) {
        const clamped = clampSplitWidth(custom, next);
        if (clamped !== custom) setWidthRef.current(clamped);
      }
    };
    const syncVideoBox = (): void => {
      const videoPane = videoPaneRef.current;
      if (!videoPane) return;
      const next = measureVideoBox(stage, videoPane);
      setVideoBox((prev) => (sameBox(prev, next) ? prev : next));
    };
    syncBounds(stage.clientWidth);
    syncVideoBox();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const measured =
        stage.clientWidth || (entry?.contentRect?.width ? entry.contentRect.width + 32 : 0);
      syncBounds(measured);
      syncVideoBox();
    });
    observer.observe(stage);
    if (videoPaneRef.current) observer.observe(videoPaneRef.current);
    return () => observer.disconnect();
  }, [activeWidthRef, setWidthRef, layout, mapOpen, showRail, fullscreen]);

  useEffect(() => () => dragCleanupRef.current?.(), []);
  useEffect(() => () => pipDragCleanupRef.current?.(), []);

  useEffect(() => {
    if (!showRail) dragCleanupRef.current?.();
    if (layout !== 'overlay' || !mapOpen) pipDragCleanupRef.current?.();
  }, [layout, mapOpen, showRail]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const startX = event.clientX;
    const startWidth = currentWidth;
    beginWindowDrag(event, dragCleanupRef, setDragging, (ev) => {
      setWidthRef.current(clampSplitWidth(startWidth + (startX - ev.clientX), boundsRef.current));
    });
  };

  const startPipDrag = (
    event: ReactPointerEvent<HTMLElement>,
    compute: (startRect: PipRect, dx: number, dy: number, container: PipContainerSize) => PipRect,
  ): void => {
    const container = videoBoxRef.current;
    if (!container) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const startRect = resolvePipRect(activePipRef.current, container);
    const started = beginWindowDrag(event, pipDragCleanupRef, setPipDragging, (ev) => {
      const currentContainer = videoBoxRef.current;
      if (!currentContainer) return;
      setPipRef.current(
        compute(startRect, ev.clientX - startX, ev.clientY - startY, currentContainer),
      );
    });
    if (started) event.stopPropagation();
  };

  const resolvedPipRect = layout === 'overlay' && videoBox ? resolvePipRect(activePipRect, videoBox) : null;
  const pipStyle: CSSProperties | undefined =
    resolvedPipRect && videoBox
      ? {
          left: `${videoBox.left + resolvedPipRect.x}px`,
          top: `${videoBox.top + resolvedPipRect.y}px`,
          right: 'auto',
          bottom: 'auto',
          width: `${resolvedPipRect.width}px`,
          height: `${resolvedPipRect.height}px`,
          aspectRatio: 'auto',
        }
      : undefined;

  const pipControls: PipLayoutControls | undefined =
    layout === 'overlay'
      ? {
          style: pipStyle,
          dragging: pipDragging,
          onMoveStart: (event) => startPipDrag(event, movePipRect),
          onResizeStart: (handle: PipResizeHandle, event) =>
            startPipDrag(event, (start, dx, dy, container) =>
              resizePipRect(start, handle, dx, dy, container),
            ),
          onReset: () => setPip(null),
        }
      : undefined;

  const handleSeparatorKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? SPLIT_LARGE_STEP_PX : SPLIT_STEP_PX;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = clampSplitWidth(currentWidth + step, bounds);
    else if (event.key === 'ArrowRight') next = clampSplitWidth(currentWidth - step, bounds);
    else if (event.key === 'Home') next = bounds.min;
    else if (event.key === 'End') next = bounds.max;
    if (next !== null) {
      event.preventDefault();
      setWidth(next);
    }
  };

  const fitVideoPane = (): void => {
    const stage = stageRef.current;
    const pane = videoPaneRef.current;
    if (!stage || !pane) return;
    const next = fitSplitWidth(stage.clientWidth, pane.clientHeight, videoAspectRatio);
    if (next !== null) setWidth(next);
  };

  const interactiveVideo = !offline && ready && Boolean(onTogglePlay);

  const handleVideoClick = (event: ReactMouseEvent<HTMLVideoElement>): void => {
    if (event.button !== 0 || !interactiveVideo) return;
    onTogglePlay?.();
  };

  const mapCardElement = sceneData ? (
    <MapCard
      data={sceneData}
      onScene={onScene}
      onReplayFrame={onReplayFrame}
      onReplayCamera={onReplayCamera}
      onReplayDisplayChange={onReplayDisplayChange}
      replayAltitude={replayAltitude}
      layout={effectiveLayout}
      hidden={!mapOpen || (effectiveLayout === 'split' && mapHiddenInRail)}
      frame={frame}
      showTelemetry={showTelemetry}
      telemetryPlacement={telemetryPlacement}
      cameraViewEnabled={cameraViewEnabled}
      onToggleCameraView={onToggleCameraView}
      zoomControls={zoomControls}
      trackSeek={trackSeek}
      pipControls={pipControls}
    />
  ) : null;

  return (
    <div
      ref={stageRef}
      className={`stage${effectiveLayout === 'overlay' ? ' stage-overlay' : ''}${!showRail ? ' stage-map-closed' : ''}`}
      data-resizable={showRail ? 'true' : undefined}
    >
      <div className="player-video-column">
        <div className="pane-video" ref={videoPaneRef}>
          <div
            ref={videoFrameRef}
            className="review-video-frame"
            style={frameStyle}
            onPointerMove={fullscreen ? markActivity : undefined}
            onPointerDown={fullscreen ? markActivity : undefined}
            onClick={fullscreen ? markActivity : undefined}
          >
            {offline ? (
              <div className="offline-stage-card" role="status">
                <div className="offline-stage-icon" aria-hidden="true">
                  <WifiOff size={24} />
                </div>
                <h3 className="offline-stage-title">{t('playerStage.offlineTitle')}</h3>
                {fileName ? <p className="offline-stage-file">{fileName}</p> : null}
                <p className="offline-stage-body">{t('playerStage.offlineBody')}</p>
                {onOpenRecording ? (
                  <button type="button" onClick={onOpenRecording}>
                    <HardDrive size={14} aria-hidden="true" />
                    <span>{t('playerStage.locateRecording')}</span>
                  </button>
                ) : null}
              </div>
            ) : isPhoto ? (
              <img
                src={video.src}
                alt={fileName ?? ''}
                className="review-still-photo"
                onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
                  if (naturalWidth > 0 && naturalHeight > 0) {
                    setMediaAspect({ src: video.src, ratio: naturalWidth / naturalHeight });
                  }
                  setVideoLoading(false);
                }}
                onError={() => setVideoLoading(false)}
              />
            ) : (
              <video
                ref={videoRef}
                src={video.src}
                preload="auto"
                playsInline
                style={{ cursor: interactiveVideo ? 'pointer' : 'default' }}
                onClick={handleVideoClick}
                onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
                  if (videoWidth > 0 && videoHeight > 0) {
                    setMediaAspect({ src: video.src, ratio: videoWidth / videoHeight });
                  }
                }}
                onCanPlay={() => setVideoLoading(false)}
                onLoadedData={() => setVideoLoading(false)}
                onError={() => setVideoLoading(false)}
                onPlay={() => onPlayState(true)}
                onPause={() => onPlayState(false)}
                onEnded={() => onPlayState(false)}
              />
            )}
            <ReviewTelemetryOverlay
              source={telemetrySource ?? sceneData}
              frame={frame}
              enabled={!offline && showTelemetry && telemetryPlacement === 'footage'}
              style={sceneData?.style}
              trailColor={sceneData?.trailColor}
              headingFormat={sceneData?.headingFormat}
              hudScale={sceneData?.hudScale}
              hudPosition={sceneData?.hudPosition}
            />
            {fullscreen && !isPhoto ? (
              <FullscreenControls
                dispatch={dispatch}
                offline={offline}
                ready={ready}
                playing={playing}
                fps={fps ?? video.fps}
                frames={frames ?? video.frames}
                durationSec={durationSec ?? (video.fps > 0 ? video.frames / video.fps : 0)}
                frame={frame}
                onScrubTo={onScrubTo}
                onSaveStillFrame={onSaveStillFrame}
                savingStill={savingStill}
                onExitFullscreen={onToggleFullscreen ?? (() => dispatch?.({ type: 'toggleFullscreen' }))}
                hidden={controlsHidden}
                onActivity={markActivity}
                onFocusWithinChange={setFocusWithin}
              />
            ) : null}
          </div>
          {!offline && videoLoading ? <BusyStatus>{t('playerStage.preparingVideo')}</BusyStatus> : null}
        </div>
        {transportBar}
      </div>
      {showRail ? (
        <div
          className={`stage-splitter${dragging ? ' dragging' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t('playerStage.resizeMapPane')}
          aria-valuemin={bounds.min}
          aria-valuemax={bounds.max}
          aria-valuenow={currentWidth}
          tabIndex={0}
          onPointerDown={startDrag}
          onDoubleClick={fitVideoPane}
          onKeyDown={handleSeparatorKeyDown}
        >
          <div className="stage-splitter-thumb" aria-hidden="true">
            <span className="stage-splitter-dot" />
            <span className="stage-splitter-dot" />
            <span className="stage-splitter-dot" />
          </div>
        </div>
      ) : null}
      {hasMap || showRail ? (
        <section
          className={`player-right-rail${showRail ? '' : effectiveLayout === 'overlay' ? ' is-overlay-only' : ' is-collapsed'}`}
          aria-label={showRail ? t('playerRail.regionLabel') : undefined}
        >
          {showRail ? railHeader : null}
          <div className="player-rail-body">
            {mapCardElement}
            {showRail ? railContent : null}
          </div>
        </section>
      ) : null}
      {!showRail && onExpandRail ? (
        <button
          type="button"
          className="player-rail-expand-btn"
          aria-label={t('playerRail.showPanel')}
          title={t('playerRail.showPanel')}
          onClick={onExpandRail}
        >
          <PanelRightOpen size={15} aria-hidden="true" />
        </button>
      ) : null}
      {notice ? <div className="player-notices">{notice}</div> : null}
    </div>
  );
}
