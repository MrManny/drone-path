// Mirrors the app's whole-second timeline label (`m:ss`, or `m:ss.0` where the UI shows tenths).
export function timelineLabel(sec: number, tenths = false): string {
  const total = Math.round(sec);
  const label = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  return tenths ? `${label}.0` : label;
}
