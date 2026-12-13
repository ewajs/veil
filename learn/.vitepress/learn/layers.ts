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
 * waist, with or without self-collision. Its ring vertices go round the y axis; the tube is welded
 * where the ring closes.
 */
export function smallSkirt(x: number, selfCollision: boolean, around = 24, rows = 10): ClothSpec {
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
      if ((i + j) % 2) triangles.push(a, c, b, b, c, d);
      else triangles.push(a, c, d, a, d, b);
    }
  }
  const pinned = Uint32Array.from({ length: 8 }, (_, i) => (i * around) / 8);
  return { positions, triangles: Uint32Array.from(triangles), pinned, selfCollision };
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
