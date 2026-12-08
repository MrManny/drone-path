'use client';

import type { RefObject } from 'react';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import type { PageVideo } from '../../shared/ipc.js';
import type { Scene } from 'drone-path-engine/renderer/scene';
import { createFrameDriver } from '../lib/framedriver.js';
import { framesForSeconds } from 'drone-path-core/frametime';
import { clampFrame, formatTimeReadout } from '../lib/frametime.js';
import type { FrameSource } from '../lib/framestore.js';
import { createFrameStore } from '../lib/framestore.js';

export interface Playback {
  ready: boolean;
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  /** The playhead frame, published outside React state so only subscribers re-render. */
  frame: FrameSource;
  scrubTo: (i: number) => void;
  stepBy: (deltaFrames: number) => void;
  togglePlay: () => void;
  handleScene: (scene: Scene) => void;
  handleReplayFrame: (sink: ((frame: number) => void) | null) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  scrubRef: RefObject<HTMLInputElement | null>;
  timeRef: RefObject<HTMLSpanElement | null>;
  playheadRef: RefObject<HTMLDivElement | null>;
}

export function usePlayback(
  video: PageVideo,
  durationSec: number,
  initialSeekSec?: number,
  scrubReadout?: (index: number) => string,
  hasScene = true,
): Playback {
  const initialFrame =
    initialSeekSec !== undefined && Number.isFinite(initialSeekSec) && initialSeekSec > 0
      ? clampFrame(framesForSeconds(video.fps, initialSeekSec), video.frames)
      : 0;
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const replayFrameRef = useRef<((frame: number) => void) | null>(null);
  const latestIndexRef = useRef(initialFrame);
  const driverRef = useRef<ReturnType<typeof createFrameDriver> | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const ready = hasScene ? sceneReady : true;
  const [playing, setPlaying] = useState(false);
  const [frameStore] = useState(() => createFrameStore(initialFrame));
  const readScrubPosition = useEffectEvent((index: number, fallback: string) => scrubReadout?.(index) ?? fallback);

  const handleScene = useCallback((scene: Scene) => {
    sceneRef.current = scene;
    void scene.setFrame(latestIndexRef.current);
    setSceneReady(true);
  }, []);

  const handleReplayFrame = useCallback((sink: ((frame: number) => void) | null) => {
    replayFrameRef.current = sink;
    sink?.(latestIndexRef.current);
  }, []);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const driver = createFrameDriver({
      video: videoEl,
      meta: video,
      applyFrame: (i) => {
        void sceneRef.current?.setFrame(i);
        replayFrameRef.current?.(i);
      },
      onIndex: (i) => {
        latestIndexRef.current = i;
        frameStore.set(i);
        const readout = formatTimeReadout(i, video.fps, durationSec);
        if (scrubRef.current) {
          scrubRef.current.value = String(i);
          scrubRef.current.setAttribute('aria-valuetext', readScrubPosition(i, readout));
        }
        if (timeRef.current) timeRef.current.textContent = readout;
        if (playheadRef.current) {
          const pct = video.frames > 1 ? (i / (video.frames - 1)) * 100 : 0;
          playheadRef.current.style.left = `${pct}%`;
        }
      },
    });
    driverRef.current = driver;
    driver.start();
    if (initialFrame > 0) driver.scrub(initialFrame);
    return () => {
      driver.stop();
      driverRef.current = null;
    };
  }, [video, durationSec, initialFrame, frameStore]);

  const scrubTo = useCallback(
    (i: number) => {
      const clamped = clampFrame(i, video.frames);
      latestIndexRef.current = clamped;
      driverRef.current?.scrub(clamped);
    },
    [video.frames],
  );

  const togglePlay = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !ready) return;
    if (videoEl.paused) {
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [ready]);

  const stepBy = useCallback(
    (deltaFrames: number) => {
      const videoEl = videoRef.current;
      if (videoEl && !videoEl.paused) videoEl.pause();
      scrubTo(latestIndexRef.current + deltaFrames);
    },
    [scrubTo],
  );

  return {
    ready,
    playing,
    setPlaying,
    frame: frameStore,
    scrubTo,
    stepBy,
    togglePlay,
    handleScene,
    handleReplayFrame,
    videoRef,
    scrubRef,
    timeRef,
    playheadRef,
  };
}
