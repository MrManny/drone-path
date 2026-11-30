// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MapStrip } from '../../ui/components/MapStrip.js';
import type { ZoomControls } from '../../ui/lib/mapzoom.js';
import type { StripTelemetry, TelemetrySource } from '../../ui/lib/stripreadout.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const CONTROLS: ZoomControls = { zoom: 0, style: 'satellite', onStep: () => {} };

function renderStrip(
  layout: 'split' | 'overlay',
  opts: {
    telemetry?: StripTelemetry;
    zoomControls?: ZoomControls;
    onOpenMapAppearance?: () => void;
    visibleZoom?: number;
  } = {},
) {
  return render(
    <MapStrip
      layout={layout}
      telemetry={opts.telemetry}
      zoomControls={opts.zoomControls}
      onOpenMapAppearance={opts.onOpenMapAppearance}
      visibleZoom={opts.visibleZoom ?? 14}
    />,
  );
}

describe('MapStrip (#475)', () => {
  it('renders inline speed and altitude with separator followed by the Map appearance cog', () => {
    const onOpenMapAppearance = vi.fn();
    const { container } = renderStrip('split', {
      telemetry: { speed: '0.4', alt: '9' },
      zoomControls: CONTROLS,
      onOpenMapAppearance,
    });
    const row = container.querySelector('.map-strip-telemetry') as HTMLElement;
    expect(row.textContent).toBe('Speed: 0.4 m/s · Altitude: 9 m');
    const cog = screen.getByRole('button', { name: 'Map appearance' });
    expect(cog.getAttribute('title')).toBe('Map appearance');
    expect(row.lastElementChild).toBe(cog);
    expect(cog.querySelector('svg')).toBeTruthy();
    fireEvent.click(cog);
    expect(onOpenMapAppearance).toHaveBeenCalledTimes(1);
  });

  it('omits a missing or disabled channel without leaving a stray separator', () => {
    const { container, rerender } = renderStrip('split', {
      telemetry: { speed: '0.0', alt: null },
      zoomControls: CONTROLS,
    });
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Speed: 0.0 m/s');

    rerender(
      <MapStrip
        layout="split"
        telemetry={{ speed: null, alt: '-5' }}
        zoomControls={CONTROLS}
        visibleZoom={14}
      />,
    );
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Altitude: -5 m');
  });

  it('hides both telemetry row and cog while keeping 2D zoom controls reachable', () => {
    const { container } = renderStrip('split', {
      telemetry: { speed: null, alt: null },
      zoomControls: CONTROLS,
    });
    expect(container.querySelector('.map-card-strip')).toBeTruthy();
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map appearance' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('renders nothing when both telemetry and zoomControls are absent', () => {
    const { container } = renderStrip('split', {
      telemetry: { speed: null, alt: null },
    });
    expect(container.querySelector('.map-card-strip')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('mounts the labeled bare zoom stepper in split view', () => {
    renderStrip('split', { zoomControls: CONTROLS });
    expect(screen.getByText('Zoom')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('renders the zoom readout in the PiP layout (#287)', () => {
    const { container } = renderStrip('overlay', { zoomControls: CONTROLS });
    const zoomColumn = container.querySelector('.map-strip-zoom') as HTMLElement;
    expect(zoomColumn.querySelector('.label')?.textContent).toBe('Zoom');
    expect(zoomColumn.querySelector('.map-zoom-level')).toBeTruthy();
  });

  it('keeps the stepper controls out of the PiP layout (#287)', () => {
    const { container } = renderStrip('overlay', { zoomControls: CONTROLS });
    expect(container.querySelector('.map-zoom-stepper')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Zoom level' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom out' })).toBeNull();
  });

  it('shows a step change in the PiP readout (#287 regression)', () => {
    const { container, rerender } = renderStrip('overlay', {
      zoomControls: { ...CONTROLS, zoom: 14 },
    });
    const readout = () => container.querySelector('.map-zoom-level') as HTMLElement;
    expect(readout().textContent).toBe('Zoom level 14');
    rerender(
      <MapStrip
        layout="overlay"
        zoomControls={{ ...CONTROLS, zoom: 15 }}
        visibleZoom={15}
      />,
    );
    expect(readout().textContent).toBe('Zoom level 15');
  });

  it.for(['split', 'overlay'] as const)('shows and announces a refused step in %s', (layout) => {
    const { container } = renderStrip(layout, {
      zoomControls: {
        ...CONTROLS,
        zoom: 14,
        notice: 'Already zoomed all the way in',
      },
    });
    const readout = container.querySelector('.map-zoom-level') as HTMLElement;
    expect(readout.getAttribute('aria-live')).toBe('polite');
    expect(readout.textContent).toBe('Zoom level 14. Already zoomed all the way in');
    const message = container.querySelector('.map-zoom-message');
    expect(message?.textContent).toBe('Already zoomed all the way in');
    expect(message?.getAttribute('aria-hidden')).toBe('true');
  });

  it('routes step presses to the zoom controls', () => {
    const onStep = vi.fn();
    renderStrip('split', { zoomControls: { ...CONTROLS, onStep } });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onStep).toHaveBeenNthCalledWith(1, 1);
    expect(onStep).toHaveBeenNthCalledWith(2, -1);
  });

  it('subscribes to frame changes locally without re-rendering when formatted text matches', () => {
    const source: TelemetrySource = {
      hud: { heading: false, alt: true, speed: true },
      speed: [0, 0.04, 2.5],
      alt: [0, 0.2, -4.4],
    };
    let notify: (frame: number) => void = () => {};
    const subscribeFrame = (listener: (frame: number) => void) => {
      notify = listener;
      listener(0);
      return () => {};
    };
    const { container } = render(
      <MapStrip layout="split" telemetrySource={source} subscribeFrame={subscribeFrame} visibleZoom={14} />,
    );
    const row = () => container.querySelector('.map-strip-telemetry') as HTMLElement;
    expect(row().textContent).toBe('Speed: 0.0 m/s · Altitude: 0 m');

    act(() => notify(1));
    expect(row().textContent).toBe('Speed: 0.0 m/s · Altitude: 0 m');

    act(() => notify(2));
    expect(row().textContent).toBe('Speed: 2.5 m/s · Altitude: -4 m');
  });
});
