import type { RouteWaypoint } from './locations.js';

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

export function buildSrtText(waypoints: readonly RouteWaypoint[], startMs: number, includeAltitude: boolean): string {
  return waypoints
    .map((point, index) => {
      const nextSec = waypoints[index + 1]?.tSec ?? point.tSec + 1;
      const absAlt = point.altAbs ?? 450;
      const relAlt = Math.max(10, absAlt - 400);
      const stamp = new Date(startMs + Math.round(point.tSec * 1000))
        .toISOString()
        .replace('T', ' ')
        .replace('Z', '');
      return [
        String(index + 1),
        `${formatSrtTimestamp(point.tSec)} --> ${formatSrtTimestamp(nextSec)}`,
        `<font size="28">FrameCnt: ${index * 30 + 1}, DiffTime: 33ms`,
        stamp,
        `[iso: 200] [shutter: 1/400.0] [fnum: 2.2] [ev: 0] [ct: 5200] ` +
          `[latitude: ${point.lat.toFixed(6)}] [longitude: ${point.lon.toFixed(6)}]` +
          (includeAltitude ? ` [rel_alt: ${relAlt.toFixed(3)} abs_alt: ${absAlt.toFixed(3)}]` : '') + '</font>',
        '',
      ].join('\n');
    })
    .join('\n');
}
