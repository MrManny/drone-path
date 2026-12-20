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

export const PLAYBACK_RATES = [0.5, 1, 1.5, 2, 4] as const;

export interface Playback {
  ready: boolean;
  playing: boolean;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  shuttle: (direction: -1 | 1) => void;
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
  const [playbackRate, setPlaybackRateState] = useState(1);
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

  const setPlaybackRate = useCallback((rate: number) => {
    const clamped = Math.max(0.25, Math.min(4, rate));
    setPlaybackRateState(clamped);
    if (videoRef.current) {
      videoRef.current.playbackRate = clamped;
    }
  }, []);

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
      videoEl.playbackRate = playbackRate;
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [offline, playbackRate, ready]);

  const shuttle = useCallback(
    (direction: -1 | 1) => {
      if (offline) {
        const delta = Math.max(1, Math.round(video.fps)) * direction;
        scrubTo(latestIndexRef.current + delta);
        return;
      }
      const videoEl = videoRef.current;
      if (!videoEl || !ready) return;
      if (direction > 0) {
        if (videoEl.paused) {
          setPlaybackRate(1);
          videoEl.play().catch(() => {});
        } else {
          const next = PLAYBACK_RATES.find((r) => r > videoEl.playbackRate) ?? 4;
          setPlaybackRate(next);
        }
      } else {
        if (!videoEl.paused && videoEl.playbackRate > 1) {
          const prev = [...PLAYBACK_RATES].reverse().find((r) => r < videoEl.playbackRate) ?? 1;
          setPlaybackRate(prev);
        } else {
          if (!videoEl.paused) videoEl.pause();
          const delta = Math.max(1, Math.round(video.fps));
          scrubTo(latestIndexRef.current - delta);
        }
      }
    },
    [offline, ready, scrubTo, setPlaybackRate, video.fps],
  );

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
    playbackRate,
    setPlaybackRate,
    shuttle,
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
