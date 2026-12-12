// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MapTelemetryRow } from '../../ui/components/MapTelemetryRow.js';
import { createFrameStore } from '../../ui/lib/framestore.js';

afterEach(cleanup);

describe('MapTelemetryRow (#737)', () => {
  const source = {
    headingDeg: [135, NaN, NaN],
    alt: [42.4, NaN, NaN],
    speed: [11.2, 0, NaN],
  };

  it('keeps Heading, Altitude, and Speed in place when some values are missing', () => {
    const frame = createFrameStore(0);
    render(<MapTelemetryRow source={source} frame={frame} enabled headingFormat="degrees" />);

    const row = screen.getByRole('group', { name: 'Live telemetry' });
    const cells = within(row).getAllByRole('group');
    expect(cells).toEqual([
      within(row).getByRole('group', { name: 'Heading, 135°' }),
      within(row).getByRole('group', { name: 'Altitude, 42 m' }),
      within(row).getByRole('group', { name: 'Speed, 11.2 m/s' }),
    ]);
    expect(cells[0].textContent).toBe('Heading135°');

    act(() => frame.set(1));
    expect(within(row).getAllByRole('group')).toEqual(cells);
    expect(cells[0].textContent).toBe('Heading—');
    expect(cells[1].textContent).toBe('Altitude—');
    expect(cells[2].getAttribute('aria-label')).toBe('Speed, 0.0 m/s');

    act(() => frame.set(2));
    expect(screen.queryByRole('group', { name: 'Live telemetry' })).toBeNull();
  });

  it('hides the row when live telemetry is off', () => {
    render(<MapTelemetryRow source={source} enabled={false} />);
    expect(screen.queryByRole('group', { name: 'Live telemetry' })).toBeNull();
  });
});
