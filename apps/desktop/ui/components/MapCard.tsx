'use client';

import { useTranslation } from '../lib/i18n.js';
import { Eye, GripHorizontal, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';

import { cameraViewStatusAt } from 'drone-path-engine/renderer/cameraview';
import type { CameraViewStatus } from 'drone-path-engine/renderer/cameraview';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type { ReviewTelemetryPlacement } from '../../shared/ipc.js';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { PipResizeHandle } from '../lib/piplayout.js';
import { resolveReplayCameraOrientation } from '../lib/replaycameracue.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import type { FrameSource } from '../lib/framestore.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { BusyStatus } from './BusyStatus.js';
import { InlineStatus } from './InlineStatus.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { MapIsland } from './MapIsland.js';
import { ReplayIsland } from './ReplayIsland.js';
import { ReplayBuildings } from './ReplayBuildings.js';
import { MapStrip } from './MapStrip.js';
import { MapTelemetryRow } from './MapTelemetryRow.js';
import { ZoomStepper } from './ZoomStepper.js';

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

interface MapCardProps {
  data: SceneData;
  onScene: (scene: Scene) => void;
  layout: StageLayout;
  hidden?: boolean;
  frame?: FrameSource;
  showTelemetry?: boolean;
  telemetryPlacement?: ReviewTelemetryPlacement;
  cameraViewEnabled?: boolean;
  onToggleCameraView?: () => void;
  zoomControls?: ZoomControls;
  onReplayFrame: (sink: ((frame: number) => void) | null) => void;
  onReplayCamera?: (camera: ReplayCameraControls | null) => void;
  onReplayDisplayChange?: (display: ReplayDisplayState) => void;
  replayAltitude?: readonly number[];
  trackSeek?: TrackSeek;
  pipControls?: PipLayoutControls;
}

const LEVEL_FLIGHT: readonly number[] = [];
const STILL_FRAME: FrameSource = { get: () => 0, subscribe: () => () => {} };

function CameraViewStatusReadout({
  data,
  frame = STILL_FRAME,
  mode = '2d',
}: {
  data: SceneData;
  frame?: FrameSource;
  mode?: '2d' | '3d';
}) {
  const t = useTranslation();
  const getSnapshot = useCallback((): CameraViewStatus => {
    const i = frame.get();
    const lat = data.lat[i];
    const lon = data.lon[i];
    const drone = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
    const sample = data.cameraView?.[i] ?? null;
    const status = cameraViewStatusAt(drone, sample);
    if (mode === '3d') {
      if (status === 'unavailable') return 'unavailable';
      const orientation = resolveReplayCameraOrientation(sample);
      if (!orientation) return 'unavailable';
      return orientation.hasTilt ? 'footprint' : 'direction';
    }
    return status;
  }, [data, frame, mode]);
  const status = useSyncExternalStore(frame.subscribe, getSnapshot, getSnapshot);
  if (status === 'footprint') return null;
  return (
    <span role="status">
      {status === 'direction'
        ? t('mapCard.cameraViewDirectionOnly')
        : t('mapCard.cameraViewUnavailable')}
    </span>
  );
}

export function MapCard({
  data,
  onScene,
  layout,
  hidden = false,
  frame,
  showTelemetry = true,
  telemetryPlacement = DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  cameraViewEnabled = false,
  onToggleCameraView,
  zoomControls,
  onReplayFrame,
  onReplayCamera,
  onReplayDisplayChange,
  replayAltitude = LEVEL_FLIGHT,
  trackSeek,
  pipControls: availablePipControls,
}: MapCardProps) {
  const t = useTranslation();
  const isOverlay = layout === 'overlay';
  const [delivery, setDelivery] = useState<{ scene: Scene } | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [replay, setReplay] = useState<'2d' | 'requested' | 'failed'>('2d');
  const mapData = useMemo(
    () => (data.cameraViewEnabled === cameraViewEnabled ? data : { ...data, cameraViewEnabled }),
    [data, cameraViewEnabled],
  );
  const activeSource = useMemo(
    () => replay === 'requested'
      ? { data, altitude: replayAltitude, onFrame: onReplayFrame }
      : null,
    [replay, data, replayAltitude, onReplayFrame],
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
  const onZoomStep = zoomControls?.onStep;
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
      setMapReady(false);
      setDelivery({ scene });
      onScene(scene);
    },
    [onScene],
  );

  const pipControls = isOverlay ? availablePipControls : undefined;
  const resizeHandles: readonly { handle: PipResizeHandle; label: string }[] = pipControls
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
      className={`map-card map-card-${layout}${pipControls?.dragging ? ' is-pip-dragging' : ''}${hidden ? ' is-hidden' : ''}`}
      hidden={hidden}
      style={pipControls?.style}
    >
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
          <MapIsland data={mapData} onScene={handleScene} trackSeek={trackSeek} />
        </div>
        {activeSource ? (
          <div className="scene-host" style={{ visibility: replayReady ? undefined : 'hidden' }}>
            <ReplayIsland
              {...activeSource}
              cameraViewEnabled={cameraViewEnabled}
              onReady={onReplayReady}
              onFailure={onReplayFailure}
            />
          </div>
        ) : null}
        <div className="map-card-overlays" role="group" aria-label={t('mapCard.controls')}>
          <div className="map-overlay-top">
            <div className="map-overlay-top-left">
              <div className="replay-dimensions" role="group" aria-label={t('replay.dimension')}>
                <button type="button" aria-pressed={!activeSource} onClick={() => setReplay('2d')}>2D</button>
                <button type="button" aria-pressed={activeSource !== null} onClick={() => setReplay('requested')}>3D</button>
              </div>
              {readyBuildings ? <ReplayBuildings controls={readyBuildings} onCredit={setCreditedBuildings} /> : null}
            </div>
            <button
              type="button"
              className="replay-camera-view"
              aria-label={t('mapCard.cameraView')}
              aria-pressed={cameraViewEnabled}
              title={t('mapCard.cameraViewHint')}
              onClick={onToggleCameraView}
            >
              <Eye size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="map-overlay-status">
            {cameraViewEnabled ? (
              <CameraViewStatusReadout data={data} frame={frame} mode={replayReady ? '3d' : '2d'} />
            ) : null}
            {activeSource && !replayReady ? <InlineStatus label={t('replay.loading')} /> : null}
            {replay === 'failed' ? <span role="status">{t('replay.failed')}</span> : null}
            {!replayReady && zoomControls ? <span role="status">{zoomControls.notice}</span> : null}
          </div>
          <div className="map-overlay-bottom">
            <div className="map-overlay-bottom-left">
              <MapTelemetryRow
                source={data}
                frame={frame}
                enabled={showTelemetry && telemetryPlacement === 'map'}
                headingFormat={data.headingFormat}
              />
              <MapStrip
                telemetrySource={data}
                showTelemetry={showTelemetry && telemetryPlacement === 'outside'}
                frame={frame}
              />
            </div>
            {!replayReady && zoomControls ? (
              <div className="map-overlay-bottom-right">
                <ZoomStepper visibleZoom={data.zoom} style={zoomControls.style} onStep={zoomControls.onStep} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {mapReady || replayReady ? null : <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus>}
      {resizeHandles.map(({ handle, label }) => (
        <div
          key={handle}
          className={`pip-resize-handle pip-resize-${handle}`}
          role="group"
          aria-label={label}
          onPointerDown={(event) => pipControls?.onResizeStart(handle, event)}
        />
      ))}
    </div>
  );
}
