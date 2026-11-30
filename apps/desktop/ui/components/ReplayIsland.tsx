'use client';

import { useEffect, useRef } from 'react';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import { useTranslation } from '../lib/i18n.js';
import 'maplibre-gl/dist/maplibre-gl.css';

interface ReplayIslandProps {
  data: SceneData;
  altitude: readonly number[];
  showBuildingCredit: boolean;
  onFrame: (sink: ((frame: number) => void) | null) => void;
  onReady: (
    controls: ReplayCameraControls,
    buildings: ReplayBuildingControls,
    setStartingHeight: (height: number) => void,
  ) => void;
  onFailure: () => void;
}

export function ReplayIsland({ data, altitude, showBuildingCredit, onFrame, onReady, onFailure }: ReplayIslandProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let dispose: (() => void) | undefined;
    const fail = (error: unknown) => {
      if (disposed) return;
      console.warn('3d replay unavailable', error);
      onFailure();
    };
    void import('../lib/replayscene.js').then(({ createReplayScene }) => {
      if (disposed) return;
      const scene = createReplayScene({
        host,
        data,
        altitude,
        onReady: (controls, buildings, setStartingHeight) => {
          if (!disposed) onReady(controls, buildings, setStartingHeight);
        },
        onError: fail,
      });
      dispose = scene.dispose;
      onFrame(scene.setFrame);
    }).catch(fail);
    return () => {
      disposed = true;
      onFrame(null);
      dispose?.();
    };
  }, [data, altitude, onFrame, onReady, onFailure]);
  return (
    <div className="replay-map">
      <div ref={hostRef} className="scene-host" aria-label={t('replay.mapLabel')} role="group" />
      <div className="replay-attribution">
        <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noreferrer">© Mapterhorn</a>
        {' · '}
        <a href="https://cloudless.eox.at/documentation/license" target="_blank" rel="noreferrer">
          {t('replay.imageryCredit')}
        </a>
        {showBuildingCredit ? <>
          {' · '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{t('replay.buildingsCredit')}</a>
        </> : null}
      </div>
    </div>
  );
}
