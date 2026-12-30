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
  it('dispatches frame step actions from the transport buttons', () => {
    const { dispatch } = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Step back one frame' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'step', frames: -1 });
    fireEvent.click(screen.getByRole('button', { name: 'Step forward one frame' }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'step', frames: 1 });
    expect(screen.getByRole('button', { name: 'Step back one frame' }).getAttribute('title')).toBe(
      'Previous frame (Left / ,)',
    );
    expect(
      screen.getByRole('button', { name: 'Step forward one frame' }).getAttribute('title'),
    ).toBe('Next frame (Right / .)');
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
    return { children, time: children[0], cluster: children[1], actions: children[2] };
  }

  it('places the time readout on the left, playback cluster centered, and actions on the right', () => {
    renderBar();
    const { children, cluster } = regions();
    expect(children.map((region) => region.className)).toEqual([
      'readout transport-time',
      'transport-group transport-cluster',
      'transport-actions',
    ]);
    expect(document.querySelector('.transport-time')?.textContent).toBe('0:00 / 0:03');
    expect(
      within(cluster as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Step back one frame', 'Play', 'Step forward one frame']);
  });

  it('holds the three regions while playback is not ready', () => {
    renderBar({ ready: false });
    const { children, cluster } = regions();
    expect(children).toHaveLength(3);
    expect(
      within(cluster as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Step back one frame', 'Play', 'Step forward one frame']);
  });

  it('renders an icon-only Save Still Frame button with tooltip and no speed selector', () => {
    const onSaveStillFrame = vi.fn();
    renderBar({ onSaveStillFrame });
    expect(screen.queryByRole('combobox', { name: 'Playback speed' })).toBeNull();
    const stillBtn = screen.getByRole('button', { name: 'Save Still Frame' });
    expect(stillBtn.textContent).toBe('');
    expect(stillBtn.querySelector('svg')).toBeTruthy();
    expect(stillBtn.getAttribute('title')).toBe('Save current video frame as PNG or JPEG');
    fireEvent.click(stillBtn);
    expect(onSaveStillFrame).toHaveBeenCalledTimes(1);
  });

  it('disables Play, Save Still Frame, and Fullscreen in Offline Metadata Mode', () => {
    renderBar({ offline: true, onSaveStillFrame: vi.fn() });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Play' }).disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Save Still Frame' }).disabled,
    ).toBe(true);
    const fsBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Enter fullscreen' });
    expect(fsBtn.disabled).toBe(true);
    expect(fsBtn.getAttribute('title')).toBe('Connect drive to watch in fullscreen');
  });

  it('renders Enter/Exit fullscreen icon button in transport-actions and toggles on click (#927)', () => {
    const onToggleFullscreen = vi.fn();
    const { rerender } = render(
      <TransportBar
        ready
        playing={false}
        fps={30}
        durationSec={3}
        fullscreen={false}
        onSaveStillFrame={vi.fn()}
        onToggleFullscreen={onToggleFullscreen}
      />,
    );
    const actions = document.querySelector('.transport-actions') as HTMLElement;
    const enterBtn = within(actions).getByRole<HTMLButtonElement>('button', {
      name: 'Enter fullscreen',
    });
    expect(enterBtn.textContent).toBe('');
    expect(enterBtn.querySelector('svg')).toBeTruthy();
    expect(enterBtn.getAttribute('title')).toBe('Enter fullscreen (F11)');
    expect(enterBtn.disabled).toBe(false);
    fireEvent.click(enterBtn);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    rerender(
      <TransportBar
        ready
        playing={false}
        fps={30}
        durationSec={3}
        fullscreen
        onSaveStillFrame={vi.fn()}
        onToggleFullscreen={onToggleFullscreen}
      />,
    );
    const exitBtn = within(actions).getByRole<HTMLButtonElement>('button', {
      name: 'Exit fullscreen',
    });
    expect(exitBtn.getAttribute('title')).toBe('Exit fullscreen (Esc / F11)');
    expect(exitBtn.querySelector('svg')).toBeTruthy();
  });

  it('disables the fullscreen button when TransportBar is disabled', () => {
    render(<TransportBar disabled />);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Enter fullscreen' }).disabled,
    ).toBe(true);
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
    for (const name of ['Step back one frame', 'Play', 'Step forward one frame']) {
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
      'transport-actions',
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
});
