'use client';

import { useEffect, useRef } from 'react';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { useLatestRef } from '../hooks/useLatestRef.js';
import type { ReplayCameraControls } from '../lib/replaycamera.js';
import type { ReplayBuildingControls } from '../lib/replaybuildings.js';
import { useTranslation } from '../lib/i18n.js';
import 'maplibre-gl/dist/maplibre-gl.css';

interface ReplayIslandProps {
  data: SceneData;
  altitude: readonly number[];
  cameraViewEnabled?: boolean;
  onFrame: (sink: ((frame: number) => void) | null) => void;
  onReady: (
    controls: ReplayCameraControls,
    buildings: ReplayBuildingControls,
  ) => void;
  onFailure: () => void;
}

export function ReplayIsland({
  data,
  altitude,
  cameraViewEnabled = false,
  onFrame,
  onReady,
  onFailure,
}: ReplayIslandProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const cameraViewEnabledRef = useLatestRef(cameraViewEnabled);
  const setCameraViewRef = useRef<((enabled: boolean) => void) | null>(null);

  useEffect(() => {
    setCameraViewRef.current?.(cameraViewEnabled);
  }, [cameraViewEnabled]);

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
        cameraViewEnabled: cameraViewEnabledRef.current,
        onReady: (controls, buildings) => {
          if (!disposed) onReady(controls, buildings);
        },
        onError: fail,
      });
      setCameraViewRef.current = scene.setCameraViewEnabled;
      dispose = scene.dispose;
      onFrame(scene.setFrame);
    }).catch(fail);
    return () => {
      disposed = true;
      setCameraViewRef.current = null;
      onFrame(null);
      dispose?.();
    };
  }, [data, altitude, onFrame, onReady, onFailure, cameraViewEnabledRef]);
  return (
    <div className="replay-map">
      <div ref={hostRef} className="scene-host" aria-label={t('replay.mapLabel')} role="group" />
    </div>
  );
}
