import { timeAt } from 'drone-path-core/frametime';
import type { TrackRecord } from 'drone-path-core/track';

export function replayAltitude(
  records: readonly TrackRecord[],
  frames: number,
  fps: number,
): number[] {
  // The HUD can fall back to absolute altitude on individual frames. That
  // fallback cannot be mixed with relative values when placing 3D geometry.
  const samples = records.flatMap(({ lat, lng, altRel, tSec }) =>
    typeof lat === 'number' && typeof lng === 'number' && typeof altRel === 'number' &&
    [lat, lng, altRel, tSec].every(Number.isFinite)
      ? [{ time: tSec, altitude: altRel }]
      : [],
  ).sort((a, b) => a.time - b.time);
  if (samples.length === 0) return Array<number>(frames).fill(0);

  const baseline = samples[0].altitude;
  let next = 0;
  return Array.from({ length: frames }, (_, frame) => {
    const time = timeAt(frame, fps);
    while (next < samples.length && samples[next].time <= time) next++;
    const before = samples[next - 1];
    const after = samples[next];
    if (!before) return 0;
    if (!after) return before.altitude - baseline;
    const fraction = (time - before.time) / (after.time - before.time);
    return before.altitude - baseline + (after.altitude - before.altitude) * fraction;
  });
}
