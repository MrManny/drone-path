import { DEG_TO_RAD } from 'drone-path-core/geo';

export type RoofPoint = [number, number];
export type RoofVertex = [number, number, number];

interface RoofTriangle {
  vertices: [RoofVertex, RoofVertex, RoofVertex];
  surface: 'roof' | 'wall' | 'underside';
  bottomVertices: number;
}

type Plane = [number, number, number];
type RoofShape = 'gabled' | 'hipped' | 'pyramidal' | 'skillion';

export function isShapedRoof(value: unknown): value is RoofShape {
  return value === 'gabled' || value === 'hipped' || value === 'pyramidal' || value === 'skillion';
}

const EPSILON = 1e-7;
const MAX_CORNERS = 24;

const dot = ([x, y]: RoofPoint, [u, v]: RoofPoint) => x * u + y * v;
const minus = ([x, y]: RoofPoint, [u, v]: RoofPoint): RoofPoint => [x - u, y - v];
const cross = ([x, y]: RoofPoint, [u, v]: RoofPoint) => x * v - y * u;
const planeHeight = ([a, b, c]: Plane, [x, y]: RoofPoint) => a * x + b * y + c;
const next = (ring: RoofPoint[], i: number) => ring[(i + 1) % ring.length];

function convexCorners(ring: RoofPoint[]): RoofPoint[] | null {
  if (ring.length < 4 || ring.length > MAX_CORNERS + 1 || ring.flat().some((n) => !Number.isFinite(n))) return null;
  if (Math.hypot(...minus(ring[0], ring[ring.length - 1])) > EPSILON) return null;
  const vertices = ring.slice(0, -1);
  const area = vertices.reduce((sum, point, i) => sum + cross(point, next(vertices, i)), 0);
  if (Math.abs(area) <= EPSILON) return null;
  if (area < 0) vertices.reverse();
  // Testing all corners against every edge also rejects self-crossing rings.
  for (const [i, point] of vertices.entries()) {
    const edge = minus(next(vertices, i), point);
    if (Math.hypot(...edge) <= EPSILON ||
      vertices.some((other) => cross(edge, minus(other, point)) < -EPSILON)) return null;
  }
  return vertices;
}

function slopeDirection(corners: RoofPoint[], properties: Record<string, unknown>): RoofPoint {
  const raw = properties['roof:direction'];
  if (typeof raw === 'string') {
    const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(raw.trim().toUpperCase());
    const degrees = compass >= 0 ? compass * 45 : (/^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN);
    if (degrees >= 0 && degrees <= 360) {
      const angle = degrees * DEG_TO_RAD;
      // Mercator north points toward negative y.
      return [Math.sin(angle), -Math.cos(angle)];
    }
  }
  return footprintSlope(corners, properties['roof:orientation']);
}

function footprintSlope(corners: RoofPoint[], orientation: unknown): RoofPoint {
  let longest: RoofPoint = [0, 0];
  for (const [i, point] of corners.entries()) {
    const edge = minus(next(corners, i), point);
    if (dot(edge, edge) > dot(longest, longest) + EPSILON) longest = edge;
  }
  const length = Math.hypot(...longest);
  let [x, y] = longest.map((value) => value / length);
  if (x < -EPSILON || (Math.abs(x) <= EPSILON && y < 0)) [x, y] = [-x, -y];
  return orientation === 'across' ? [x, y] : [-y, x];
}

function extent(corners: RoofPoint[], axis: RoofPoint) {
  const coordinates = corners.map((point) => dot(point, axis));
  return { low: Math.min(...coordinates), high: Math.max(...coordinates) };
}

function followsRectangle(corners: RoofPoint[], across: RoofPoint): boolean {
  const along: RoofPoint = [-across[1], across[0]];
  const width = extent(corners, across);
  const length = extent(corners, along);
  // Allow small projection and mapped-coordinate rounding at the eaves.
  const tolerance = EPSILON + Math.min(0.05, 0.002 * Math.min(width.high - width.low, length.high - length.low));
  const sides: [RoofPoint, number][] = [
    [across, width.low], [across, width.high], [along, length.low], [along, length.high],
  ];
  return corners.every((point, i) => {
    const following = next(corners, i);
    return sides.some(([axis, side]) =>
      Math.abs(dot(point, axis) - side) <= tolerance &&
      Math.abs(dot(following, axis) - side) <= tolerance,
    );
  });
}

function roofPlanes(shape: RoofShape, corners: RoofPoint[], center: RoofPoint, across: RoofPoint): Plane[] {
  if (shape === 'pyramidal') {
    return corners.map((point, i) => {
      const [x, y] = minus(next(corners, i), point);
      const d = cross([x, y], minus(center, point));
      return [-y / d, x / d, (y * point[0] - x * point[1]) / d];
    });
  }

  const along: RoofPoint = [-across[1], across[0]];
  const { low, high } = extent(corners, across);
  const span = high - low;
  const descending: Plane = [-across[0], -across[1], high];
  if (shape === 'skillion') return [descending];
  const ascending: Plane = [across[0], across[1], -low];
  if (shape === 'gabled') return [ascending, descending];

  const ends = extent(corners, along);
  // Shorten the ridge by up to half the roof width at each hip.
  const pitch = Math.max(1, 1.5 * span / (ends.high - ends.low));
  return [
    ascending, descending,
    [along[0] * pitch, along[1] * pitch, -ends.low * pitch],
    [-along[0] * pitch, -along[1] * pitch, ends.high * pitch],
  ];
}

function interpolate(a: RoofPoint, b: RoofPoint, t: number): RoofPoint {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function clipFace(polygon: RoofPoint[], plane: Plane, other: Plane): RoofPoint[] {
  const difference: Plane = [other[0] - plane[0], other[1] - plane[1], other[2] - plane[2]];
  const result: RoofPoint[] = [];
  for (const [i, a] of polygon.entries()) {
    const b = next(polygon, i);
    const u = planeHeight(difference, a);
    const v = planeHeight(difference, b);
    if (u >= -EPSILON) result.push(a);
    if ((u < -EPSILON && v > EPSILON) || (u > EPSILON && v < -EPSILON)) {
      result.push(interpolate(a, b, u / (u - v)));
    }
  }
  return result;
}

function roofRise(raw: unknown, width: number, height: number): number {
  const match = typeof raw === 'string' ? raw.trim().match(/^(\d+(?:\.\d+)?)\s*(m|ft|'|feet)?$/i) : null;
  const factor = match?.[2] && match[2].toLowerCase() !== 'm' ? 0.3048 : 1;
  const hinted = match ? Number(match[1]) * factor : 0;
  if (hinted > 0 && hinted <= height) return hinted;
  return Math.min(width * 0.25, height * 0.35, 4);
}

function boundaryPoints(a: RoofPoint, b: RoofPoint, planes: Plane[]): RoofPoint[] {
  const splits = new Set([0, 1]);
  for (const [i, plane] of planes.entries()) {
    for (const other of planes.slice(i + 1)) {
      const start = planeHeight(plane, a) - planeHeight(other, a);
      const end = planeHeight(plane, b) - planeHeight(other, b);
      if (start * end < 0) splits.add(start / (start - end));
    }
  }
  return [...splits].sort((u, v) => u - v).map((t) => interpolate(a, b, t));
}

export function replayRoofGeometry(rings: RoofPoint[][], properties: Record<string, unknown>): RoofTriangle[] | null {
  const shape = properties['roof:shape'];
  if (!isShapedRoof(shape)) return null;
  const { height, base } = properties;
  if (typeof height !== 'number' || typeof base !== 'number' || !Number.isFinite(height) ||
    !Number.isFinite(base) || height <= base || rings.length !== 1) return null;
  const corners = convexCorners(rings[0]);
  if (!corners) return null;

  const center: RoofPoint = corners.reduce<RoofPoint>(
    ([x, y], [u, v]) => [x + u / corners.length, y + v / corners.length], [0, 0],
  );
  let across = slopeDirection(corners, properties);
  if (shape === 'hipped' && !followsRectangle(corners, across)) {
    // An approximate compass tag shouldn't rule out a sound footprint.
    across = footprintSlope(corners, properties['roof:orientation']);
    if (!followsRectangle(corners, across)) return null;
  }
  const candidatePlanes = roofPlanes(shape, corners, center, across);
  // Collinear pyramid edges produce identical planes and would duplicate faces.
  const planes = candidatePlanes.filter((plane, index) => !candidatePlanes.slice(0, index)
    .some((other) => plane.every((value, i) => Math.abs(value - other[i]) < EPSILON)));
  if (planes.flat().some((value) => !Number.isFinite(value))) return null;
  const faces = planes.map((plane) => planes.reduce((face, other) =>
    other === plane ? face : clipFace(face, plane, other), corners));
  const peak = Math.max(...faces.flatMap((face, i) => face.map((p) => planeHeight(planes[i], p))));
  if (peak <= EPSILON) return null;

  const { high, low } = extent(corners, across);
  const rise = roofRise(properties['roof:height'], high - low, height - base);
  const eaves = height - rise;
  const roof = ([x, y]: RoofPoint): RoofVertex => {
    const level = Math.min(...planes.map((plane) => planeHeight(plane, [x, y])));
    return [x, y, eaves + rise * Math.max(0, Math.min(1, level / peak))];
  };
  const bottom = ([x, y]: RoofPoint): RoofVertex => [x, y, base];

  const triangles: RoofTriangle[] = [];
  function add(surface: RoofTriangle['surface'], a: RoofVertex, b: RoofVertex, c: RoofVertex, bottomVertices = 0) {
    triangles.push({ surface, vertices: [a, b, c], bottomVertices });
  }
  for (const face of faces) {
    for (let i = 2; i < face.length; i++) {
      if (cross(minus(face[i - 1], face[0]), minus(face[i], face[0])) > EPSILON) {
        add('roof', roof(face[0]), roof(face[i - 1]), roof(face[i]));
      }
    }
  }
  for (const [i, a] of corners.entries()) {
    const b = next(corners, i);
    const edge = shape === 'pyramidal' ? [a, b] : boundaryPoints(a, b, planes);
    for (let j = 1; j < edge.length; j++) {
      const p = edge[j - 1];
      const q = edge[j];
      add('wall', bottom(p), roof(q), roof(p), 1);
      add('wall', bottom(p), bottom(q), roof(q), 2);
    }
  }
  if (base > 0) {
    for (let i = 2; i < corners.length; i++) {
      add('underside', bottom(corners[0]), bottom(corners[i]), bottom(corners[i - 1]));
    }
  }
  return triangles;
}
