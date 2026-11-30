// @vitest-environment jsdom
import type { ReactElement } from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PageVideo } from '../../shared/ipc.js';
import type { Playback } from '../../ui/hooks/usePlayback.js';
import { usePlayback } from '../../ui/hooks/usePlayback.js';
import { createFakeScene, flushRaf, installRafStub } from './harness.js';

const VIDEO: PageVideo = { src: '/video', fps: 30, frames: 90, width: 1512, height: 2688 };

const fakeScene = createFakeScene();

let api: Playback;

function Harness({ onRender }: { onRender?: () => void } = {}): ReactElement {
  onRender?.();
  api = usePlayback(VIDEO, 3);
  return (
    <>
      <video ref={api.videoRef} />
      <input type="range" ref={api.scrubRef} />
      <span ref={api.timeRef} />
    </>
  );
}

function scrubAndMark(i: number, which: 'in' | 'out'): void {
  act(() => {
    api.scrubTo(i);
  });
  act(() => {
    api.setLoopPoint(which);
  });
}

interface FakePlayback {
  state: { paused: boolean; ended: boolean; currentTime: number; playbackRate: number };
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

function stubPlayback(): FakePlayback {
  const video = document.querySelector('video') as HTMLVideoElement;
  const state = { paused: true, ended: false, currentTime: 0, playbackRate: 1 };
  const play = vi.fn(() => {
    state.paused = false;
    state.ended = false;
    return Promise.resolve();
  });
  const pause = vi.fn(() => {
    state.paused = true;
  });
  vi.spyOn(video, 'play').mockImplementation(play);
  vi.spyOn(video, 'pause').mockImplementation(pause);
  Object.defineProperty(video, 'paused', { get: () => state.paused, configurable: true });
  Object.defineProperty(video, 'ended', { get: () => state.ended, configurable: true });
  Object.defineProperty(video, 'currentTime', {
    get: () => state.currentTime,
    set: (v: number) => {
      state.currentTime = v;
    },
    configurable: true,
  });
  Object.defineProperty(video, 'playbackRate', {
    get: () => state.playbackRate,
    set: (v: number) => {
      state.playbackRate = v;
    },
    configurable: true,
  });
  return { state, play, pause };
}

beforeEach(() => {
  vi.clearAllMocks();
  installRafStub();
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe('usePlayback', () => {
  it('seeks the video into the target frame span and rewrites the scrubber and time text', () => {
    render(<Harness />);
    const media = stubPlayback();
    act(() => {
      api.scrubTo(30);
    });
    act(() => flushRaf());
    expect(media.state.currentTime).toBeCloseTo(30.5 / 30);
    expect((document.querySelector('input') as HTMLInputElement).value).toBe('30');
    expect(document.querySelector('span')?.textContent).toBe('0:01 / 0:03');
  });

  it('keeps the scrubber aria-valuetext on the time readout', () => {
    render(<Harness />);
    stubPlayback();
    act(() => {
      api.scrubTo(30);
    });
    act(() => flushRaf());
    const scrubber = document.querySelector('input') as HTMLInputElement;
    expect(scrubber.getAttribute('aria-valuetext')).toBe('0:01 / 0:03');
  });

  it('applies the frame the driver already reached when the scene arrives', () => {
    render(<Harness />);
    stubPlayback();
    act(() => {
      api.scrubTo(30);
    });
    act(() => flushRaf());
    api.handleScene(fakeScene);
    expect(fakeScene.setFrame).toHaveBeenCalledWith(30);
  });

  it('seeds 3D at the current frame and shares each scrub with the 2D scene', () => {
    render(<Harness />);
    stubPlayback();
    api.handleScene(fakeScene);
    act(() => api.scrubTo(30));
    act(() => flushRaf());
    const replayFrame = vi.fn();
    api.handleReplayFrame(replayFrame);
    expect(replayFrame).toHaveBeenLastCalledWith(30);

    act(() => api.scrubTo(60));
    act(() => flushRaf());
    expect(replayFrame).toHaveBeenLastCalledWith(60);
    expect(fakeScene.setFrame).toHaveBeenLastCalledWith(60);

    api.handleReplayFrame(null);
    act(() => api.scrubTo(10));
    act(() => flushRaf());
    expect(replayFrame).toHaveBeenCalledTimes(2);
    expect(fakeScene.setFrame).toHaveBeenLastCalledWith(10);
  });

  it('gates toggling on the ready flag, then plays and pauses the media', async () => {
    render(<Harness />);
    const media = stubPlayback();
    api.togglePlay();
    expect(media.play).not.toHaveBeenCalled();
    api.handleScene(fakeScene);
    await waitFor(() => expect(api.ready).toBe(true));
    api.togglePlay();
    expect(media.play).toHaveBeenCalledTimes(1);
    api.togglePlay();
    expect(media.pause).toHaveBeenCalledTimes(1);
  });

  it('parks playback before stepping a frame', () => {
    render(<Harness />);
    const media = stubPlayback();
    media.state.paused = false;
    act(() => {
      api.stepBy(1);
    });
    expect(media.pause).toHaveBeenCalledTimes(1);
  });

  it('stacks rapid steps onto the head frame', () => {
    render(<Harness />);
    const media = stubPlayback();
    act(() => {
      api.stepBy(1);
      api.stepBy(1);
      api.stepBy(1);
    });
    act(() => flushRaf());
    expect(media.state.currentTime).toBeCloseTo(3.5 / 30);
  });

  it('clamps stepping at the frame range', () => {
    render(<Harness />);
    const media = stubPlayback();
    act(() => {
      api.stepBy(-1);
    });
    act(() => flushRaf());
    expect(media.state.currentTime).toBeCloseTo(0.5 / 30);
    act(() => {
      api.scrubTo(89);
      api.stepBy(1);
    });
    act(() => flushRaf());
    expect(media.state.currentTime).toBeCloseTo(89.5 / 30);
  });

  it('marks loop points at the head frame and clears them', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(30, 'in');
    scrubAndMark(60, 'out');
    expect(api.loop).toEqual({ in: 30, out: 60 });
    act(() => {
      api.clearLoop();
    });
    expect(api.loop).toEqual({ in: null, out: null });
  });

  it('supersedes a stale out point when the in point lands past it', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(60, 'out');
    scrubAndMark(70, 'in');
    expect(api.loop).toEqual({ in: 70, out: null });
    scrubAndMark(20, 'in');
    expect(api.loop).toEqual({ in: 20, out: null });
  });

  it('supersedes a stale in point when the out point lands before it', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(30, 'in');
    scrubAndMark(10, 'out');
    expect(api.loop).toEqual({ in: null, out: 10 });
    scrubAndMark(50, 'out');
    expect(api.loop).toEqual({ in: null, out: 50 });
  });

  it('clamps a dragged handle against the live loop state (#245)', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(30, 'in');
    scrubAndMark(60, 'out');
    act(() => {
      api.setLoopFrame('out', 50);
    });
    act(() => {
      api.setLoopFrame('in', 71);
    });
    expect(api.loop).toEqual({ in: 49, out: 50 });
  });

  it('does not resurrect a point cleared while its handle is held (#245)', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(50, 'in');
    act(() => {
      api.clearLoop();
    });
    act(() => {
      api.setLoopFrame('in', 70);
    });
    expect(api.loop).toEqual({ in: null, out: null });
  });

  it('leaves a superseded point cleared while its handle is held (#245)', () => {
    render(<Harness />);
    stubPlayback();
    scrubAndMark(30, 'in');
    scrubAndMark(60, 'out');
    scrubAndMark(20, 'out');
    act(() => {
      api.setLoopFrame('in', 44);
    });
    expect(api.loop).toEqual({ in: null, out: 20 });
  });

  it('resumes an ended loop at the loop start, not the file start', async () => {
    render(<Harness />);
    const media = stubPlayback();
    let timeAtPlay = -1;
    media.play.mockImplementation(() => {
      timeAtPlay = media.state.currentTime;
      media.state.paused = false;
      media.state.ended = false;
      return Promise.resolve();
    });
    api.handleScene(fakeScene);
    await waitFor(() => expect(api.ready).toBe(true));
    scrubAndMark(30, 'in');
    scrubAndMark(60, 'out');
    media.state.ended = true;
    media.state.paused = true;
    act(() => {
      api.togglePlay();
    });
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(timeAtPlay).toBeCloseTo(30.5 / 30);
    expect(media.state.currentTime).toBeCloseTo(30.5 / 30);
  });

  it('resumes an ended lone in point at that point, not the file start', async () => {
    render(<Harness />);
    const media = stubPlayback();
    let timeAtPlay = -1;
    media.play.mockImplementation(() => {
      timeAtPlay = media.state.currentTime;
      media.state.paused = false;
      media.state.ended = false;
      return Promise.resolve();
    });
    api.handleScene(fakeScene);
    await waitFor(() => expect(api.ready).toBe(true));
    scrubAndMark(30, 'in');
    media.state.ended = true;
    media.state.paused = true;
    act(() => {
      api.togglePlay();
    });
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(timeAtPlay).toBeCloseTo(30.5 / 30);
    expect(media.state.currentTime).toBeCloseTo(30.5 / 30);
  });

  it('applies the playback rate to the media element', () => {
    render(<Harness />);
    const media = stubPlayback();
    act(() => {
      api.setSpeed(3);
    });
    expect(media.state.playbackRate).toBe(3);
    expect(api.speed).toBe(3);
  });

  it('notifies frame subscribers on scrub without re-rendering the hook owner (#475)', () => {
    const renders = vi.fn();
    render(<Harness onRender={renders} />);
    stubPlayback();
    const countAfterMount = renders.mock.calls.length;

    const listener = vi.fn();
    const unsubscribe = api.subscribeFrame(listener);
    expect(listener).toHaveBeenCalledExactlyOnceWith(0);

    act(() => api.scrubTo(2));
    act(() => flushRaf());
    expect(listener).toHaveBeenLastCalledWith(2);
    expect(renders.mock.calls.length).toBe(countAfterMount);

    unsubscribe();
    act(() => api.scrubTo(5));
    act(() => flushRaf());
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
