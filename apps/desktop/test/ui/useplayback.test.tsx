// @vitest-environment jsdom
import type { ReactElement } from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PageVideo } from '../../shared/ipc.js';
import { MapStrip } from '../../ui/components/MapStrip.js';
import type { Playback } from '../../ui/hooks/usePlayback.js';
import { usePlayback } from '../../ui/hooks/usePlayback.js';
import type { TelemetrySource } from '../../ui/lib/stripreadout.js';
import { createFakeScene, flushRaf, installRafStub } from './harness.js';

const VIDEO: PageVideo = { src: '/video', fps: 30, frames: 90, width: 1512, height: 2688 };

const fakeScene = createFakeScene();

let api: Playback;

function Harness({
  telemetry,
  onRender,
}: { telemetry?: TelemetrySource; onRender?: () => void } = {}): ReactElement {
  onRender?.();
  api = usePlayback(VIDEO, 3, undefined);
  return (
    <>
      <video ref={api.videoRef} />
      <input type="range" ref={api.scrubRef} />
      <span ref={api.timeRef} />
      {telemetry ? (
        <MapStrip layout="split" telemetrySource={telemetry} frame={api.frame} visibleZoom={14} />
      ) : null}
    </>
  );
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

  it('always plays at 1× without exposing speed controls', async () => {
    render(<Harness />);
    const media = stubPlayback();
    expect('speed' in api).toBe(false);
    expect('setSpeed' in api).toBe(false);
    api.handleScene(fakeScene);
    await waitFor(() => expect(api.ready).toBe(true));
    api.togglePlay();
    expect(media.state.playbackRate).toBe(1);
    act(() => {
      api.stepBy(1);
    });
    expect(media.state.playbackRate).toBe(1);
  });

  it('publishes each frame through the frame store without re-rendering the player root', () => {
    const renders = vi.fn();
    render(<Harness onRender={renders} />);
    stubPlayback();
    expect(api.frame.get()).toBe(0);
    const listener = vi.fn();
    const unsubscribe = api.frame.subscribe(listener);
    const countAfterMount = renders.mock.calls.length;

    for (const frame of [1, 2, 30, 89]) {
      act(() => api.scrubTo(frame));
      act(() => flushRaf());
      expect(api.frame.get()).toBe(frame);
    }
    expect(listener).toHaveBeenCalledTimes(4);
    expect(renders.mock.calls.length).toBe(countAfterMount);
    unsubscribe();
  });

  it('keeps the strip readout live while per-frame updates skip the player root (#475)', () => {
    const telemetry: TelemetrySource = {
      hud: { heading: false, alt: true, speed: true },
      speed: [0, 0.04, 2.5, null],
      alt: [0, 0.2, -4.4, 9],
    };
    const renders = vi.fn();
    const { container } = render(<Harness telemetry={telemetry} onRender={renders} />);
    stubPlayback();
    const readout = () => container.querySelector('.map-strip-telemetry')?.textContent;
    expect(readout()).toBe('Speed: 0.0 m/s · Altitude: 0 m');
    const countAfterMount = renders.mock.calls.length;

    act(() => api.scrubTo(2));
    act(() => flushRaf());
    expect(readout()).toBe('Speed: 2.5 m/s · Altitude: -4 m');

    act(() => api.scrubTo(3));
    act(() => flushRaf());
    expect(readout()).toBe('Altitude: 9 m');
    expect(renders.mock.calls.length).toBe(countAfterMount);
  });
});
