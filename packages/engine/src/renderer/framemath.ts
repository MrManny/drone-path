export function computeScale(width: number, height: number): number {
  return Math.max(0.7, Math.min(2.2, Math.min(width, height) / 1024));
}

export function smoothstep(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}

export function metersPerPixel(lat: number, zoom: number): number {
  return (156543.033928 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

export function scaleBarMeters(mPerPx: number, maxPx: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  let best = steps[0];
  for (const step of steps) {
    if (step / mPerPx <= maxPx) best = step;
  }
  return best;
}
