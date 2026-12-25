import { describe, expect, it } from 'vitest';

import type { SceneData } from 'drone-path-engine/renderer/scene';
import { createTranslator } from '../../shared/desktop-i18n/core.js';
import { chipAriaLabel, chipReadoutsAt, formatChipValue } from '../../ui/lib/chipreadouts.js';

type Channels = Pick<SceneData, 'alt' | 'speed' | 'headingDeg'>;

const CHANNELS: Channels = {
  alt: [10, 11.4, null],
  speed: [null, 2.56, 3.14],
  headingDeg: [0, 90, 180],
};

describe('chipReadoutsAt', () => {
  it('reads the values at the frame', () => {
    expect(chipReadoutsAt(CHANNELS, 1)).toEqual({ headingDeg: 90, alt: 11.4, speed: 2.56 });
  });

  it('keeps a missing sample missing', () => {
    expect(chipReadoutsAt(CHANNELS, 2)).toEqual({ headingDeg: 180, alt: null, speed: 3.14 });
    expect(chipReadoutsAt(CHANNELS, 0)).toEqual({ headingDeg: 0, alt: 10, speed: null });
  });

  it('clamps an out-of-range frame to the nearest sample', () => {
    expect(chipReadoutsAt(CHANNELS, -5)).toEqual(chipReadoutsAt(CHANNELS, 0));
    expect(chipReadoutsAt(CHANNELS, 99)).toEqual(chipReadoutsAt(CHANNELS, 2));
    expect(chipReadoutsAt(CHANNELS, 1.4)).toEqual(chipReadoutsAt(CHANNELS, 1));
  });
});

describe('formatChipValue', () => {
  it('formats like the renderer: whole meters, one speed decimal', () => {
    expect(formatChipValue('alt', chipReadoutsAt(CHANNELS, 1), 'en')).toBe('11');
    expect(formatChipValue('speed', chipReadoutsAt(CHANNELS, 1), 'en')).toBe('2.6');
    expect(formatChipValue('speed', chipReadoutsAt(CHANNELS, 2), 'en')).toBe('3.1');
  });

  it('shows the dimmed placeholder for a missing value', () => {
    expect(formatChipValue('alt', chipReadoutsAt(CHANNELS, 2), 'en')).toBe('--');
    expect(formatChipValue('speed', chipReadoutsAt(CHANNELS, 0), 'en')).toBe('--');
    expect(formatChipValue('heading', { headingDeg: null, alt: null, speed: null }, 'en')).toBe('--');
  });

  it('uses the app language separators', () => {
    expect(formatChipValue('speed', chipReadoutsAt(CHANNELS, 1), 'de')).toBe('2,6');
    expect(formatChipValue('alt', { headingDeg: null, alt: 1234.4, speed: null }, 'de')).toBe('1234');
  });

  it('leaves the heading to the arrow glyph by default and formats degrees when requested', () => {
    expect(formatChipValue('heading', chipReadoutsAt(CHANNELS, 1), 'en')).toBe('');
    expect(formatChipValue('heading', { headingDeg: 135, alt: null, speed: null }, 'en', 'degrees')).toBe('135°');
    expect(formatChipValue('heading', { headingDeg: 359.7, alt: null, speed: null }, 'en', 'degrees')).toBe('0°');
    expect(formatChipValue('heading', { headingDeg: -45, alt: null, speed: null }, 'en', 'degrees')).toBe('315°');
    expect(formatChipValue('heading', { headingDeg: null, alt: null, speed: null }, 'en', 'degrees')).toBe('--');
  });
});

describe('chipAriaLabel (#283)', () => {
  const readouts = { headingDeg: 90, alt: 11.4, speed: 2.56 };

  it.for([
    { name: 'heading with degrees', chip: 'heading', on: true, want: 'Heading, 90°' },
    { name: 'altitude with meters', chip: 'alt', on: true, want: 'Altitude, 11 m' },
    { name: 'speed with meters per second', chip: 'speed', on: true, want: 'Speed, 2.6 m/s' },
    { name: 'heading off', chip: 'heading', on: false, want: 'Heading' },
    { name: 'altitude off', chip: 'alt', on: false, want: 'Altitude' },
    { name: 'speed off', chip: 'speed', on: false, want: 'Speed' },
  ] as const)('names $name with the full readout name', ({ chip, on, want }) => {
    expect(chipAriaLabel(chip, readouts, on)).toBe(want);
  });

  it('uses the locale decimal mark for speed', () => {
    const t = createTranslator('es', { 'chipreadouts.speedValue': '{name}, {value} m/s', 'chipreadouts.speed': 'Velocidad' });
    expect(chipAriaLabel('speed', readouts, true, t)).toBe('Velocidad, 2,6 m/s');
  });

  it('falls back to the bare name when the value is missing', () => {
    const empty = { headingDeg: null, alt: null, speed: null };
    expect(chipAriaLabel('heading', empty, true)).toBe('Heading');
    expect(chipAriaLabel('alt', empty, true)).toBe('Altitude');
    expect(chipAriaLabel('speed', empty, true)).toBe('Speed');
  });
});
