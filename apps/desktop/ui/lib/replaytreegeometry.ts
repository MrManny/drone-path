import type { TreeSpecies } from 'drone-path-desktop/shared/ipc';

type Vec3 = [number, number, number];
type RGB = [number, number, number];

export const TREE_ARCHETYPE_COUNT = 6;

const TRUNK_COLOR: RGB = [0.40, 0.30, 0.23];
const BROAD_PALETTE: readonly RGB[] = [
  [0.31, 0.45, 0.27],
  [0.36, 0.49, 0.30],
  [0.27, 0.40, 0.24],
];
const CONIFER_PALETTE: readonly RGB[] = [
  [0.20, 0.33, 0.21],
  [0.24, 0.38, 0.24],
  [0.17, 0.29, 0.19],
];

const SUN_LENGTH = Math.hypot(0.4, -0.4, 0.82);
const SUN: Vec3 = [0.4 / SUN_LENGTH, -0.4 / SUN_LENGTH, 0.82 / SUN_LENGTH];

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function shade(a: Vec3, b: Vec3, c: Vec3, base: RGB, ao: number): RGB {
  const n = cross(sub(b, a), sub(c, a));
  const length = Math.hypot(n[0], n[1], n[2]);
  const light = (length > 0 ? 0.74 + 0.26 * (dot(n, SUN) / length) : 0.74) * ao;
  return [
    Math.min(1, Math.max(0, base[0] * light)),
    Math.min(1, Math.max(0, base[1] * light)),
    Math.min(1, Math.max(0, base[2] * light)),
  ];
}

function pushTri(out: number[], a: Vec3, b: Vec3, c: Vec3, color: RGB): void {
  out.push(a[0], a[1], a[2], color[0], color[1], color[2]);
  out.push(b[0], b[1], b[2], color[0], color[1], color[2]);
  out.push(c[0], c[1], c[2], color[0], color[1], color[2]);
}

function pushTrunk(out: number[], z0: number, z1: number, r0: number, r1: number): void {
  const sides = 6;
  for (let i = 0; i < sides; i++) {
    const t0 = (i / sides) * Math.PI * 2;
    const t1 = ((i + 1) / sides) * Math.PI * 2;
    const p00: Vec3 = [Math.cos(t0) * r0, Math.sin(t0) * r0, z0];
    const p10: Vec3 = [Math.cos(t1) * r0, Math.sin(t1) * r0, z0];
    const p11: Vec3 = [Math.cos(t1) * r1, Math.sin(t1) * r1, z1];
    const p01: Vec3 = [Math.cos(t0) * r1, Math.sin(t0) * r1, z1];
    pushTri(out, p00, p10, p11, shade(p00, p10, p11, TRUNK_COLOR, 0.78));
    pushTri(out, p00, p11, p01, shade(p00, p11, p01, TRUNK_COLOR, 0.78));
  }
}

function pushCone(
  out: number[], z0: number, z1: number, radius: number, rot: number, ox: number, oy: number,
  color: RGB, aoBot: number, aoTop: number,
): void {
  const sides = 7;
  const tip: Vec3 = [ox, oy, z1];
  const center: Vec3 = [ox, oy, z0];
  for (let i = 0; i < sides; i++) {
    const t0 = rot + (i / sides) * Math.PI * 2;
    const t1 = rot + ((i + 1) / sides) * Math.PI * 2;
    const p0: Vec3 = [ox + Math.cos(t0) * radius, oy + Math.sin(t0) * radius, z0];
    const p1: Vec3 = [ox + Math.cos(t1) * radius, oy + Math.sin(t1) * radius, z0];
    pushTri(out, p0, p1, tip, shade(p0, p1, tip, color, 0.5 * (aoBot + aoTop)));
    pushTri(out, center, p1, p0, shade(center, p1, p0, color, aoBot * 0.82));
  }
}

function pushLobe(
  out: number[], cx: number, cy: number, cz: number, rx: number, ry: number, rz: number,
  color: RGB, aoBase: number, aoTop: number,
): void {
  const rings = 3;
  const slices = 7;
  const rows: Vec3[][] = [];
  for (let r = 0; r <= rings; r++) {
    const phi = -Math.PI / 2 + (r / rings) * Math.PI;
    const z = cz + Math.sin(phi) * rz;
    const rad = Math.cos(phi);
    const row: Vec3[] = [];
    for (let s = 0; s < slices; s++) {
      const theta = (s / slices) * Math.PI * 2 + (r % 2) * (Math.PI / slices) * 0.5;
      row.push([cx + Math.cos(theta) * rx * rad, cy + Math.sin(theta) * ry * rad, z]);
    }
    rows.push(row);
  }
  for (let r = 0; r < rings; r++) {
    const ao = aoBase + ((r + 0.5) / rings) * (aoTop - aoBase);
    for (let s = 0; s < slices; s++) {
      const next = (s + 1) % slices;
      const a = rows[r][s], b = rows[r][next], c = rows[r + 1][next], d = rows[r + 1][s];
      if (r > 0) pushTri(out, a, b, c, shade(a, b, c, color, ao));
      if (r < rings - 1) pushTri(out, a, c, d, shade(a, c, d, color, ao));
    }
  }
}

function buildArchetype(species: TreeSpecies, variant: 0 | 1 | 2): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  // Slight root skirt (-0.06) keeps trunks grounded on sloping terrain.
  pushTrunk(out, -0.06, 0.36, 0.06, 0.04);
  if (species === 'needleleaved') {
    const color = CONIFER_PALETTE[variant];
    const phase = variant * 0.35;
    pushCone(out, 0.20, 0.58, 0.50, 0.1 + phase, 0.02, -0.01, color, 0.72, 0.94);
    pushCone(out, 0.42, 0.80, 0.40, 0.5 + phase, -0.02, 0.02, color, 0.82, 1.02);
    pushCone(out, 0.65, 1.00, 0.27, 0.9 + phase, 0.01, 0.01, color, 0.92, 1.12);
  } else {
    const color = BROAD_PALETTE[variant];
    const shift = (variant - 1) * 0.03;
    pushLobe(out, -0.14 + shift, -0.08, 0.54, 0.36, 0.34, 0.28, color, 0.72, 0.96);
    pushLobe(out, 0.16, -0.05 + shift, 0.60, 0.34, 0.35, 0.29, color, 0.76, 1.00);
    pushLobe(out, -0.01, 0.14 - shift, 0.72, 0.37, 0.36, 0.30, color, 0.84, 1.10);
  }
  return new Float32Array(out);
}

export function archetypeIndex(species: TreeSpecies, variant: 0 | 1 | 2): number {
  return (species === 'needleleaved' ? 3 : 0) + variant;
}

export function createTreeArchetypes(): Float32Array<ArrayBuffer>[] {
  return [
    buildArchetype('broadleaved', 0),
    buildArchetype('broadleaved', 1),
    buildArchetype('broadleaved', 2),
    buildArchetype('needleleaved', 0),
    buildArchetype('needleleaved', 1),
    buildArchetype('needleleaved', 2),
  ];
}
