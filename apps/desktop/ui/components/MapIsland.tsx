'use client';

import { useMemo } from 'react';
import type { RefObject } from 'react';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { timeAt } from 'drone-path-core/frametime';
import { chipNames } from '../lib/chipreadouts.js';
import { formatTime } from '../lib/frametime.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { useTranslation } from '../lib/i18n.js';
import { useSceneIsland } from '../hooks/useSceneIsland.js';
import 'leaflet/dist/leaflet.css';

interface MapIslandProps {
  data: SceneData;
  onScene: (scene: Scene) => void;
  /** External chip container (a map-card strip) outside the map image. */
  hudHostRef?: RefObject<HTMLElement | null>;
  /** Hovering the flight path shows a point's time; clicking seeks to it. */
  trackSeek?: TrackSeek;
}

export function MapIsland({ data, onScene, hudHostRef, trackSeek }: MapIslandProps) {
  const t = useTranslation();
  const localizedData = useMemo(() => {
    if (!hudHostRef) return data;
    const labels = chipNames(t);
    return { ...data, stripLabels: { speed: labels.speed, altitude: labels.alt } };
  }, [data, hudHostRef, t]);
  const trackPick = useMemo(
    () =>
      trackSeek && {
        label: (frame: number) => formatTime(timeAt(frame, trackSeek.fps)),
        seek: trackSeek.seekTo,
      },
    [trackSeek],
  );
  const hostRef = useSceneIsland({ data: localizedData, onScene, hudHostRef, trackPick });

  return <div id="scene-host" className="scene-host" ref={hostRef} />;
}
