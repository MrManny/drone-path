'use client';

import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { PageVideo } from '../../shared/ipc.js';
import type { Scene } from 'drone-path-engine/renderer/scene';
import { createFrameDriver } from '../lib/framedriver.js';
import { clampFrame, formatTimeReadout, frameMidTime, framesForSeconds } from '../lib/frametime.js';
import type { LoopState } from '../lib/loop.js';
import { clampHandleFrame, markLoopPoint, resolveLoop } from '../lib/loop.js';
import type { StripTelemetry, TelemetrySource } from '../lib/stripreadout.js';
import { sameStripTelemetry, stripTelemetryAt } from '../lib/stripreadout.js';

const NO_LOOP: LoopState = { in: null, out: null };

export interface Playback {
  ready: boolean;
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  speed: 1 | 2 | 3 | 4;
  setSpeed: (rate: 1 | 2 | 3 | 4) => void;
  loop: LoopState;
  setLoopPoint: (which: 'in' | 'out') => void;
  setLoopFrame: (which: 'in' | 'out', frame: number) => void;
  clearLoop: () => void;
  telemetry: StripTelemetry;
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
  loopControl?: [LoopState, Dispatch<SetStateAction<LoopState>>],
  initialSeekSec?: number,
  telemetrySource?: TelemetrySource,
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
  const telemetrySourceRef = useRef<TelemetrySource | undefined>(telemetrySource);
  const latestIndexRef = useRef(initialFrame);
  const driverRef = useRef<ReturnType<typeof createFrameDriver> | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 3 | 4>(1);
  const [internalLoop, setInternalLoop] = useState<LoopState>(NO_LOOP);
  const [loop, setLoop] = loopControl ?? [internalLoop, setInternalLoop];
  const [telemetry, setTelemetry] = useState<StripTelemetry>(() =>
    stripTelemetryAt(telemetrySource, initialFrame),
  );

  const handleScene = useCallback((scene: Scene) => {
    sceneRef.current = scene;
    void scene.setFrame(latestIndexRef.current);
    setReady(true);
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
        const nextTelemetry = stripTelemetryAt(telemetrySourceRef.current, i);
        setTelemetry((prev) => (sameStripTelemetry(prev, nextTelemetry) ? prev : nextTelemetry));
        const readout = formatTimeReadout(i, video.fps, durationSec);
        if (scrubRef.current) {
          scrubRef.current.value = String(i);
          // The slider announces its position as a time, not a frame index.
          scrubRef.current.setAttribute('aria-valuetext', readout);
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
  }, [video, durationSec, initialFrame]);

  useEffect(() => {
    telemetrySourceRef.current = telemetrySource;
    const next = stripTelemetryAt(telemetrySource, latestIndexRef.current);
    setTelemetry((prev) => (sameStripTelemetry(prev, next) ? prev : next));
  }, [telemetrySource]);

  useEffect(() => {
    driverRef.current?.setLoop(loop);
  }, [video, loop]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) videoEl.playbackRate = speed;
  }, [speed, video]);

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
      const active = resolveLoop(loop, video.frames - 1);
      if (videoEl.ended && active && active.in < active.out) {
        videoEl.currentTime = frameMidTime(active.in, video.fps);
        latestIndexRef.current = active.in;
      }
      videoEl.play().catch(() => {});
    } else {
      videoEl.pause();
    }
  }, [ready, loop, video.fps, video.frames]);

  const stepBy = useCallback(
    (deltaFrames: number) => {
      const videoEl = videoRef.current;
      if (videoEl && !videoEl.paused) videoEl.pause();
      scrubTo(latestIndexRef.current + deltaFrames);
    },
    [scrubTo],
  );

  const setLoopPoint = useCallback((which: 'in' | 'out') => {
    setLoop((prev) => markLoopPoint(prev, which, latestIndexRef.current));
  }, [setLoop]);

  const setLoopFrame = useCallback(
    (which: 'in' | 'out', frame: number) => {
      setLoop((prev) => {
        // A drag writes against the live state: a clamp captured when the
        // gesture started can cross a point moved mid-drag, and a point
        // cleared mid-drag stays cleared (#245).
        if (prev[which] === null) return prev;
        return { ...prev, [which]: clampHandleFrame(which, frame, prev, video.frames - 1) };
      });
    },
    [video.frames, setLoop],
  );

  const clearLoop = useCallback(() => setLoop(NO_LOOP), [setLoop]);

  return {
    ready,
    playing,
    setPlaying,
    speed,
    setSpeed,
    loop,
    setLoopPoint,
    setLoopFrame,
    clearLoop,
    telemetry,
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
