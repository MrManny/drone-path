'use client';

import { useTranslation } from '../lib/i18n.js';
import { GripHorizontal, PanelRight, PictureInPicture2, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { PipResizeHandle } from '../lib/piplayout.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import type { FrameSource } from '../lib/framestore.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { BusyStatus } from './BusyStatus.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { MapIsland } from './MapIsland.js';
import { ReplayIsland } from './ReplayIsland.js';
import { ReplayBuildings } from './ReplayBuildings.js';
import { MapStrip } from './MapStrip.js';

export interface ReplayDisplayState {
  active3d: boolean;
  buildings: boolean;
}

export interface PipLayoutControls {
  style?: CSSProperties;
  dragging?: boolean;
  onMoveStart: (event: ReactPointerEvent<HTMLElement>) => void;
  onResizeStart: (handle: PipResizeHandle, event: ReactPointerEvent<HTMLElement>) => void;
  onReset: () => void;
}

type MapCardProps =
  | {
      data: SceneData;
      onScene: (scene: Scene) => void;
      layout: StageLayout;
      onSwapLayout?: () => void;
      frame?: FrameSource;
      showTelemetry?: boolean;
      onOpenMapAppearance?: () => void;
      zoomControls?: ZoomControls;
      onReplayFrame?: (sink: ((frame: number) => void) | null) => void;
      onReplayCamera?: (camera: ReplayCameraControls | null) => void;
      onReplayDisplayChange?: (display: ReplayDisplayState) => void;
      replayAltitude?: readonly number[];
      trackSeek?: TrackSeek;
      pipControls?: PipLayoutControls;
    }
  | { data: null; layout: StageLayout };

interface SceneDelivery {
  scene: Scene;
  seq: number;
}

const LEVEL_FLIGHT: readonly number[] = [];

export function MapCard(props: MapCardProps) {
  const t = useTranslation();
  const { layout } = props;
  const isOverlay = layout === 'overlay';
  const LayoutIcon = isOverlay ? PictureInPicture2 : PanelRight;
  const withScene = props.data === null ? null : props;
  const [delivery, setDelivery] = useState<SceneDelivery | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const seq = useRef(0);
  const data = withScene?.data;
  const altitude = withScene?.replayAltitude ?? LEVEL_FLIGHT;
  const onReplayFrame = withScene?.onReplayFrame;
  const onReplayCamera = withScene?.onReplayCamera;
  const onReplayDisplayChange = withScene?.onReplayDisplayChange;
  const [replay, setReplay] = useState<'2d' | 'requested' | 'failed'>('2d');
  const activeSource = useMemo(
    () => replay === 'requested' && data && onReplayFrame
      ? { data, altitude, onFrame: onReplayFrame }
      : null,
    [replay, data, altitude, onReplayFrame],
  );
  const [readyReplay, setReadyReplay] = useState<{
    source: NonNullable<typeof activeSource>;
    camera: ReplayCameraControls;
    buildings: ReplayBuildingControls;
  } | null>(null);
  const readyCamera = readyReplay?.source === activeSource ? readyReplay.camera : null;
  const readyBuildings = readyReplay?.source === activeSource ? readyReplay.buildings : null;
  const [creditedBuildings, setCreditedBuildings] = useState<ReplayBuildingControls | null>(null);
  const showBuildingCredit = readyBuildings !== null && creditedBuildings === readyBuildings;
  const replayReady = readyCamera !== null;
  const currentSource = useRef<typeof activeSource>(null);
  const mapPaneRef = useRef<HTMLDivElement>(null);
  const onZoomStep = withScene?.zoomControls?.onStep;
  const onZoomStepRef = useLatestRef(onZoomStep);
  const wheelZoomActive = Boolean(onZoomStep) && !replayReady;

  useEffect(() => {
    const pane = mapPaneRef.current;
    if (!pane || !wheelZoomActive) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      onZoomStepRef.current?.(event.deltaY < 0 ? 1 : -1);
    };
    pane.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      pane.removeEventListener('wheel', handleWheel);
    };
  }, [wheelZoomActive, onZoomStepRef]);

  useLayoutEffect(() => {
    if (!readyCamera || !onReplayCamera) return;
    onReplayCamera(readyCamera);
    return () => onReplayCamera(null);
  }, [onReplayCamera, readyCamera]);

  useLayoutEffect(() => {
    if (!onReplayDisplayChange) return;
    onReplayDisplayChange({ active3d: replayReady, buildings: showBuildingCredit });
    return () => onReplayDisplayChange({ active3d: false, buildings: false });
  }, [onReplayDisplayChange, replayReady, showBuildingCredit]);

  useLayoutEffect(() => {
    currentSource.current = activeSource;
    return () => {
      currentSource.current = null;
    };
  }, [activeSource]);

  const onReplayReady = useCallback((
    camera: ReplayCameraControls,
    buildings: ReplayBuildingControls,
  ) => {
    if (activeSource && currentSource.current === activeSource) {
      setReadyReplay({ source: activeSource, camera, buildings });
    }
  }, [activeSource]);
  const onReplayFailure = useCallback(() => {
    if (activeSource && currentSource.current === activeSource) setReplay('failed');
  }, [activeSource]);

  useEffect(() => {
    if (!delivery) return;
    let live = true;
    void delivery.scene.ready.then(() => {
      if (live) setMapReady(true);
    });
    return () => {
      live = false;
    };
  }, [delivery]);

  const handleScene = useCallback(
    (scene: Scene) => {
      // Every island mount re-enters the map-load phase, so readiness is
      // tracked per delivery rather than per scene instance.
      seq.current += 1;
      setMapReady(false);
      setDelivery({ scene, seq: seq.current });
      withScene?.onScene(scene);
    },
    [withScene],
  );

  const pipControls = isOverlay ? withScene?.pipControls : undefined;
  const resizeHandles: readonly { handle: PipResizeHandle; label: string }[] = isOverlay && pipControls
    ? [
        { handle: 'n', label: t('mapCard.resizePipTop') },
        { handle: 's', label: t('mapCard.resizePipBottom') },
        { handle: 'w', label: t('mapCard.resizePipLeft') },
        { handle: 'e', label: t('mapCard.resizePipRight') },
        { handle: 'nw', label: t('mapCard.resizePipTopLeft') },
        { handle: 'ne', label: t('mapCard.resizePipTopRight') },
        { handle: 'sw', label: t('mapCard.resizePipBottomLeft') },
        { handle: 'se', label: t('mapCard.resizePipBottomRight') },
      ]
    : [];

  return (
    <div
      className={`map-card map-card-${layout}${pipControls?.dragging ? ' is-pip-dragging' : ''}`}
      style={pipControls?.style}
    >
      {withScene === null ? (
        <div className="map-card-empty">{t('mapCard.noFlightPathYet')}</div>
      ) : (
        <>
          {pipControls ? (
            <div className="pip-header">
              <div
                className="pip-move-handle"
                role="group"
                aria-label={t('mapCard.movePip')}
                title={t('mapCard.movePip')}
                onPointerDown={pipControls.onMoveStart}
              >
                <GripHorizontal size={14} aria-hidden="true" />
              </div>
              <button
                type="button"
                className="pip-reset-button"
                aria-label={t('mapCard.resetPipLayout')}
                title={t('mapCard.resetPipLayout')}
                onClick={pipControls.onReset}
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <div className="map-card-map" ref={mapPaneRef}>
            <div className="scene-host" style={{ visibility: replayReady ? 'hidden' : undefined }}>
              <MapIsland data={withScene.data} onScene={handleScene} trackSeek={withScene.trackSeek} />
            </div>
            {activeSource ? (
              <div className="scene-host" style={{ visibility: replayReady ? undefined : 'hidden' }}>
                <ReplayIsland
                  {...activeSource}
                  onReady={onReplayReady}
                  onFailure={onReplayFailure}
                />
              </div>
            ) : null}
            {withScene.onReplayFrame || withScene.onSwapLayout ? (
              <div className="replay-toolbar">
                {withScene.onReplayFrame ? (
                  <div className="replay-dimensions" role="group" aria-label={t('replay.dimension')}>
                    <button type="button" aria-pressed={!activeSource} onClick={() => setReplay('2d')}>2D</button>
                    <button type="button" aria-pressed={activeSource !== null} onClick={() => {
                      if (!activeSource) setReplay('requested');
                    }}>3D</button>
                  </div>
                ) : null}
                {withScene.onSwapLayout ? (
                  <button
                    type="button"
                    className="replay-layout-toggle"
                    aria-label={t('menumodel.pictureInPicture')}
                    aria-pressed={isOverlay}
                    aria-keyshortcuts="P"
                    title={t('mapCard.pictureInPictureTooltip')}
                    onClick={withScene.onSwapLayout}
                  >
                    <LayoutIcon aria-hidden="true" />
                  </button>
                ) : null}
                {readyBuildings ? <ReplayBuildings controls={readyBuildings} onCredit={setCreditedBuildings} /> : null}
                {activeSource && !replayReady ? <span role="status">{t('replay.loading')}</span> : null}
                {replay === 'failed' ? <span role="status">{t('replay.failed')}</span> : null}
              </div>
            ) : null}
          </div>
          <MapStrip
            layout={layout}
            telemetrySource={withScene.data}
            showTelemetry={withScene.showTelemetry}
            frame={withScene.frame}
            onOpenMapAppearance={withScene.onOpenMapAppearance}
            zoomControls={replayReady ? undefined : withScene.zoomControls}
            visibleZoom={withScene.data.zoom}
          />
          {mapReady || replayReady ? null : <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus>}
          {withScene.onReplayFrame || withScene.onSwapLayout ? null : <div className="map-overlay-tag">{t('mapCard.map')}</div>}
          {resizeHandles.map(({ handle, label }) => (
            <div
              key={handle}
              className={`pip-resize-handle pip-resize-${handle}`}
              role="group"
              aria-label={label}
              onPointerDown={(event) => pipControls?.onResizeStart(handle, event)}
            />
          ))}
        </>
      )}
    </div>
  );
}
