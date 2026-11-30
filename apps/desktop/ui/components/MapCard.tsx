'use client';

import { useTranslation } from '../lib/i18n.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import type { StripTelemetry } from '../lib/stripreadout.js';
import { stripTelemetryAt } from '../lib/stripreadout.js';
import { BusyStatus } from './BusyStatus.js';
import { MapIsland } from './MapIsland.js';
import { ReplayIsland } from './ReplayIsland.js';
import { ReplayCameraBar } from './ReplayCameraBar.js';
import { ReplayAltitudeReference } from './ReplayAltitudeReference.js';
import type { ReplayHeightControl } from './ReplayAltitudeReference.js';
import { ReplayBuildings } from './ReplayBuildings.js';
import { MapStrip } from './MapStrip.js';

type MapCardProps =
  | {
      data: SceneData;
      onScene: (scene: Scene) => void;
      layout: StageLayout;
      telemetry?: StripTelemetry;
      onOpenMapAppearance?: () => void;
      zoomControls?: ZoomControls;
      onReplayFrame?: (sink: ((frame: number) => void) | null) => void;
      onReplayCamera?: (camera: ReplayCameraControls | null) => void;
      replayAltitude?: readonly number[];
      replayHeightControl?: ReplayHeightControl;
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
  const withScene = props.data === null ? null : props;
  const [delivery, setDelivery] = useState<SceneDelivery | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const seq = useRef(0);
  const data = withScene?.data;
  const altitude = withScene?.replayAltitude ?? LEVEL_FLIGHT;
  const onReplayFrame = withScene?.onReplayFrame;
  const onReplayCamera = withScene?.onReplayCamera;
  const [replay, setReplay] = useState<'2d' | 'requested' | 'failed'>('2d');
  const activeSource = useMemo(
    () => replay === 'requested' && data && onReplayFrame
      ? { data, altitude, onFrame: onReplayFrame }
      : null,
    [replay, data, altitude, onReplayFrame],
  );
  const heightControl = withScene?.replayHeightControl;
  const startingHeight = heightControl?.[0] ?? null;
  const [readyReplay, setReadyReplay] = useState<{
    source: NonNullable<typeof activeSource>;
    camera: ReplayCameraControls;
    buildings: ReplayBuildingControls;
    setStartingHeight: (height: number) => void;
  } | null>(null);
  const readyCamera = readyReplay?.source === activeSource ? readyReplay.camera : null;
  const readyBuildings = readyReplay?.source === activeSource ? readyReplay.buildings : null;
  const updateStartingHeight = readyReplay?.source === activeSource ? readyReplay.setStartingHeight : null;
  const [creditedBuildings, setCreditedBuildings] = useState<ReplayBuildingControls | null>(null);
  const showBuildingCredit = readyBuildings !== null && creditedBuildings === readyBuildings;
  const replayReady = readyCamera !== null;
  const currentSource = useRef<typeof activeSource>(null);

  useLayoutEffect(() => {
    if (!readyCamera || !onReplayCamera) return;
    onReplayCamera(readyCamera);
    return () => onReplayCamera(null);
  }, [onReplayCamera, readyCamera]);

  useLayoutEffect(() => {
    currentSource.current = activeSource;
    return () => {
      currentSource.current = null;
    };
  }, [activeSource]);

  useLayoutEffect(() => {
    updateStartingHeight?.(startingHeight ?? 0);
  }, [startingHeight, updateStartingHeight]);

  const onReplayReady = useCallback((
    camera: ReplayCameraControls,
    buildings: ReplayBuildingControls,
    setStartingHeight: (height: number) => void,
  ) => {
    if (activeSource && currentSource.current === activeSource) {
      setReadyReplay({ source: activeSource, camera, buildings, setStartingHeight });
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

  return (
    <div className={`map-card map-card-${layout}`}>
      {withScene === null ? (
        <div className="map-card-empty">{t('mapCard.noFlightPathYet')}</div>
      ) : (
        <>
          <div className="map-card-map">
            <div className="scene-host" style={{ visibility: replayReady ? 'hidden' : undefined }}>
              <MapIsland data={withScene.data} onScene={handleScene} />
            </div>
            {activeSource ? (
              <div className="scene-host" style={{ visibility: replayReady ? undefined : 'hidden' }}>
                <ReplayIsland
                  {...activeSource}
                  showBuildingCredit={showBuildingCredit}
                  onReady={onReplayReady}
                  onFailure={onReplayFailure}
                />
              </div>
            ) : null}
            {withScene.onReplayFrame ? (
              <div className="replay-toolbar">
                <div className="replay-dimensions" role="group" aria-label={t('replay.dimension')}>
                  <button type="button" aria-pressed={!activeSource} onClick={() => setReplay('2d')}>2D</button>
                  <button type="button" aria-pressed={activeSource !== null} onClick={() => {
                    if (!activeSource) setReplay('requested');
                  }}>3D</button>
                </div>
                {activeSource && !replayReady ? <span role="status">{t('replay.loading')}</span> : null}
                {replay === 'failed' ? <span role="status">{t('replay.failed')}</span> : null}
                {readyCamera ? <ReplayCameraBar camera={readyCamera} /> : null}
                {readyBuildings ? <ReplayBuildings controls={readyBuildings} onCredit={setCreditedBuildings} /> : null}
                {replayReady && heightControl ? (
                  <ReplayAltitudeReference height={startingHeight} onChange={heightControl[1]} />
                ) : null}
              </div>
            ) : null}
          </div>
          <MapStrip
            layout={layout}
            telemetry={withScene.telemetry ?? stripTelemetryAt(withScene.data, 0)}
            onOpenMapAppearance={withScene.onOpenMapAppearance}
            zoomControls={replayReady ? undefined : withScene.zoomControls}
            visibleZoom={withScene.data.zoom}
          />
          {mapReady || replayReady ? null : <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus>}
          {withScene.onReplayFrame ? null : <div className="map-overlay-tag">{t('mapCard.map')}</div>}
        </>
      )}
    </div>
  );
}
