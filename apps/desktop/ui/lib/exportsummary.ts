import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { formatFps, parseRate } from 'drone-path-core/frametime';
import type { RecordingSummary } from 'drone-path-engine/pipeline';

// The spec line reads as media specs only: the encode wall time between them
// would read as a wrong media duration (#284).
function mediaSeconds(frames: number | undefined, fps: string | undefined): number | null {
  const rate = fps ? parseRate(fps) : null;
  const den = rate?.den ?? 1;
  if (!frames || !rate || !(rate.num > 0) || !(den > 0)) return null;
  return (frames * den) / rate.num;
}

function formatDuration(seconds: number, t: Translate): string {
  return seconds < 1 ? t('exportsummary.underSecond') : t('exportsummary.seconds', { duration: Math.round(seconds) });
}

export function formatExportSummary(summary: RecordingSummary, t: Translate = tEnglish): string {
  const { frames } = summary;
  const width = String(summary.width);
  const height = String(summary.height);
  const rate = summary.fps ? formatFps(summary.fps) : null;
  if (frames === undefined) {
    return rate === null
      ? t('exportsummary.size', { width, height })
      : t('exportsummary.rateSize', { rate, width, height });
  }
  if (rate === null) return t('exportsummary.frames', { count: frames, width, height });
  const seconds = mediaSeconds(frames, summary.fps);
  if (seconds === null) return t('exportsummary.framesRate', { count: frames, rate, width, height });
  return t('exportsummary.framesRateDuration', { count: frames, rate, duration: formatDuration(seconds, t), width, height });
}
