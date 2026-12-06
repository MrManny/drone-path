'use client';

import { useMemo } from 'react';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { timeAt } from 'drone-path-core/frametime';
import { formatTime } from '../lib/frametime.js';
import type { TrackSeek } from '../lib/trackseek.js';
import { useSceneIsland } from '../hooks/useSceneIsland.js';
import 'leaflet/dist/leaflet.css';

interface MapIslandProps {
  data: SceneData;
  onScene: (scene: Scene) => void;
  /** Hovering the flight path shows a point's time; clicking seeks to it. */
  trackSeek?: TrackSeek;
}

export function MapIsland({ data, onScene, trackSeek }: MapIslandProps) {
  const trackPick = useMemo(
    () =>
      trackSeek && {
        label: (frame: number) => formatTime(timeAt(frame, trackSeek.fps)),
        seek: trackSeek.seekTo,
      },
    [trackSeek],
  );
  const hostRef = useSceneIsland({ data, onScene, trackPick });

  return <div id="scene-host" className="scene-host" ref={hostRef} />;
}
