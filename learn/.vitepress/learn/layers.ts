/**
 * Two small skirts in a breeze, without and with self-collision, for the guide's "Layers" chapter.
 */
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import type { ClothSpec, WindSpec } from '../../../src/types';
import { crossingEdges } from '../../../test/crossings';

/** The breeze the skirts stand in. */
export const LAYERS_WIND: WindSpec = { velocity: [1.5, 0, 0], gustiness: 0.6 };

/** Size of {@link smallSkirt}: radius, length and the height of its waist, meters. */
export const SKIRT = { radius: 0.1, length: 0.3, waist: 1.3 };

/**
 * A tube of fabric 20 cm across and 30 cm long, centered on x = `x`, held at eight points of its
 * waist, with or without self-collision, and with the share of wind its inside catches. Its ring vertices go round the y axis; the tube is welded
 * where the ring closes.
 */
export function smallSkirt(
  x: number,
  selfCollision: boolean,
  innerWind = 1,
  around = 24,
  rows = 10,
): ClothSpec {
  const { radius, length, waist } = SKIRT;
  const positions = new Float32Array(3 * around * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < around; i++) {
      const a = (2 * Math.PI * i) / around;
      positions.set(
        [x + radius * Math.cos(a), waist - (length * j) / rows, radius * Math.sin(a)],
        3 * (j * around + i),
      );
    }
  }
  const triangles: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * around + i;
      const b = j * around + ((i + 1) % around);
      const [c, d] = [a + around, b + around];
      // Counter-clockwise seen from outside: the front of each triangle is the tube's outside.
      if ((i + j) % 2) triangles.push(a, b, c, b, d, c);
      else triangles.push(a, d, c, a, b, d);
    }
  }
  const pinned = Uint32Array.from({ length: 8 }, (_, i) => (i * around) / 8);
  return {
    positions,
    triangles: Uint32Array.from(triangles),
    pinned,
    selfCollision,
    material: { innerWind },
  };
}

/** How far downwind (+x) the hem of a {@link smallSkirt} centered at `x0` has gone, meters. */
export function hemDrift(positions: Float32Array, x0: number, around = 24, rows = 10): number {
  let sum = 0;
  for (let i = 0; i < around; i++) sum += positions[3 * (rows * around + i)];
  return sum / around - x0;
}

/** Edges of a cloth that pass through its own triangles. */
export function crossings(spec: ClothSpec, positions: Float32Array): number {
  return crossingEdges(spec.triangles, positions);
}

/** The most crossing edges of {@link smallSkirt} in {@link LAYERS_WIND} over `seconds`. */
export function worstCrossings(selfCollision: boolean, seconds: number): number {
  const world = createCpuWorld();
  const spec = smallSkirt(0, selfCollision);
  const cloth = world.addCloth(spec);
  world.setWind(LAYERS_WIND);
  let most = 0;
  for (let f = 1; f <= Math.round(seconds * 60); f++) {
    world.step(1 / 60);
    if (f % 6 === 0) most = Math.max(most, crossings(spec, world.positions(cloth)));
  }
  return most;
}

/**
 * The breeze of the shelter explorer: strong enough to blow the skirts back, not so strong that
 * both blow out flat (at 2.5 m/s they drift 20 and 16 cm; at 1.5, 11 and 7).
 */
export const SHELTER_WIND: WindSpec = { velocity: [1.5, 0, 0], gustiness: 0.3 };

/**
 * How far downwind the hem of a self-colliding {@link smallSkirt} drifts on average over the last
 * half of `seconds` in {@link SHELTER_WIND}, when its inside catches `innerWind` of the wind.
 */
export function meanHemDrift(innerWind: number, seconds: number): number {
  const world = createCpuWorld();
  const cloth = world.addCloth(smallSkirt(0, true, innerWind));
  world.setWind(SHELTER_WIND);
  const frames = Math.round(seconds * 60);
  let sum = 0;
  let count = 0;
  for (let f = 1; f <= frames; f++) {
    world.step(1 / 60);
    if (f > frames / 2) {
      sum += hemDrift(world.positions(cloth), 0);
      count++;
    }
  }
  return sum / count;
}
