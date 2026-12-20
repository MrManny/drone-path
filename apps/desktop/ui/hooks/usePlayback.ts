'use client';

import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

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
}

export function usePlayback(
  video: PageVideo,
  durationSec: number,
  initialSeekSec?: number,
  scrubReadout?: (index: number) => string,
  hasScene = true,
  offline = false,
): Playback {
  const initialFrame =
    initialSeekSec !== undefined && Number.isFinite(initialSeekSec) && initialSeekSec > 0
      ? clampFrame(framesForSeconds(video.fps, initialSeekSec), video.frames)
      : 0;
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const replayFrameRef = useRef<((frame: number) => void) | null>(null);
  const scrubReadoutRef = useRef(scrubReadout);
  const latestIndexRef = useRef(initialFrame);
  const driverRef = useRef<ReturnType<typeof createFrameDriver> | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const ready = hasScene ? sceneReady : true;
  const [playing, setPlaying] = useState(false);
  const [frameStore] = useState(() => createFrameStore(initialFrame));

  useEffect(() => {
    scrubReadoutRef.current = scrubReadout;
  }, [scrubReadout]);

  const publishFrame = useCallback(
    (i: number) => {
      latestIndexRef.current = i;
      frameStore.set(i);
      void sceneRef.current?.setFrame(i);
      replayFrameRef.current?.(i);
      const readout = formatTimeReadout(i, video.fps, durationSec);
      if (scrubRef.current) {
        scrubRef.current.value = String(i);
        scrubRef.current.setAttribute('aria-valuetext', scrubReadoutRef.current?.(i) ?? readout);
      }
      if (timeRef.current) timeRef.current.textContent = readout;
    },
    [durationSec, frameStore, video.fps],
  );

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
    if (offline) {
      publishFrame(initialFrame);
      return;
    }
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (!videoEl.paused) videoEl.pause();
    videoEl.playbackRate = 1;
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
          scrubRef.current.setAttribute('aria-valuetext', scrubReadoutRef.current?.(i) ?? readout);
        }
        if (timeRef.current) timeRef.current.textContent = readout;
      },
    });
    driverRef.current = driver;
    driver.start();
    if (initialFrame > 0) driver.scrub(initialFrame);
    return () => {
      driver.stop();
      driverRef.current = null;
    };
  }, [video, durationSec, initialFrame, frameStore, offline, publishFrame]);

  const scrubTo = useCallback(
    (i: number) => {
      const clamped = clampFrame(i, video.frames);
      latestIndexRef.current = clamped;
      if (offline || !driverRef.current) {
        publishFrame(clamped);
        return;
      }
      driverRef.current.scrub(clamped);
    },
    [offline, publishFrame, video.frames],
  );

  const togglePlay = useCallback(() => {
    if (offline) return;
    const videoEl = videoRef.current;
    if (!videoEl || !ready) return;
    if (videoEl.paused) {
      videoEl.playbackRate = 1;
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [offline, ready]);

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
  };
}
