/**
 * A cloth resting on a slope, on Veil's CPU solver, for the guide's "Collisions and friction"
 * chapter: whether it holds or slides depends on friction against the slope's steepness.
 */
import { createCpuWorld, type CpuWorld } from '../../../src/cpu/CpuWorld';
import { createGrid } from '../../../src/meshes/grid';
import type { ClothSpec, PlaneCollider, Vec3 } from '../../../src/types';
import type { Drawable } from './draw';

/** Size of the square cloth on the slope, meters. */
export const SLOPE_CLOTH = 0.3;
/** Where the slope's plane passes, meters. */
const SLOPE_ORIGIN: Vec3 = [0, 1, 0];

/** Downhill unit vector of a slope tilted `angle` radians, falling towards +x. */
export function downhill(angle: number): Vec3 {
  return [Math.cos(angle), -Math.sin(angle), 0];
}

/** The slope as a plane collider: tilted `angle` radians, falling towards +x, of `friction`. */
export function slope(angle: number, friction: number): PlaneCollider {
  return {
    kind: 'plane',
    point: SLOPE_ORIGIN,
    normal: [Math.sin(angle), Math.cos(angle), 0],
    friction,
  };
}

/**
 * A 30 cm square cloth, `cells` × `cells`, lying on the slope a few millimeters above it (it
 * settles onto it at once), with `friction`.
 */
export function clothOnSlope(angle: number, friction: number, cells = 10): ClothSpec {
  const g = createGrid({
    width: SLOPE_CLOTH,
    height: SLOPE_CLOTH,
    columns: cells,
    rows: cells,
    plane: 'xz',
    center: [0, 0, 0],
  });
  const n = slope(angle, friction).normal;
  const lift = 0.005;
  const p = g.positions;
  for (let v = 0; v < p.length / 3; v++) {
    const x = p[3 * v];
    p[3 * v] = SLOPE_ORIGIN[0] + x * Math.cos(angle) + n[0] * lift;
    p[3 * v + 1] = SLOPE_ORIGIN[1] - x * Math.sin(angle) + n[1] * lift;
    p[3 * v + 2] += SLOPE_ORIGIN[2];
  }
  return { positions: p, triangles: g.triangles, uvs: g.uvs, material: { friction } };
}

/** Adds the slope and the cloth to `world` and returns the cloth's handle. */
export function setUpSlope(world: CpuWorld, angle: number, friction: number, cells = 10) {
  world.addCollider(slope(angle, friction));
  return world.addCloth(clothOnSlope(angle, friction, cells));
}

/** How far the cloth's center has moved downhill from where it started, meters. */
export function slid(spec: ClothSpec, positions: Float32Array, angle: number): number {
  const d = downhill(angle);
  let sum = 0;
  const n = positions.length / 3;
  for (let v = 0; v < n; v++) {
    for (let i = 0; i < 3; i++) sum += (positions[3 * v + i] - spec.positions[3 * v + i]) * d[i];
  }
  return sum / n;
}

/** Runs the cloth on the slope for `seconds` and returns how far it slid, meters. */
export function slideDistance(angle: number, friction: number, seconds: number): number {
  const world = createCpuWorld();
  const spec = clothOnSlope(angle, friction);
  world.addCollider(slope(angle, friction));
  const cloth = world.addCloth(spec);
  for (let f = 0; f < Math.round(seconds * 60); f++) world.step(1 / 60);
  return slid(spec, world.positions(cloth), angle);
}

/** A flat rectangle for drawing, `nu` × `nv` cells, spanning `u` and `v` from `corner`. */
export function quad(
  corner: Vec3,
  u: Vec3,
  v: Vec3,
  nu: number,
  nv: number,
  color: Drawable['color'],
): Drawable {
  const positions: number[] = [];
  const triangles: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      for (let k = 0; k < 3; k++) positions.push(corner[k] + (i / nu) * u[k] + (j / nv) * v[k]);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      triangles.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
    }
  }
  return { positions, triangles, color };
}

/** The slope drawn as a board, `length` m downhill from a little above the cloth, 50 cm wide. */
export function slopeBoard(angle: number, length: number, color: Drawable['color']): Drawable {
  const d = downhill(angle);
  const start = -0.25;
  const corner: Vec3 = [
    SLOPE_ORIGIN[0] + start * d[0],
    SLOPE_ORIGIN[1] + start * d[1],
    SLOPE_ORIGIN[2] - 0.25,
  ];
  return quad(corner, [length * d[0], length * d[1], 0], [0, 0, 0.5], 1, 1, color);
}
