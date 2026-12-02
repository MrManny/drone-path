const ISO_ZONED_TIME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/u;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;
const DAY_MS = 86_400_000;

function validCalendarDay(day: string): boolean {
  const epoch = Date.parse(day);
  return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 10) === day;
}

export function zonedTimeMs(time: string): number {
  const day = ISO_ZONED_TIME.exec(time)?.[1];
  return day && validCalendarDay(day) ? Date.parse(time) : NaN;
}

export function parseDateBound(time: string): number {
  const epoch = ISO_DAY.test(time) && validCalendarDay(time) ? Date.parse(time) : zonedTimeMs(time);
  if (!Number.isFinite(epoch)) throw new Error('expected an ISO date or timestamp with a time zone');
  return epoch;
}

export function dateRangeToBounds(
  fromDate?: string,
  toDate?: string,
): { afterMs?: number; beforeMs?: number } {
  const from = fromDate?.trim() ?? '';
  const to = toDate?.trim() ?? '';
  const afterMs = from ? parseDateBound(from) : undefined;
  const beforeMs = to
    ? (ISO_DAY.test(to) ? parseDateBound(to) + DAY_MS : parseDateBound(to))
    : undefined;
  return {
    ...(afterMs !== undefined ? { afterMs } : {}),
    ...(beforeMs !== undefined ? { beforeMs } : {}),
  };
}
