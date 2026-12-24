// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FullscreenControls } from '../../ui/components/FullscreenControls.js';
import { createFrameStore } from '../../ui/lib/framestore.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('FullscreenControls', () => {
  it('renders playback controls, live time readout, scrub bar, save still, exit fullscreen, and no Esc chip', () => {
    const frame = createFrameStore(0);
    const dispatch = vi.fn();
    const onScrubTo = vi.fn();
    const onSaveStillFrame = vi.fn();
    const onExitFullscreen = vi.fn();

    render(
      <FullscreenControls
        dispatch={dispatch}
        ready
        playing={false}
        fps={30}
        frames={90}
        durationSec={3}
        frame={frame}
        onScrubTo={onScrubTo}
        onSaveStillFrame={onSaveStillFrame}
        onExitFullscreen={onExitFullscreen}
      />,
    );

    const region = screen.getByRole('region', { name: 'Fullscreen playback controls' });
    expect(region.getAttribute('data-hidden')).toBe('false');
    expect(screen.queryByText(/Esc to exit/i)).toBeNull();

    fireEvent.click(within(region).getByRole('button', { name: 'Step back one frame' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'step', frames: -1 });

    fireEvent.click(within(region).getByRole('button', { name: 'Play' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'togglePlay' });

    fireEvent.click(within(region).getByRole('button', { name: 'Step forward one frame' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'step', frames: 1 });

    const time = region.querySelector('.fullscreen-controls-time') as HTMLElement;
    expect(time.textContent).toBe('0:00 / 0:03');

    const scrub = within(region).getByRole<HTMLInputElement>('slider', {
      name: 'Playback position',
    });
    expect(scrub.value).toBe('0');

    act(() => {
      frame.set(30);
    });
    expect(time.textContent).toBe('0:01 / 0:03');
    expect(scrub.value).toBe('30');

    fireEvent.change(scrub, { target: { value: '60' } });
    expect(onScrubTo).toHaveBeenCalledWith(60);

    fireEvent.click(within(region).getByRole('button', { name: 'Save Still Frame' }));
    expect(onSaveStillFrame).toHaveBeenCalledTimes(1);

    fireEvent.click(within(region).getByRole('button', { name: 'Exit fullscreen' }));
    expect(onExitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('tracks data-hidden and focus-within transitions cleanly', () => {
    const onFocusWithinChange = vi.fn();
    render(
      <FullscreenControls
        ready
        fps={30}
        frames={90}
        durationSec={3}
        hidden
        onExitFullscreen={vi.fn()}
        onFocusWithinChange={onFocusWithinChange}
      />,
    );

    const region = screen.getByRole('region', { name: 'Fullscreen playback controls' });
    expect(region.getAttribute('data-hidden')).toBe('true');

    const playBtn = within(region).getByRole('button', { name: 'Play' });
    fireEvent.focus(playBtn);
    expect(onFocusWithinChange).toHaveBeenCalledWith(true);

    fireEvent.blur(playBtn, { relatedTarget: document.body });
    expect(onFocusWithinChange).toHaveBeenCalledWith(false);
  });
});
