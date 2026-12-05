// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MapStrip } from '../../ui/components/MapStrip.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import type { ZoomControls } from '../../ui/lib/mapzoom.js';
import type { TelemetrySource } from '../../ui/lib/stripreadout.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const CONTROLS: ZoomControls = { zoom: 0, style: 'satellite', onStep: () => {} };

function source(
  speed: number | null,
  alt: number | null,
  extra: Partial<TelemetrySource> = {},
): Partial<TelemetrySource> {
  return {
    speed: speed !== null ? [speed] : [],
    alt: alt !== null ? [alt] : [],
    ...extra,
  };
}

function renderStrip(
  layout: 'split' | 'overlay',
  opts: {
    telemetrySource?: Partial<TelemetrySource>;
    showTelemetry?: boolean;
    zoomControls?: ZoomControls;
    onOpenMapAppearance?: () => void;
    visibleZoom?: number;
  } = {},
) {
  return render(
    <MapStrip
      layout={layout}
      telemetrySource={opts.telemetrySource}
      showTelemetry={opts.showTelemetry}
      zoomControls={opts.zoomControls}
      onOpenMapAppearance={opts.onOpenMapAppearance}
      visibleZoom={opts.visibleZoom ?? 14}
    />,
  );
}

describe('MapStrip (#475, #570)', () => {
  it('renders available speed and altitude by default followed by the Map appearance cog', () => {
    const onOpenMapAppearance = vi.fn();
    const { container } = renderStrip('split', {
      telemetrySource: source(0.4, 9),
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

  it('formats the readout numbers in the app language', async () => {
    const { container } = render(
      <LanguageProvider locale="de">
        <MapStrip layout="split" telemetrySource={source(12.34, 1234.4)} zoomControls={CONTROLS} visibleZoom={14} />
      </LanguageProvider>,
    );
    expect(await screen.findByText('Tempo: 12,3 m/s')).toBeTruthy();
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Tempo: 12,3 m/s · Höhe: 1.234 m');
  });

  it('hides the telemetry row when showTelemetry is false while keeping zoom controls reachable', () => {
    const { container } = renderStrip('split', {
      telemetrySource: source(5.2, 42),
      showTelemetry: false,
      zoomControls: CONTROLS,
    });
    expect(container.querySelector('.map-card-strip')).toBeTruthy();
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map appearance' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('omits a missing channel without leaving a stray separator', () => {
    const { container, rerender } = renderStrip('split', {
      telemetrySource: source(0, null),
      zoomControls: CONTROLS,
    });
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Speed: 0.0 m/s');

    rerender(
      <MapStrip
        layout="split"
        telemetrySource={source(null, -5)}
        zoomControls={CONTROLS}
        visibleZoom={14}
      />,
    );
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Altitude: -5 m');

    rerender(
      <MapStrip
        layout="split"
        telemetrySource={source(null, -0.1)}
        zoomControls={CONTROLS}
        visibleZoom={14}
      />,
    );
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Altitude: 0 m');
  });

  it('hides both telemetry row and cog when no telemetry is available while keeping 2D zoom controls', () => {
    const { container } = renderStrip('split', {
      telemetrySource: source(null, null),
      zoomControls: CONTROLS,
    });
    expect(container.querySelector('.map-card-strip')).toBeTruthy();
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map appearance' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Zoom level' })).toBeTruthy();
  });

  it('renders nothing when both telemetry and zoomControls are absent', () => {
    const { container } = renderStrip('split', {
      telemetrySource: source(null, null),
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
});
