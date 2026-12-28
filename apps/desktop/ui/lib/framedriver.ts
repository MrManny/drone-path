import type { PageVideo } from '../../shared/ipc.js';
import { clampFrame, frameFromMediaTime, frameMidTime } from './frametime.js';

interface FrameDriverOpts {
  video: HTMLVideoElement;
  meta: PageVideo;
  applyFrame: (i: number) => void;
  onIndex: (i: number) => void;
}

interface FrameDriver {
  scrub(i: number): void;
  start(): void;
  stop(): void;
}

export function createFrameDriver(opts: FrameDriverOpts): FrameDriver {
  const { video, meta } = opts;
  const { fps, frames } = meta;
  let shownIdx = -1;
  let pendingScrub: number | null = null;
  let running = false;
  let rafId = 0;
  let presentedId = 0;

  function commit(i: number): void {
    if (i === shownIdx) return;
    shownIdx = i;
    opts.applyFrame(i);
    opts.onIndex(i);
  }

  function seekToFrame(i: number): void {
    video.currentTime = frameMidTime(i, fps);
  }

  // The presented frame's mediaTime maps to the frame index via floor: round
  // would make the map lead the footage by half a frame.
  function onPresentedFrame(_now: number, meta_: { mediaTime: number }): void {
    if (!running) return;
    // A frame decoded before the seek can still be presented during it; the
    // seek target is already committed, so following it would rewind the playhead.
    if (!video.seeking) commit(frameFromMediaTime(meta_.mediaTime, fps, frames));
    presentedId = video.requestVideoFrameCallback(onPresentedFrame);
  }
  const usePresented = typeof video.requestVideoFrameCallback === 'function';

  function tick(_now: number): void {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (pendingScrub !== null) {
      const seekTo = pendingScrub;
      pendingScrub = null;
      seekToFrame(seekTo);
      commit(seekTo);
    } else if (!video.paused && !video.ended && !usePresented) {
      commit(frameFromMediaTime(video.currentTime, fps, frames));
    }
  }

  return {
    scrub(i: number): void {
      pendingScrub = clampFrame(i, frames);
    },
    start(): void {
      if (running) return;
      running = true;
      if (usePresented && presentedId === 0) {
        presentedId = video.requestVideoFrameCallback(onPresentedFrame);
      }
      rafId = requestAnimationFrame(tick);
    },
    stop(): void {
      running = false;
      cancelAnimationFrame(rafId);
      if (usePresented && presentedId !== 0) {
        video.cancelVideoFrameCallback(presentedId);
        presentedId = 0;
      }
    },
  };
}
