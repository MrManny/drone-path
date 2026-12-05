import type { Locale, Translate } from '../../shared/desktop-i18n/loader.js';
import { formatNumber } from './numberformat.js';

export function formatArchiveDistance(
  distanceM: number | null | undefined,
  t: Translate,
  locale: Locale,
): string {
  if (distanceM === null || distanceM === undefined || !Number.isFinite(distanceM)) return '--';
  if (distanceM >= 1000) {
    return t('archiveWorkspace.distanceKilometers', { value: formatNumber(locale, distanceM / 1000, { fractionDigits: 1 }) });
  }
  return t('archiveWorkspace.distanceMeters', { value: formatNumber(locale, Math.round(distanceM)) });
}
