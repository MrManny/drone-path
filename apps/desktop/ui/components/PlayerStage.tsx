'use client';

import { useTranslation } from '../lib/i18n.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';

import type { PageVideo } from '../../shared/ipc.js';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { SplitBounds } from '../lib/splitwidth.js';
import {
  DEFAULT_SPLIT_BOUNDS,
  SPLIT_LARGE_STEP_PX,
  SPLIT_STEP_PX,
  clampSplitWidth,
  resolveSplitWidth,
  splitBoundsForStage,
} from '../lib/splitwidth.js';
import type { FrameSource } from '../lib/framestore.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { BusyStatus } from './BusyStatus.js';
import { MapCard } from './MapCard.js';
import type { ReplayDisplayState } from './MapCard.js';

interface PlayerStageProps {
  video: PageVideo;
  sceneData: SceneData;
  layout: StageLayout;
  onSwapLayout: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  onScene: (scene: Scene) => void;
  onReplayFrame: (sink: ((frame: number) => void) | null) => void;
  onReplayCamera?: (camera: ReplayCameraControls | null) => void;
  onReplayDisplayChange?: (display: ReplayDisplayState) => void;
  replayAltitude?: number[];
  onPlayState: (playing: boolean) => void;
  notice: ReactNode;
  frame?: FrameSource;
  showTelemetry?: boolean;
  onOpenMapAppearance?: () => void;
  zoomControls?: ZoomControls;
  railWidth?: number | null;
  onRailWidthChange?: (width: number | null) => void;
  trackSeek?: TrackSeek;
}

export function PlayerStage({
  video,
  sceneData,
  layout,
  onSwapLayout,
  videoRef,
  onScene,
  onReplayFrame,
  onReplayCamera,
  onReplayDisplayChange,
  replayAltitude,
  onPlayState,
  notice,
  frame,
  showTelemetry,
  onOpenMapAppearance,
  zoomControls,
  railWidth,
  onRailWidthChange,
  trackSeek,
}: PlayerStageProps) {
  const t = useTranslation();
  const [videoLoading, setVideoLoading] = useState(true);
  const [internalRailWidth, setInternalRailWidth] = useState<number | null>(null);
  const [bounds, setBounds] = useState<SplitBounds>(DEFAULT_SPLIT_BOUNDS);
  const [dragging, setDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const activeRailWidth = railWidth !== undefined ? railWidth : internalRailWidth;
  const setWidth = onRailWidthChange ?? setInternalRailWidth;
  const currentWidth = resolveSplitWidth(activeRailWidth, bounds);

  const boundsRef = useLatestRef(bounds);
  const activeWidthRef = useLatestRef(activeRailWidth);
  const setWidthRef = useLatestRef(setWidth);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const syncBounds = (measuredWidth: number): void => {
      const next = splitBoundsForStage(measuredWidth);
      setBounds((prev) => (prev.min === next.min && prev.max === next.max ? prev : next));
      const custom = activeWidthRef.current;
      if (measuredWidth > 0 && custom !== null) {
        const clamped = clampSplitWidth(custom, next);
        if (clamped !== custom) setWidthRef.current(clamped);
      }
    };
    syncBounds(stage.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const measured =
        stage.clientWidth || (entry?.contentRect?.width ? entry.contentRect.width + 32 : 0);
      syncBounds(measured);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [activeWidthRef, setWidthRef]);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  useEffect(() => {
    if (layout !== 'split') dragCleanupRef.current?.();
  }, [layout]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (typeof event.button === 'number' && event.button !== 0) return;
    event.preventDefault();
    dragCleanupRef.current?.();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const startWidth = currentWidth;
    setDragging(true);

    const move = (ev: PointerEvent): void => {
      const next = clampSplitWidth(startWidth + (startX - ev.clientX), boundsRef.current);
      setWidthRef.current(next);
    };
    const stop = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      setDragging(false);
      if (dragCleanupRef.current === stop) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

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

  return (
    <div
      ref={stageRef}
      className={`stage${layout === 'overlay' ? ' stage-overlay' : ''}`}
      data-resizable={layout === 'split' ? 'true' : undefined}
    >
      <div className="pane-video">
        <video
          ref={videoRef}
          src={video.src}
          preload="auto"
          playsInline
          onCanPlay={() => setVideoLoading(false)}
          onLoadedData={() => setVideoLoading(false)}
          onError={() => setVideoLoading(false)}
          onPlay={() => onPlayState(true)}
          onPause={() => onPlayState(false)}
          onEnded={() => onPlayState(false)}
        />
        {videoLoading ? <BusyStatus>{t('playerStage.preparingVideo')}</BusyStatus> : null}
      </div>
      {layout === 'split' ? (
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
          onKeyDown={handleSeparatorKeyDown}
        >
          <div className="stage-splitter-thumb" aria-hidden="true">
            <span className="stage-splitter-dot" />
            <span className="stage-splitter-dot" />
            <span className="stage-splitter-dot" />
          </div>
        </div>
      ) : null}
      <MapCard
        data={sceneData}
        onScene={onScene}
        onReplayFrame={onReplayFrame}
        onReplayCamera={onReplayCamera}
        onReplayDisplayChange={onReplayDisplayChange}
        replayAltitude={replayAltitude}
        layout={layout}
        onSwapLayout={onSwapLayout}
        frame={frame}
        showTelemetry={showTelemetry}
        onOpenMapAppearance={onOpenMapAppearance}
        zoomControls={zoomControls}
        trackSeek={trackSeek}
      />
      {notice ? <div className="player-notices">{notice}</div> : null}
    </div>
  );
}
