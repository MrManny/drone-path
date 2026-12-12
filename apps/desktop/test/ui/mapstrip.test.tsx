// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MapStrip } from '../../ui/components/MapStrip.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import type { TelemetrySource } from '../../ui/lib/stripreadout.js';

afterEach(() => {
  cleanup();
});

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
  opts: {
    telemetrySource?: Partial<TelemetrySource>;
    showTelemetry?: boolean;
  } = {},
) {
  return render(
    <MapStrip
      telemetrySource={opts.telemetrySource}
      showTelemetry={opts.showTelemetry}
    />,
  );
}

describe('MapStrip (#475, #570)', () => {
  it('renders available speed and altitude without a Map appearance shortcut', () => {
    const { container } = renderStrip({
      telemetrySource: source(0.4, 9),
    });
    const row = container.querySelector('.map-strip-telemetry') as HTMLElement;
    expect(row.textContent).toBe('Speed: 0.4 m/s · Altitude: 9 m');
    expect(screen.queryByRole('button', { name: 'Map appearance' })).toBeNull();
  });

  it('formats the readout numbers in the app language', async () => {
    const { container } = render(
      <LanguageProvider locale="de">
        <MapStrip telemetrySource={source(12.34, 1234.4)} />
      </LanguageProvider>,
    );
    expect(await screen.findByText('Tempo: 12,3 m/s')).toBeTruthy();
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Tempo: 12,3 m/s · Höhe: 1.234 m');
  });

  it('hides the telemetry row when showTelemetry is false', () => {
    const { container } = renderStrip({
      telemetrySource: source(5.2, 42),
      showTelemetry: false,
    });
    expect(container.querySelector('.map-card-strip')).toBeNull();
    expect(container.querySelector('.map-strip-telemetry')).toBeNull();
  });

  it('omits a missing channel without leaving a stray separator', () => {
    const { container, rerender } = renderStrip({
      telemetrySource: source(0, null),
    });
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Speed: 0.0 m/s');

    rerender(
      <MapStrip
        telemetrySource={source(null, -5)}
      />,
    );
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Altitude: -5 m');

    rerender(
      <MapStrip
        telemetrySource={source(null, -0.1)}
      />,
    );
    expect(container.querySelector('.map-strip-telemetry')?.textContent).toBe('Altitude: 0 m');
  });

  it('renders nothing when neither channel is available', () => {
    const { container } = renderStrip({ telemetrySource: source(null, null) });
    expect(container.firstChild).toBeNull();
  });
});
