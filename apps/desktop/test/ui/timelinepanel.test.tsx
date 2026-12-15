// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TimelinePanel } from '../../ui/components/TimelinePanel.js';
import { createFrameStore } from '../../ui/lib/framestore.js';
import type { FrameSource } from '../../ui/lib/framestore.js';
import type { TimelineData } from '../../ui/lib/timelinedata.js';
import { pointer } from './harness.js';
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
  highlightRange?: { startSec: number; endSec: number } | null;
}

function renderPanel({
  disabled = false,
  maxFrame = 89,
  frames = 90,
  durationSec = 3,
  data,
  frame,
  highlightRange = null,
}: RenderOptions = {}) {
  const scrubTo = vi.fn();
  const scrubRef = createRef<HTMLInputElement>();
  render(
    <TimelinePanel
      disabled={disabled}
      fps={30}
      frames={frames}
      durationSec={durationSec}
      maxFrame={maxFrame}
      scrubTo={scrubTo}
      scrubRef={scrubRef}
      frame={frame}
      src="/video"
      data={data}
      highlightRange={highlightRange}
    />,
  );
  return { scrubTo, scrubRef };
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

  it('exposes shot range, type, smoothness, and exposure stability on hover and focus, and Distance from frame center on hover and focus', () => {
    const frame = createFrameStore(30);
    renderPanel({
      maxFrame: 1200,
      frames: 1201,
      durationSec: 40,
      frame,
      highlightRange: { startSec: 10, endSec: 16 },
      data: {
        lanes: [
          {
            metric: 'centerDistance',
            points: [
              { time: 1, value: 12, x: 0.12, y: -0.04 },
              { time: 10, value: 8, x: 0.05, y: 0.06 },
              { time: 16, value: 14, x: -0.1, y: 0.08 },
            ],
          },
        ],
        shots: [
          {
            type: 'smooth-glide',
            startSec: 10,
            endSec: 16,
            durationSec: 6,
            smoothness: 0.91,
            exposureStable: true,
            meanSpeedMps: 4,
            meanYawRateDegPerSec: 1,
          },
        ],
      },
    });

    // Highlighted range band is rendered and timeline is zoomed with context.
    const highlight = document.querySelector<HTMLElement>('.timeline-range-highlight');
    expect(highlight?.getAttribute('data-highlighted')).toBe('true');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fit to recording' }).disabled).toBe(false);

    // Focusing a shot exposes range, type, smoothness, and exposure stability in accessible details and tooltip.
    const shotBtn = screen.getByRole('button', { name: 'Seek to Smooth glide at 0:10.0' });
    const desc = document.getElementById(shotBtn.getAttribute('aria-describedby')!);
    expect(desc?.textContent).toBe('Smooth glide, 0:10.0–0:16.0, Smoothness 0.91, Exposure Stable');

    fireEvent.focus(shotBtn);
    const tooltip = screen.getByRole('tooltip');
    const terms = Object.fromEntries(
      [...tooltip.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]),
    );
    expect(terms['Shot segments']).toBe('Smooth glide');
    expect(terms['Range']).toBe('0:10.0–0:16.0');
    expect(terms['Smoothness']).toBe('0.91');
    expect(terms['Exposure']).toBe('Stable');

    fireEvent.blur(shotBtn);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Focusing the Distance from frame center lane shows estimated 2D position and distance.
    const framingLane = screen.getByRole('group', { name: 'Distance from frame center' });
    fireEvent.focus(framingLane);
    const framingTooltip = screen.getByRole('tooltip');
    expect(framingTooltip.textContent).toContain('Distance from frame center');
    expect(framingTooltip.textContent).toContain('12% (x 0.12, y -0.04)');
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

describe('TimelinePanel viewport', () => {
  function renderLongRecording(frame = createFrameStore(300)) {
    const { scrubTo } = renderPanel({ maxFrame: 1200, frames: 1201, durationSec: 40, frame });
    const ruler = document.querySelector<HTMLElement>('.ruler')!;
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Playback position' });
    const rect = new DOMRect(100, 0, 600, 20);
    vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(rect);
    return {
      ruler, slider, scrubTo, frame,
      zoomIn: screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom in' }),
      zoomOut: screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' }),
      fit: screen.getByRole<HTMLButtonElement>('button', { name: 'Fit to recording' }),
      playhead: document.querySelector<HTMLDivElement>('.playhead')!,
    };
  }

  it('pans by one visible range and fits from the focused scrubber without seeking', () => {
    const { fit, zoomIn, zoomOut, slider, frame, scrubTo, playhead } = renderLongRecording(createFrameStore(600));
    expect(zoomOut.disabled).toBe(true);
    fireEvent.click(zoomIn);
    fireEvent.click(zoomIn);
    expect(playhead.style.left).toBe('50%');
    expect(fit.disabled).toBe(false);
    slider.focus();
    expect(fireEvent.keyDown(slider, { key: 'PageDown' })).toBe(false);
    expect(playhead.hidden).toBe(true);
    // At frame 900, the panned viewport [750, 1050] puts the playhead at its center.
    act(() => frame.set(900));
    expect(playhead.style.left).toBe('50%');
    fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(playhead.hidden).toBe(true);
    fireEvent.keyDown(slider, { key: '0' });
    expect(playhead.style.left).toBe('75%');
    expect(fit.disabled).toBe(true);
    expect(frame.get()).toBe(900);
    expect(scrubTo).not.toHaveBeenCalled();
  });

  it('zooms around the pointer and pans with horizontal and Shift+wheel gestures', () => {
    const { fit, ruler, frame, scrubTo, playhead } = renderLongRecording();
    expect(playhead.style.left).toBe('25%');
    expect(fireEvent.wheel(ruler, { ctrlKey: true, deltaY: -180, clientX: 250 })).toBe(false);
    expect(playhead.style.left).toBe('25%');
    fireEvent.wheel(ruler, { deltaX: 120 });
    expect(playhead.style.left).toBe('5%');
    fireEvent.wheel(ruler, { shiftKey: true, deltaY: -120 });
    expect(playhead.style.left).toBe('25%');
    expect(fireEvent.wheel(ruler, { deltaY: 100 })).toBe(true);
    expect(playhead.style.left).toBe('25%');
    expect(frame.get()).toBe(300);
    expect(scrubTo).not.toHaveBeenCalled();
    fireEvent.click(fit);
    expect(fit.disabled).toBe(true);
  });

  it('renders icon-only viewport controls with accessible labels and tooltips', () => {
    const { zoomIn, zoomOut, fit } = renderLongRecording();
    for (const [button, label] of [
      [zoomIn, 'Zoom in'],
      [zoomOut, 'Zoom out'],
      [fit, 'Fit to recording'],
    ] as const) {
      expect(button.textContent).toBe('');
      expect(button.getAttribute('aria-label')).toBe(label);
      expect(button.getAttribute('title')).toBe(label);
      expect(button.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    }
  });

  it('maps a pointer seek to the visible range while preserving the full slider range', () => {
    const { slider, scrubTo, zoomIn } = renderLongRecording();
    fireEvent.click(zoomIn);
    pointer('pointerdown', slider, { clientX: 250 });
    expect(scrubTo).toHaveBeenCalledWith(450);
    expect(slider.max).toBe('1200');
    expect(slider.getAttribute('aria-valuetext')).toBe('0:15 / 0:40');
    pointer('pointerdown', slider, { clientX: 100 });
    pointer('pointerdown', slider, { clientX: 700 });
    expect(scrubTo.mock.calls).toEqual([[450], [300], [900]]);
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
