'use client';

import { useTranslation } from '../lib/i18n.js';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { StageLayout } from '../lib/layout.js';
import type { ZoomControls } from '../lib/mapzoom.js';
import { BusyStatus } from './BusyStatus.js';
import { MapIsland } from './MapIsland.js';
import { ReplayIsland } from './ReplayIsland.js';
import { MapStrip } from './MapStrip.js';

type MapCardProps =
  | {
      data: SceneData;
      onScene: (scene: Scene) => void;
      layout: StageLayout;
      zoomControls?: ZoomControls;
      onReplayFrame?: (sink: ((frame: number) => void) | null) => void;
      replayAltitude?: readonly number[];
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
  const [replay, setReplay] = useState<'2d' | 'loading' | '3d' | 'failed'>('2d');
  const openReplay = replay === 'loading' || replay === '3d';
  const onReplayReady = useCallback(() => setReplay('3d'), []);
  const onReplayFailure = useCallback(() => setReplay('failed'), []);
  // The scene writes the chip readouts into the strip's readout host. It stays
  // mounted for the whole scene lifetime so the element the scene holds never
  // goes stale when the HUD toggles.
  const stripRef = useRef<HTMLDivElement>(null);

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
            <div className="scene-host" style={{ visibility: replay === '3d' ? 'hidden' : undefined }}>
              <MapIsland data={withScene.data} onScene={handleScene} hudHostRef={stripRef} />
            </div>
            {openReplay && withScene.onReplayFrame ? (
              <div className="scene-host" style={{ visibility: replay === 'loading' ? 'hidden' : undefined }}>
                <ReplayIsland
                  data={withScene.data}
                  altitude={withScene.replayAltitude ?? LEVEL_FLIGHT}
                  onFrame={withScene.onReplayFrame}
                  onReady={onReplayReady}
                  onFailure={onReplayFailure}
                />
              </div>
            ) : null}
            {withScene.onReplayFrame ? (
              <div className="replay-toolbar">
                <div className="replay-dimensions" role="group" aria-label={t('replay.dimension')}>
                  <button type="button" aria-pressed={!openReplay} onClick={() => setReplay('2d')}>2D</button>
                  <button type="button" aria-pressed={openReplay} onClick={() => {
                    if (!openReplay) setReplay('loading');
                  }}>3D</button>
                </div>
                {replay === 'loading' ? <span role="status">{t('replay.loading')}</span> : null}
                {replay === 'failed' ? <span role="status">{t('replay.failed')}</span> : null}
                {replay === '3d' ? <span>{t('replay.estimate')}</span> : null}
              </div>
            ) : null}
          </div>
          <MapStrip
            hudHostRef={stripRef}
            layout={layout}
            zoomControls={replay === '3d' ? undefined : withScene.zoomControls}
            visibleZoom={withScene.data.zoom}
          />
          {mapReady || replay === '3d' ? null : <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus>}
          {withScene.onReplayFrame ? null : <div className="map-overlay-tag">{t('mapCard.map')}</div>}
        </>
      )}
    </div>
  );
}
