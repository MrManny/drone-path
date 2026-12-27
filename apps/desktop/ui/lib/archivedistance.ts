import { fixed } from '../../shared/desktop-i18n/loader.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';

const MISSING_READOUT = '--';

function isMeasured(meters: number | null | undefined): meters is number {
  return meters !== null && meters !== undefined && Number.isFinite(meters);
}

export function formatArchiveDistance(
  distanceM: number | null | undefined,
  t: Translate,
): string {
  if (!isMeasured(distanceM)) return MISSING_READOUT;
  if (distanceM >= 1000) {
    return t('archiveWorkspace.distanceKilometers', { value: fixed(distanceM / 1000, 1) });
  }
  return t('archiveWorkspace.distanceMeters', { value: Math.round(distanceM) });
}

export function formatArchiveAltitude(
  altitudeM: number | null | undefined,
  t: Translate,
): string {
  if (!isMeasured(altitudeM)) return MISSING_READOUT;
  return t('archiveWorkspace.altitudeMeters', { value: Math.round(altitudeM) });
}
