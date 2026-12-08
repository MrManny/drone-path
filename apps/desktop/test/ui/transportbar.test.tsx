// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransportBar } from '../../ui/components/TransportBar.js';
import { mountDesktopStyles } from './stylesheet.js';

beforeAll(() => {
  const stylesheet = mountDesktopStyles();
  return () => stylesheet.remove();
});

afterEach(cleanup);

function renderBar(
  overrides: Partial<Parameters<typeof TransportBar>[0]> = {},
  container?: HTMLElement,
) {
  const dispatch = vi.fn();
  const timeRef = createRef<HTMLSpanElement>();
  render(
    <TransportBar
      dispatch={dispatch}
      ready
      playing={false}
      fps={30}
      durationSec={3}
      timeRef={timeRef}
      {...overrides}
    />,
    container ? { container } : undefined,
  );
  return { dispatch, timeRef };
}

describe('TransportBar', () => {
  it('dispatches the skip actions from the transport buttons', () => {
    const { dispatch } = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Jump to start' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'seekStart' });
    fireEvent.click(screen.getByRole('button', { name: 'Jump to end' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'seekEnd' });
    expect(screen.getByRole('button', { name: 'Jump to start' }).getAttribute('title')).toBe(
      'Jump to start (Home)',
    );
    expect(screen.getByRole('button', { name: 'Jump to end' }).getAttribute('title')).toBe(
      'Jump to end (End)',
    );
  });

  it('toggles playback from the play button', () => {
    const { dispatch } = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'togglePlay' });
  });

  it.for([
    { ready: true, playing: false, label: 'Play', disabled: false },
    { ready: true, playing: true, label: 'Pause', disabled: false },
    { ready: false, playing: false, label: 'Play', disabled: true },
  ])('shows $label while ready is $ready and playing is $playing', ({ ready, playing, label, disabled }) => {
    renderBar({ ready, playing });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: label });
    expect(button.disabled).toBe(disabled);
  });

  it('shows the position readout from raw values', () => {
    const { timeRef } = renderBar();
    expect(timeRef.current?.textContent).toBe('0:00 / 0:03');
  });

  it('omits playback speed controls', () => {
    renderBar();
    expect(screen.queryByRole('group', { name: 'Playback speed' })).toBeNull();
    for (const label of ['1×', '2×', '3×', '4×']) {
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
  });
});

describe('TransportBar arrangement', () => {
  function regions() {
    const children = Array.from((document.querySelector('.transport') as HTMLElement).children);
    return { children, readout: children[0], cluster: children[1] };
  }

  it('places the time readout and the control cluster left to center', () => {
    renderBar();
    const { children, readout, cluster } = regions();
    expect(children.map((region) => region.className)).toEqual([
      'readout transport-time',
      'transport-group transport-cluster',
    ]);
    expect(readout.textContent).toBe('0:00 / 0:03');
    expect(
      within(cluster as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Jump to start', 'Play', 'Jump to end']);
  });

  it('holds the two regions while playback is not ready', () => {
    renderBar({ ready: false });
    const { children, cluster } = regions();
    expect(children).toHaveLength(2);
    expect(
      within(cluster as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Jump to start', 'Play', 'Jump to end']);
  });
});

const PLAY_STATES = [
  { ready: true, playing: false, label: 'Play', title: 'Play (Space / K)' },
  { ready: true, playing: true, label: 'Pause', title: 'Pause (Space / K)' },
  { ready: false, playing: false, label: 'Play', title: 'Play (Space / K)' },
];

describe('TransportBar play button is icon-only', () => {
  it.for(PLAY_STATES)(
    'shows the $label glyph with its accessible name and tooltip',
    ({ ready, playing, label, title }) => {
      renderBar({ ready, playing });
      const button = screen.getByRole('button', { name: label });
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).toBeTruthy();
      expect(button.getAttribute('title')).toBe(title);
    },
  );

  it('holds one width-bearing footprint across the Play, Pause and not-ready states', () => {
    const footprints = PLAY_STATES.map(({ label, ...props }) => {
      renderBar(props);
      const button = screen.getByRole('button', { name: label });
      const style = getComputedStyle(button);
      const footprint = [button.className, button.textContent ?? '', style.padding];
      cleanup();
      return JSON.stringify(footprint);
    });
    expect(new Set(footprints).size).toBe(1);
  });

  it('styles the play button as the accent control while skip buttons share a quiet recipe', () => {
    renderBar();
    const buttons = [...document.querySelectorAll('.transport-cluster button')];
    expect(buttons).toHaveLength(3);
    expect(buttons[0].className).toBe('transport-step');
    expect(buttons[1].className).toBe('transport-play');
    expect(buttons[2].className).toBe('transport-step');
    expect(getComputedStyle(buttons[0]).padding).toBe(getComputedStyle(buttons[2]).padding);
  });
});

describe('TransportBar centering contract', () => {
  let workspace: HTMLElement | undefined;

  afterEach(() => {
    workspace?.remove();
    workspace = undefined;
  });

  function mountTransport(layout: 'split' | 'overlay'): HTMLElement {
    workspace = document.createElement('div');
    workspace.className = 'workspace';
    document.body.append(workspace);
    renderBar({}, workspace);
    const stage = document.createElement('div');
    stage.className = `stage stage-${layout}`;
    stage.innerHTML = `<div class="map-card map-card-${layout}"></div>`;
    workspace.prepend(stage);
    return workspace.querySelector('.transport') as HTMLElement;
  }

  it.for([{ layout: 'split' as const }, { layout: 'overlay' as const }])(
    'keeps the readout left and the cluster centered across the full bar in the $layout layout',
    ({ layout }) => {
      const transport = mountTransport(layout);
      const time = transport.querySelector('.transport-time') as HTMLElement;
      const cluster = transport.querySelector('.transport-cluster') as HTMLElement;
      expect(getComputedStyle(time).justifySelf).toBe('start');
      expect(getComputedStyle(time).gridColumn).toBe('1');
      expect(getComputedStyle(cluster).justifySelf).toBe('center');
      expect(getComputedStyle(cluster).gridColumn).toBe('1');
      expect(transport.querySelector('.transport-speed')).toBeNull();
    },
  );

  it.for([{ layout: 'split' as const }, { layout: 'overlay' as const }])(
    'uses a single full-width grid column in the $layout layout',
    ({ layout }) => {
      const transport = mountTransport(layout);
      expect(getComputedStyle(transport).gridTemplateColumns).toBe('minmax(0px, 1fr)');
    },
  );

  it('keeps the cluster centered across the full bar when the map rail is resized', () => {
    const transport = mountTransport('split');
    workspace?.style.setProperty('--rail-w', '420px');
    expect(getComputedStyle(transport).gridTemplateColumns).toBe('minmax(0px, 1fr)');
    const rail = document.querySelector('.map-card-split') as HTMLElement;
    expect(getComputedStyle(rail).width).toBe('420px');
  });
});

describe('TransportBar disabled mode', () => {
  it('disables the whole cluster while nothing is loaded', () => {
    renderBar({ disabled: true, ready: false, fps: 0, durationSec: 0 });
    for (const name of ['Jump to start', 'Play', 'Jump to end']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
    expect(screen.queryByRole('group', { name: 'Playback speed' })).toBeNull();
  });

  it('keeps the row intact with a dimmed off-state readout', () => {
    const { timeRef } = renderBar({ disabled: true, ready: false, fps: 0, durationSec: 0 });
    expect(timeRef.current?.textContent).toBe('--');
    const regions = [...(document.querySelector('.transport') as HTMLElement).children].map(
      (region) => region.className,
    );
    expect(regions).toEqual([
      'readout transport-time readout-off',
      'transport-group transport-cluster',
    ]);
    expect(screen.getByRole('button', { name: 'Play' }).textContent).toBe('');
  });

  it('keeps the Play state name while not ready', () => {
    renderBar({ disabled: true, ready: false, playing: true });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Play' });
    expect(button.disabled).toBe(true);
  });

  it('defaults player props when rendered with disabled alone', () => {
    render(<TransportBar disabled />);
    expect(document.querySelector('.transport-time')?.textContent).toBe('--');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Play' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: '1×' })).toBeNull();
  });

  it('renders active map credits and the Map credits button alongside transport controls (#658)', () => {
    renderBar({
      mapCredits: { mode: '3d', style: 'satellite', buildings: false },
    });
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map credits' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();
  });

  it('omits map credits in disabled mode even if passed', () => {
    renderBar({
      disabled: true,
      mapCredits: { mode: '2d', style: 'satellite', buildings: false },
    });
    expect(screen.queryByRole('button', { name: 'Map credits' })).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('renders a Map toggle button when wired and hides it when disabled', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <TransportBar ready fps={30} durationSec={3} mapToggle={{ open: true, onToggle }} />,
    );
    const btn = screen.getByRole('button', { name: 'Map' });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.getAttribute('title')).toBe('Hide map');
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<TransportBar ready fps={30} durationSec={3} mapToggle={{ open: false, onToggle }} />);
    expect(screen.getByRole('button', { name: 'Map' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Map' }).getAttribute('title')).toBe('Show map');

    rerender(<TransportBar disabled mapToggle={{ open: true, onToggle }} />);
    expect(screen.queryByRole('button', { name: 'Map' })).toBeNull();
  });
});
