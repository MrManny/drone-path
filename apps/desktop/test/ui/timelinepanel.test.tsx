// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TimelinePanel } from '../../ui/components/TimelinePanel.js';
import { createFrameStore } from '../../ui/lib/framestore.js';
import type { FrameSource } from '../../ui/lib/framestore.js';
import type { TimelineData } from '../../ui/lib/timelinedata.js';
import { mountDesktopStyles } from './stylesheet.js';

vi.mock('../../ui/components/Filmstrip.js', () => ({
  Filmstrip: () => <div data-testid="filmstrip" />,
}));

// The layout contract tests read the real stylesheet, like transportbar.test.tsx.
beforeAll(() => {
  const stylesheet = mountDesktopStyles();
  return () => stylesheet.remove();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface RenderOptions {
  disabled?: boolean;
  maxFrame?: number;
  frames?: number;
  durationSec?: number;
  data?: TimelineData;
  frame?: FrameSource;
}

function renderPanel({
  disabled = false,
  maxFrame = 89,
  frames = 90,
  durationSec = 3,
  data,
  frame,
}: RenderOptions = {}) {
  const scrubTo = vi.fn();
  const scrubRef = createRef<HTMLInputElement>();
  const playheadRef = createRef<HTMLDivElement>();
  render(
    <TimelinePanel
      disabled={disabled}
      fps={30}
      frames={frames}
      durationSec={durationSec}
      maxFrame={maxFrame}
      scrubTo={scrubTo}
      scrubRef={scrubRef}
      playheadRef={playheadRef}
      frame={frame}
      src="/video"
      data={data}
    />,
  );
  return { scrubTo, scrubRef, playheadRef };
}

describe('TimelinePanel header', () => {
  it('titles the panel as an h2 and labels the timeline region (#411)', () => {
    renderPanel();
    expect(screen.getByRole('heading', { level: 2, name: 'Timeline' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Timeline' })).toBeTruthy();
    expect(screen.queryByText('Playback & loop points')).toBeNull();
  });

  it('renders no in/out buttons or loop readout', () => {
    renderPanel();
    expect(screen.queryByRole('group', { name: 'In and out points' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set in point' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set out point' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear in and out points' })).toBeNull();
    expect(document.querySelector('.loop-readout')).toBeNull();
  });
});

describe('TimelinePanel data lanes', () => {
  it('labels the lanes and seeks to the start of an accessible shot button', () => {
    const { scrubTo } = renderPanel({
      data: {
        lanes: [{ metric: 'speed', points: [{ time: 0, value: 3 }] }],
        shots: [{
          type: 'orbit', startSec: 1.5, endSec: 2.5, durationSec: 1, smoothness: 0.8,
          exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 5,
        }],
      },
    });
    expect(screen.getByText('Speed')).toBeTruthy();
    expect(screen.queryByText('Altitude')).toBeNull();
    expect(screen.queryByText('Sharpness')).toBeNull();
    const orbit = screen.getByRole('button', { name: 'Seek to Orbit at 0:01.5' });
    expect(orbit.textContent).toBe('Orbit');
    orbit.focus();
    expect(document.activeElement).toBe(orbit);
    fireEvent.click(orbit);
    expect(scrubTo).toHaveBeenCalledWith(45);
  });

  it('seeks inside the selected shot when its start falls between frames', () => {
    const metrics = { durationSec: 1, smoothness: 0.8, exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 5 };
    const { scrubTo } = renderPanel({
      data: {
        lanes: [],
        shots: [
          { ...metrics, type: 'hover', startSec: 0, endSec: 1.501 },
          { ...metrics, type: 'orbit', startSec: 1.501, endSec: 2.5 },
        ],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Seek to Orbit at 0:01.5' }));
    expect(scrubTo).toHaveBeenCalledWith(46);
  });

  it('highlights the active shot and updates the header readout as the playhead moves', () => {
    const metrics = { durationSec: 1.5, smoothness: 0.8, exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 5 };
    const frame = createFrameStore(10);
    renderPanel({
      frame,
      data: {
        lanes: [],
        shots: [
          { ...metrics, type: 'hover', startSec: 0, endSec: 1.5 },
          { ...metrics, type: 'orbit', startSec: 1.5, endSec: 3 },
        ],
      },
    });
    const hoverBtn = screen.getByRole('button', { name: 'Seek to Hover at 0:00.0' });
    const orbitBtn = screen.getByRole('button', { name: 'Seek to Orbit at 0:01.5' });
    expect(hoverBtn.getAttribute('data-active')).toBe('true');
    expect(orbitBtn.getAttribute('data-active')).toBeNull();
    expect(document.querySelector('.timeline-current-shot')?.textContent).toBe('Hover');

    act(() => frame.set(60));
    expect(hoverBtn.getAttribute('data-active')).toBeNull();
    expect(orbitBtn.getAttribute('data-active')).toBe('true');
    expect(document.querySelector('.timeline-current-shot')?.textContent).toBe('Orbit');

    // End frame remains inside the final shot.
    act(() => frame.set(90));
    expect(orbitBtn.getAttribute('data-active')).toBe('true');
  });
});

describe('TimelinePanel ruler', () => {
  it('labels the ticks with time text over the recording', () => {
    renderPanel({ durationSec: 3 });
    const ticks = [...document.querySelectorAll('.ruler-tick')].map((t) => t.textContent);
    expect(ticks).toEqual(['0:00', '0:01', '0:02', '0:03']);
  });
});

describe('TimelinePanel track', () => {
  it('runs the filmstrip as one continuous strip with no track-label column', () => {
    renderPanel();
    expect(document.querySelector('.track-label')).toBeNull();
    expect(document.querySelector('.track-row')).toBeNull();
    const track = document.querySelector('.track') as HTMLElement;
    expect(track.parentElement?.className).toBe('timeline');
    expect(track.querySelector('[data-testid="filmstrip"]')).toBeTruthy();
    expect(track.querySelector('input[type="range"]')).toBeTruthy();
    expect(document.querySelector('.loop-band')).toBeNull();
    expect(document.querySelectorAll('.loop-handle')).toHaveLength(0);
  });

  it('renders the filmstrip slot and the accessible scrubber', () => {
    renderPanel();
    expect(screen.getByTestId('filmstrip')).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Playback position' })).toBeTruthy();
  });

  it('scrubs through the owner', () => {
    const { scrubTo } = renderPanel();
    fireEvent.change(screen.getByRole('slider', { name: 'Playback position' }), {
      target: { value: '42' },
    });
    expect(scrubTo).toHaveBeenCalledWith(42);
  });

  it('announces the scrubber position as a time, not a frame index', () => {
    renderPanel();
    const slider = screen.getByRole('slider', { name: 'Playback position' });
    fireEvent.change(slider, { target: { value: '42' } });
    expect(slider.getAttribute('aria-valuetext')).toBe('0:01 / 0:03');
  });
});

describe('TimelinePanel disabled mode', () => {
  it('drops the filmstrip and disables the scrubber while nothing is loaded', () => {
    renderPanel({ disabled: true });
    expect(screen.queryByTestId('filmstrip')).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>('slider', { name: 'Playback position' }).disabled,
    ).toBe(true);
  });

  it('keeps the track, playhead and ruler holding the row geometry', () => {
    renderPanel({ disabled: true, frames: 0, maxFrame: 0, durationSec: 0 });
    expect(document.querySelector('.track')).toBeTruthy();
    expect(document.querySelector('.playhead')).toBeTruthy();
    expect(document.querySelector('.ruler')).toBeTruthy();
    expect(document.querySelector('.loop-band')).toBeNull();
    expect(document.querySelectorAll('.loop-handle')).toHaveLength(0);
  });

  it('defaults player props when rendered with disabled alone', () => {
    render(<TimelinePanel disabled />);
    expect(screen.queryByTestId('filmstrip')).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>('slider', { name: 'Playback position' }).disabled,
    ).toBe(true);
  });
});
