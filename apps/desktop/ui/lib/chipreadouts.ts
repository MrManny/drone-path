import type { CSSProperties } from 'react';
import { fixed, formatNumber, tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { Locale, Translate } from '../../shared/desktop-i18n/loader.js';
import type { HeadingFormat, MapStyle } from 'drone-path-engine/config';
import { formatHeadingDegrees, normalizeHeadingDegrees } from 'drone-path-engine/renderer/dom';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { themeFor } from 'drone-path-engine/renderer/theme';

/** The three on-frame readouts, in the order the chips appear. */
export type HudChipId = 'heading' | 'alt' | 'speed';

export interface ChipReadouts {
  headingDeg: number | null;
  alt: number | null;
  speed: number | null;
}

type ChipChannels = Pick<SceneData, 'alt' | 'speed' | 'headingDeg'>;

/** Derive CSS custom properties for .hud-readout chips from the active map theme and scale. */
export function hudReadoutStyle(
  style: MapStyle | undefined,
  trailColor: string | null = null,
  hudScale?: number,
): CSSProperties | undefined {
  const vars: Record<string, string> = {};
  if (style) {
    const theme = themeFor(style, trailColor);
    vars['--hud-readout-accent'] = theme.core;
    vars['--hud-readout-bg'] = theme.chipBg;
    vars['--hud-readout-fg'] = theme.chipFg;
    vars['--hud-readout-border'] = theme.chipBorder;
  }
  if (hudScale !== undefined) {
    vars['--hud-readout-scale'] = String(hudScale);
  }
  return Object.keys(vars).length > 0 ? vars : undefined;
}

/** The values the chips show at one frame, as the renderer reads them. */
export function chipReadoutsAt(channels: ChipChannels, frame: number): ChipReadouts {
  const i = Math.max(0, Math.min(channels.alt.length - 1, Math.round(frame)));
  return {
    headingDeg: channels.headingDeg[i] ?? null,
    alt: channels.alt[i] ?? null,
    speed: channels.speed[i] ?? null,
  };
}

/** A missing or disabled value renders as the dimmed "--", like the map strip.
    Ungrouped like the export HUD, so the preview reads "1234" as the burned-in frame does. */
export function formatChipValue(
  chip: HudChipId,
  readouts: ChipReadouts,
  locale: Locale,
  headingFormat: HeadingFormat = 'arrow',
): string {
  if (chip === 'heading') {
    if (readouts.headingDeg === null) return '--';
    return headingFormat === 'degrees' ? formatHeadingDegrees(readouts.headingDeg) : '';
  }
  const value = chip === 'alt' ? readouts.alt : readouts.speed;
  if (value === null) return '--';
  return chip === 'alt'
    ? formatNumber(locale, Math.round(value), { grouping: false })
    : formatNumber(locale, value, { fractionDigits: 1, grouping: false });
}

export function chipNames(t: Translate): Record<HudChipId, string> {
  return {
    heading: t('chipreadouts.heading'),
    alt: t('chipreadouts.altitude'),
    speed: t('chipreadouts.speed'),
  };
}

export function chipUnits(t: Translate): Record<HudChipId, string> {
  return {
    heading: '',
    alt: t('hudChips.unitMeters'),
    speed: t('hudChips.unitMetersPerSecond'),
  };
}

/** The chip's accessible name: the full readout name with its value, so
    screen readers hear "Heading, 90°" where the pill reads "HDG" (#283). */
export function chipAriaLabel(chip: HudChipId, readouts: ChipReadouts, on: boolean, t: Translate = tEnglish): string {
  const name = chipNames(t)[chip];
  if (!on) return name;
  if (chip === 'heading') {
    return readouts.headingDeg === null
      ? name
      : t('chipreadouts.headingValue', { name, value: normalizeHeadingDegrees(readouts.headingDeg) });
  }
  const value = chip === 'alt' ? readouts.alt : readouts.speed;
  if (value === null) return name;
  return chip === 'alt' ? t('chipreadouts.altitudeValue', { name, value: Math.round(value) }) : t('chipreadouts.speedValue', { name, value: fixed(value, 1) });
}
