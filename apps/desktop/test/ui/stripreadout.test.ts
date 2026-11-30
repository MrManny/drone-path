import { describe, expect, it } from 'vitest';

import {
  EMPTY_TELEMETRY,
  sameStripTelemetry,
  stripTelemetryAt,
} from '../../ui/lib/stripreadout.js';

describe('stripTelemetryAt (#475)', () => {
  const SOURCE = {
    hud: { heading: true, alt: true, speed: true },
    speed: [0, 0.44, null, NaN, Infinity, 12.34],
    alt: [0, -12.4, 9.2, null, NaN, -0.1],
  };

  it('formats enabled and finite speed and altitude values including zero and negative altitude', () => {
    expect(stripTelemetryAt(SOURCE, 0)).toEqual({ speed: '0.0', alt: '0' });
    expect(stripTelemetryAt(SOURCE, 1)).toEqual({ speed: '0.4', alt: '-12' });
    expect(stripTelemetryAt(SOURCE, 5)).toEqual({ speed: '12.3', alt: '0' });
  });

  it('omits null, NaN, and Infinity samples', () => {
    expect(stripTelemetryAt(SOURCE, 2)).toEqual({ speed: null, alt: '9' });
    expect(stripTelemetryAt(SOURCE, 3)).toEqual({ speed: null, alt: null });
    expect(stripTelemetryAt(SOURCE, 4)).toEqual({ speed: null, alt: null });
  });

  it('omits channels whose HUD flag is off', () => {
    expect(
      stripTelemetryAt({ ...SOURCE, hud: { heading: true, alt: false, speed: true } }, 1),
    ).toEqual({ speed: '0.4', alt: null });
    expect(
      stripTelemetryAt({ ...SOURCE, hud: { heading: true, alt: true, speed: false } }, 1),
    ).toEqual({ speed: null, alt: '-12' });
    expect(
      stripTelemetryAt({ ...SOURCE, hud: { heading: true, alt: false, speed: false } }, 1),
    ).toEqual(EMPTY_TELEMETRY);
  });

  it('clamps out-of-range frames and handles empty or missing sources', () => {
    expect(stripTelemetryAt(SOURCE, -5)).toEqual({ speed: '0.0', alt: '0' });
    expect(stripTelemetryAt(SOURCE, 999)).toEqual({ speed: '12.3', alt: '0' });
    expect(stripTelemetryAt(null, 0)).toEqual(EMPTY_TELEMETRY);
    expect(stripTelemetryAt({ hud: { heading: false, alt: true, speed: true }, speed: [], alt: [] }, 0)).toEqual(
      EMPTY_TELEMETRY,
    );
  });

  it('compares formatted telemetry equality', () => {
    expect(sameStripTelemetry({ speed: '0.4', alt: '9' }, { speed: '0.4', alt: '9' })).toBe(true);
    expect(sameStripTelemetry({ speed: '0.4', alt: '9' }, { speed: '0.5', alt: '9' })).toBe(false);
    expect(sameStripTelemetry({ speed: null, alt: null }, EMPTY_TELEMETRY)).toBe(true);
  });
});
