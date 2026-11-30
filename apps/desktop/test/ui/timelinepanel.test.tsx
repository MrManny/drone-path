// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TimelinePanel } from '../../ui/components/TimelinePanel.js';

vi.mock('../../ui/components/Filmstrip.js', () => ({
  Filmstrip: () => <div data-testid="filmstrip" />,
}));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// The layout contract tests read the real stylesheet, like transportbar.test.tsx.
let stylesheet: HTMLStyleElement;

beforeAll(() => {
  stylesheet = document.createElement('style');
  stylesheet.textContent = fs.readFileSync(path.join(root, 'ui', 'app', 'globals.css'), 'utf8');
  document.head.append(stylesheet);
});

afterAll(() => {
  stylesheet.remove();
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
}

function renderPanel({
  disabled = false,
  maxFrame = 89,
  frames = 90,
  durationSec = 3,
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
      src="/video"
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
