import { DEFAULT_LOCALE, tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { Locale, Translate } from '../../shared/desktop-i18n/loader.js';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { formatNumber } from './numberformat.js';

/** The three on-frame readouts, in the order the chips appear. */
export type HudChipId = 'heading' | 'alt' | 'speed';

export interface ChipReadouts {
  headingDeg: number | null;
  alt: number | null;
  speed: number | null;
}

type ChipChannels = Pick<SceneData, 'alt' | 'speed' | 'headingDeg'>;

/** The values the chips show at one frame, as the renderer reads them. */
export function chipReadoutsAt(channels: ChipChannels, frame: number): ChipReadouts {
  const i = Math.max(0, Math.min(channels.alt.length - 1, Math.round(frame)));
  return {
    headingDeg: channels.headingDeg[i] ?? null,
    alt: channels.alt[i] ?? null,
    speed: channels.speed[i] ?? null,
  };
}

// Ungrouped like the export HUD's on-frame digits.
function chipNumber(chip: 'heading' | 'alt' | 'speed', value: number, locale: Locale): string {
  return chip === 'speed'
    ? formatNumber(locale, value, { fractionDigits: 1, grouping: false })
    : formatNumber(locale, Math.round(value), { grouping: false });
}

/** A missing or disabled value renders as the dimmed "--", like the map strip. */
export function formatChipValue(chip: HudChipId, readouts: ChipReadouts, locale: Locale): string {
  if (chip === 'heading') return readouts.headingDeg === null ? '--' : '';
  const value = chip === 'alt' ? readouts.alt : readouts.speed;
  if (value === null) return '--';
  return chipNumber(chip, value, locale);
}

export function chipUnits(t: Translate): Record<HudChipId, string> {
  return {
    heading: '',
    alt: t('hudChips.unitMeters'),
    speed: t('hudChips.unitMetersPerSecond'),
  };
}

export function chipNames(t: Translate): Record<HudChipId, string> {
  return {
    heading: t('chipreadouts.heading'),
    alt: t('chipreadouts.altitude'),
    speed: t('chipreadouts.speed'),
  };
}

/** The chip's accessible name: the full readout name with its value, so
    screen readers hear "Heading, 90°" where the pill reads "HDG" (#283). */
export function chipAriaLabel(
  chip: HudChipId,
  readouts: ChipReadouts,
  on: boolean,
  t: Translate = tEnglish,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const name = chipNames(t)[chip];
  if (!on) return name;
  if (chip === 'heading') {
    return readouts.headingDeg === null
      ? name
      : t('chipreadouts.headingValue', { name, value: chipNumber('heading', readouts.headingDeg, locale) });
  }
  const value = chip === 'alt' ? readouts.alt : readouts.speed;
  if (value === null) return name;
  const text = chipNumber(chip, value, locale);
  return chip === 'alt'
    ? t('chipreadouts.altitudeValue', { name, value: text })
    : t('chipreadouts.speedValue', { name, value: text });
}
