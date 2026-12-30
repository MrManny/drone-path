// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Scene } from 'drone-path-engine/renderer/scene';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { MapCard as RecordingMapCard } from '../../ui/components/MapCard.js';
import { createFrameStore } from '../../ui/lib/framestore.js';
import { createDeferredScene } from './harness.js';
import { desktopStyles as cssText } from './stylesheet.js';

const fakeScene = vi.hoisted((): Scene => ({
  setFrame: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(),
  update: vi.fn(() => Promise.resolve()),
  ready: Promise.resolve(),
  dispose: vi.fn(),
}));

const slots = vi.hoisted(() => ({ scene: fakeScene }));
const replayCamera = vi.hoisted(() => ({ adjust: vi.fn() }));
const replayBuildings = vi.hoisted(() => ({ bounds: null, display: vi.fn() }));

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  return slotMapIslandMock(() => slots.scene);
});

const replayIsland = vi.hoisted(() => vi.fn());

vi.mock('../../ui/components/ReplayIsland.js', () => ({
  ReplayIsland: ({ onReady, onFailure }: {
    onReady: (camera: typeof replayCamera, buildings: typeof replayBuildings) => void;
    onFailure: () => void;
  }) => {
    const ready = () => onReady(replayCamera, replayBuildings);
    replayIsland({ onReady, onFailure, ready });
    return (
      <>
        <button type="button" onClick={ready}>Ready replay</button>
        <button type="button" onClick={onFailure}>Fail replay</button>
      </>
    );
  },
}));

const DATA = {} as SceneData;
const noop = () => {};

type CardProps = ComponentProps<typeof RecordingMapCard>;

type TestCardProps = Omit<CardProps, 'onReplayFrame'> & Partial<Pick<CardProps, 'onReplayFrame'>>;

function MapCard(props: TestCardProps) {
  return <RecordingMapCard onReplayFrame={noop} {...props} />;
}

beforeEach(() => {
  slots.scene = fakeScene;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderCard(layout: 'split' | 'overlay') {
  return render(<MapCard data={DATA} onScene={() => {}} layout={layout} />);
}

describe('MapCard', () => {
  it.for(['split', 'overlay'] as const)(
    'renders a bare map with no card copy in the %s layout (#157)',
    (layout) => {
      renderCard(layout);
      expect(screen.queryByRole('heading')).toBeNull();
      expect(screen.queryByText('Flight map')).toBeNull();
      expect(screen.queryByText('Satellite · Overview')).toBeNull();
      expect(screen.queryByText('Current position')).toBeNull();
      expect(screen.queryByText('Map and video share the same playhead.')).toBeNull();
    },
  );

  it.for(['split', 'overlay'] as const)('carries no synced wording in the %s layout', (layout) => {
    renderCard(layout);
    expect(screen.queryByText('Synced')).toBeNull();
    expect(screen.queryByText('Map · synced')).toBeNull();
  });

  it('switches layout classes without remounting the map island', () => {
    const { rerender, container } = renderCard('split');
    const card = container.querySelector('.map-card') as HTMLElement;
    expect(card.className).toContain('map-card-split');
    const island = screen.getByTestId('map-island');
    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" />);
    expect(card.className).toContain('map-card-overlay');
    expect(screen.getByTestId('map-island')).toBe(island);
    expect(vi.mocked(fakeScene.setFrame)).not.toHaveBeenCalled();
  });

  it('renders PiP move, resize, and reset controls in overlay layout when wired (#659)', () => {
    const onMoveStart = vi.fn();
    const onResizeStart = vi.fn();
    const onReset = vi.fn();
    const pipControls = { onMoveStart, onResizeStart, onReset };

    const { rerender } = render(
      <MapCard data={DATA} onScene={() => {}} layout="split" pipControls={pipControls} />,
    );
    expect(screen.queryByRole('group', { name: 'Move PiP map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset PiP layout' })).toBeNull();

    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" pipControls={pipControls} />);
    fireEvent.pointerDown(screen.getByRole('group', { name: 'Move PiP map' }));
    expect(onMoveStart).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByRole('group', { name: 'Resize PiP map from bottom-right corner' }));
    expect(onResizeStart).toHaveBeenCalledWith('se', expect.anything());

    fireEvent.click(screen.getByRole('button', { name: 'Reset PiP layout' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});

describe('MapCard replay', () => {
  function renderReplay() {
    return render(<MapCard data={DATA} onScene={noop} layout="split" />);
  }

  it('loads 3D on request, keeps the 2D island mounted across switches, and omits camera/altitude bars', async () => {
    renderReplay();
    const island = screen.getByTestId('map-island');
    expect(screen.queryByText('Ready replay')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buildings & trees' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    fireEvent.click(screen.getByText('Ready replay'));
    expect(screen.getByRole('button', { name: 'Buildings & trees' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Camera mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Overview' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset camera' })).toBeNull();
    expect(screen.queryByText(/Estimated altitude|Starting height/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(screen.getByTestId('map-island')).toBe(island);
    expect(screen.queryByText('Ready replay')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buildings' })).toBeNull();
    await act(async () => {});
  });

  it('shows 2D until the replacement scene is ready and ignores obsolete callbacks', async () => {
    const onReplayFrame = vi.fn();
    const onScene = vi.fn();
    const card = (data: SceneData) => (
      <MapCard
        data={data}
        onScene={onScene}
        layout="split"
        onReplayFrame={onReplayFrame}
      />
    );
    const { rerender } = render(card(DATA));
    const island = screen.getByTestId('map-island');
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    const first = replayIsland.mock.lastCall![0];
    fireEvent.click(screen.getByText('Ready replay'));
    expect(replayIsland.mock.lastCall![0].onReady).toBe(first.onReady);
    expect(replayIsland.mock.lastCall![0].onFailure).toBe(first.onFailure);
    expect(island.parentElement?.style.visibility).toBe('hidden');

    rerender(card({ ...DATA, trailColor: '#ffffff' }));
    const replacement = replayIsland.mock.lastCall![0];
    expect(replacement.onReady).not.toBe(first.onReady);
    expect(island.parentElement?.style.visibility).toBe('');
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Buildings' })).toBeNull();

    act(() => {
      first.ready();
      first.onFailure();
    });
    expect(screen.getByText('Loading 3D map…')).toBeTruthy();
    expect(island.parentElement?.style.visibility).toBe('');

    fireEvent.click(screen.getByText('Ready replay'));
    act(() => first.ready());
    expect(screen.getByRole('button', { name: 'Buildings & trees' })).toBeTruthy();
    expect(island.parentElement?.style.visibility).toBe('hidden');
    await act(async () => {});
  });

  it.for(['split', 'overlay'] as const)(
    'returns to 2D with a status while keeping on-map telemetry in the %s layout',
    async (layout) => {
      const data = { ...DATA, speed: [8.2], alt: [12] };
      render(<MapCard data={data} onScene={noop} layout={layout} telemetryPlacement="map" />);
      const telemetry = screen.getByRole('group', { name: 'Live telemetry' });
      expect(telemetry.textContent).toContain('8.2');

      fireEvent.click(screen.getByRole('button', { name: '3D' }));
      fireEvent.click(screen.getByText('Fail replay'));
      expect(screen.getByText('3D map unavailable. Showing 2D.').getAttribute('role')).toBe('status');
      expect(screen.getByRole('group', { name: 'Live telemetry' })).toBe(telemetry);
      expect(screen.getByRole('button', { name: '2D' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByText('Fail replay')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Buildings' })).toBeNull();
      await act(async () => {});
    },
  );

  it('reports active 3D and buildings display state to the playback bar credits (#658)', async () => {
    const onReplayDisplayChange = vi.fn();
    render(
      <MapCard
        data={DATA}
        onScene={noop}
        layout="split"
        onReplayDisplayChange={onReplayDisplayChange}
      />,
    );
    expect(onReplayDisplayChange).toHaveBeenLastCalledWith({ active3d: false, buildings: false });

    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(onReplayDisplayChange).toHaveBeenLastCalledWith({ active3d: false, buildings: false });

    fireEvent.click(screen.getByText('Ready replay'));
    expect(onReplayDisplayChange).toHaveBeenLastCalledWith({ active3d: true, buildings: false });

    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(onReplayDisplayChange).toHaveBeenLastCalledWith({ active3d: false, buildings: false });
    await act(async () => {});
  });
});

describe('MapCard map-loading busy state', () => {
  it.for(['split', 'overlay'] as const)(
    'shows the text busy state until the map settles in the %s layout',
    async (layout) => {
      const { scene, resolveReady } = createDeferredScene();
      slots.scene = scene;
      render(<MapCard data={DATA} onScene={() => {}} layout={layout} />);
      const busy = screen.getByRole('status');
      expect(busy.textContent).toBe('Preparing map…');
      await act(async () => {
        resolveReady();
      });
      expect(screen.queryByText('Preparing map…')).toBeNull();
    },
  );

  it('stays busy across layout swaps until the map settles', async () => {
    const { scene, resolveReady } = createDeferredScene();
    slots.scene = scene;
    const { rerender } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    expect(screen.getByText('Preparing map…')).toBeTruthy();
    rerender(<MapCard data={DATA} onScene={() => {}} layout="overlay" />);
    expect(screen.getByText('Preparing map…')).toBeTruthy();
    await act(async () => {
      resolveReady();
    });
    expect(screen.queryByText('Preparing map…')).toBeNull();
  });
});

describe('MapCard chip strip (#236, #475)', () => {
  const TELEMETRY_DATA = {
    hud: { heading: false, alt: true, speed: true },
    speed: [0.4],
    alt: [9],
    zoom: 14,
  } as unknown as SceneData;
  const CONTROLS = { zoom: 14, style: 'satellite' as const, onStep: () => {} };

  it.for(['split', 'overlay'] as const)(
    'overlays the compact telemetry pill on the %s map canvas',
    (layout) => {
      const { container } = render(
        <MapCard data={TELEMETRY_DATA} onScene={() => {}} layout={layout} zoomControls={CONTROLS} />,
      );
      const card = container.querySelector('.map-card') as HTMLElement;
      const map = card.querySelector('.map-card-map') as HTMLElement;
      const strip = map.querySelector('.map-card-strip') as HTMLElement;
      expect(map).toBeTruthy();
      expect(strip).toBeTruthy();
      expect(strip.querySelector('.map-strip-telemetry')?.textContent).toBe('0.4 m/s · 9 m');
    },
  );

  it('renders no outside strip when telemetry is absent', () => {
    const { container } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    expect(container.querySelector('.map-card-strip')).toBeNull();
  });

  it('keeps the island in the map area and the busy label on the card', () => {
    const { container } = render(<MapCard data={DATA} onScene={() => {}} layout="split" />);
    const card = container.querySelector('.map-card') as HTMLElement;
    expect(card.querySelector('.map-card-map [data-testid="map-island"]')).toBeTruthy();
    expect(card.querySelector('.busy-status')?.parentElement).toBe(card);
  });

  it('keeps one strip alive across layout swaps when telemetry is shown', () => {
    const { container, rerender } = render(
      <MapCard data={TELEMETRY_DATA} onScene={() => {}} layout="split" zoomControls={CONTROLS} />,
    );
    const strip = container.querySelector('.map-card-strip');
    rerender(
      <MapCard data={TELEMETRY_DATA} onScene={() => {}} layout="overlay" zoomControls={CONTROLS} />,
    );
    expect(container.querySelector('.map-card-strip')).toBe(strip);
  });
});

describe('MapCard toolbar (#737)', () => {
  const ZOOM_DATA = { zoom: 14 } as SceneData;
  const CONTROLS = { style: 'satellite' as const, onStep: () => {} };

  it.for(['split', 'overlay'] as const)('overlays the shared 2D controls inside the %s map canvas', (layout) => {
    const { container } = render(
      <MapCard data={ZOOM_DATA} onScene={() => {}} layout={layout} zoomControls={CONTROLS} />,
    );
    const map = container.querySelector('.map-card-map') as HTMLElement;
    const toolbar = screen.getByRole('group', { name: 'Map controls' });
    expect(map.contains(toolbar)).toBe(true);
    expect(screen.getByRole('button', { name: '2D' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '3D' }).getAttribute('aria-pressed')).toBe('false');
    const zoom = screen.getByRole('group', { name: 'Zoom level' });
    expect(within(zoom).getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: 'Zoom in' }),
      screen.getByRole('button', { name: 'Zoom out' }),
    ]);
    expect(zoom.textContent).toBe('');
    expect(toolbar.contains(zoom)).toBe(true);
  });

  it('hides the 2D zoom controls while replay is active and restores them in 2D', () => {
    render(<MapCard data={ZOOM_DATA} onScene={() => {}} layout="split" zoomControls={CONTROLS} />);
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    expect(screen.queryByRole('group', { name: 'Zoom level' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('announces the minimum zoom refusal through a status in the toolbar', () => {
    render(
      <MapCard
        data={{ ...ZOOM_DATA, zoom: 2 }}
        onScene={() => {}}
        layout="overlay"
        zoomControls={{ ...CONTROLS, notice: 'Already zoomed all the way out' }}
      />,
    );
    expect(screen.getByText('Already zoomed all the way out').getAttribute('role')).toBe('status');
  });

  it('steps through the supplied zoom controls', () => {
    const onStep = vi.fn();
    render(
      <MapCard
        data={ZOOM_DATA}
        onScene={() => {}}
        layout="split"
        zoomControls={{ ...CONTROLS, onStep }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onStep).toHaveBeenNthCalledWith(1, 1);
    expect(onStep).toHaveBeenNthCalledWith(2, -1);
  });

  it('renders the telemetry row without a zoom column when zoomControls is omitted', () => {
    const { container } = render(
      <MapCard
        data={{ hud: { heading: false, alt: true, speed: false }, speed: [], alt: [12], zoom: 14 } as unknown as SceneData}
        onScene={() => {}}
        layout="split"
      />,
    );
    expect(screen.queryByRole('group', { name: 'Zoom level' })).toBeNull();
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('12 m');
  });
});

describe('MapCard wheel zoom (#616)', () => {
  const ZOOM_DATA = { zoom: 14 } as SceneData;
  const CONTROLS = { zoom: 14, style: 'satellite' as const, onStep: () => {} };

  function dispatchWheel(target: Element, deltaY: number): WheelEvent {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  }

  it.for(['split', 'overlay'] as const)(
    'zooms in on scroll up and out on scroll down over the %s map pane without scrolling the page',
    (layout) => {
      const onStep = vi.fn();
      const { container } = render(
        <MapCard
          data={ZOOM_DATA}
          onScene={() => {}}
          layout={layout}
          zoomControls={{ ...CONTROLS, onStep }}
        />,
      );
      const mapPane = container.querySelector('.map-card-map') as HTMLElement;
      const upEvent = dispatchWheel(mapPane, -120);
      const downEvent = dispatchWheel(mapPane, 120);
      expect(onStep).toHaveBeenNthCalledWith(1, 1);
      expect(onStep).toHaveBeenNthCalledWith(2, -1);
      expect(upEvent.defaultPrevented).toBe(true);
      expect(downEvent.defaultPrevented).toBe(true);
    },
  );

  it('ignores zero-delta wheel events over the map pane', () => {
    const onStep = vi.fn();
    const { container } = render(
      <MapCard
        data={ZOOM_DATA}
        onScene={() => {}}
        layout="split"
        zoomControls={{ ...CONTROLS, onStep }}
      />,
    );
    const mapPane = container.querySelector('.map-card-map') as HTMLElement;
    const event = dispatchWheel(mapPane, 0);
    expect(onStep).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('keeps existing scroll behavior outside the map pane', () => {
    const onStep = vi.fn();
    const { container } = render(
      <MapCard
        data={ZOOM_DATA}
        onScene={() => {}}
        layout="overlay"
        zoomControls={{ ...CONTROLS, onStep }}
        pipControls={{
          onMoveStart: () => {},
          onResizeStart: () => {},
          onReset: () => {},
        }}
      />,
    );
    const pipHeader = container.querySelector('.pip-header') as HTMLElement;
    const card = container.querySelector('.map-card') as HTMLElement;
    const headerEvent = dispatchWheel(pipHeader, -120);
    const cardEvent = dispatchWheel(card, 120);
    expect(onStep).not.toHaveBeenCalled();
    expect(headerEvent.defaultPrevented).toBe(false);
    expect(cardEvent.defaultPrevented).toBe(false);
  });

  it('does not intercept wheel events when 3D replay is active', () => {
    const onStep = vi.fn();
    const { container } = render(
      <MapCard
        data={ZOOM_DATA}
        onScene={() => {}}
        layout="split"
        onReplayFrame={() => {}}
        zoomControls={{ ...CONTROLS, onStep }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    const mapPane = container.querySelector('.map-card-map') as HTMLElement;
    const event = dispatchWheel(mapPane, -120);
    expect(onStep).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('exposes the Camera view toggle in split and PiP layouts and updates its estimate status with the playhead', () => {
    const frame = createFrameStore(0);
    const data = {
      lat: [46.62, 46.621, 46.622],
      lon: [14.3, 14.301, 14.302],
      cameraView: [
        {
          status: 'footprint' as const,
          polygon: [
            { lat: 46.6203, lon: 14.3005 },
            { lat: 46.6197, lon: 14.3005 },
            { lat: 46.6199, lon: 14.3001 },
            { lat: 46.6201, lon: 14.3001 },
          ],
          target: { lat: 46.62, lon: 14.3003 },
        },
        { status: 'direction' as const, yawDeg: 90 },
        null,
      ],
    } as unknown as SceneData;
    const onToggle = vi.fn();

    const { rerender } = render(
      <MapCard
        data={data}
        onScene={noop}
        layout="split"
        frame={frame}
        cameraViewEnabled={false}
        onToggleCameraView={onToggle}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Camera view' });
    expect(toggle.getAttribute('title')).toContain('estimate');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText('Estimated camera view')).toBeNull();

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <MapCard
        data={data}
        onScene={noop}
        layout="overlay"
        frame={frame}
        cameraViewEnabled={true}
        onToggleCameraView={onToggle}
      />,
    );

    const pipToggle = screen.getByRole('button', { name: 'Camera view' });
    expect(pipToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Estimated camera view')).toBeNull();

    act(() => frame.set(1));
    expect(screen.getByText('Direction only (estimate)')).toBeTruthy();

    act(() => frame.set(2));
    expect(screen.getByText('Camera view unavailable')).toBeTruthy();
  });

  it('keeps the Camera view toggle and status readout active in 3D without remounting ReplayIsland (#713)', () => {
    const frame = createFrameStore(0);
    const data = {
      lat: [46.62, 46.621, 46.622],
      lon: [14.3, 14.301, 14.302],
      cameraView: [
        { status: 'direction' as const, yawDeg: 90, pitchDeg: -5 },
        { status: 'direction' as const, yawDeg: 180 },
        null,
      ],
    } as unknown as SceneData;
    const onToggle = vi.fn();

    const { rerender } = render(
      <MapCard
        data={data}
        onScene={noop}
        layout="split"
        frame={frame}
        cameraViewEnabled={true}
        onToggleCameraView={onToggle}
      />,
    );

    // 2D mode shows direction-only for near-horizon pitch.
    expect(screen.getByText('Direction only (estimate)')).toBeTruthy();

    // Switch to 3D: toggle stays pressed and 3D shows full bearing+tilt estimate.
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    const initialReplayCall = replayIsland.mock.lastCall![0];
    fireEvent.click(screen.getByText('Ready replay'));
    const toggle3d = screen.getByRole('button', { name: 'Camera view' });
    expect(toggle3d.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Estimated camera view')).toBeNull();

    // Scrubbing in 3D updates status: yaw-only -> Direction only, missing -> Unavailable.
    act(() => frame.set(1));
    expect(screen.getByText('Direction only (estimate)')).toBeTruthy();
    act(() => frame.set(2));
    expect(screen.getByText('Camera view unavailable')).toBeTruthy();

    // Toggling cameraViewEnabled in 3D does NOT recreate activeSource / onReady.
    rerender(
      <MapCard
        data={data}
        onScene={noop}
        layout="split"
        frame={frame}
        cameraViewEnabled={false}
        onToggleCameraView={onToggle}
      />,
    );
    expect(replayIsland.mock.lastCall![0].onReady).toBe(initialReplayCall.onReady);
    expect(screen.getByRole('button', { name: 'Camera view' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText('Camera view unavailable')).toBeNull();
  });
});

describe('MapCard style contract (#236, #475)', () => {
  it('keeps the strip in one compact flex footer outside the map image', () => {
    expect(cssText).toMatch(/\.map-card \{[^}]*flex-direction: column/);
    expect(cssText).toMatch(/\.map-card-map \{[^}]*flex: 1 1 auto/);
    expect(cssText).toMatch(/\.map-card-strip \{[^}]*flex: none/);
    expect(cssText).toMatch(/\.map-strip-telemetry \{[^}]*font-variant-numeric: tabular-nums/);
  });

  it('keeps media status clear of the split and PiP map markers', () => {
    const rule = /\.map-card > \.busy-status \{([^}]*)\}/.exec(cssText)?.[1] ?? '';
    expect(rule).toContain('z-index: 1300');
    expect(cssText).toMatch(/\.pane-video > \.busy-status \{[^}]*bottom: calc\(50% \+ 56px\)/);
    expect(cssText).toMatch(/\.map-card-overlay > \.busy-status \{[^}]*top: 72px/);
    expect(cssText).toMatch(/\.map-card-overlay > \.busy-status \{[^}]*bottom: auto/);
  });

});
