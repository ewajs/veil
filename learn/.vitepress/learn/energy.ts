/**
 * Energy of a cloth swinging from two corners over time, on Veil's CPU solver, for the guide's
 * "Coming to rest" chapter.
 */
import { createCpuWorld } from '../../../src/cpu/CpuWorld';
import type { Material } from '../../../src/types';
import type { Point } from './plot';
import { hangingCloth } from './scenes';

/** Energy over time, joules, relative to the lowest value reached. */
export interface EnergyRun {
  /** Kinetic plus gravitational potential energy. */
  readonly total: readonly Point[];
  /** Kinetic energy alone. */
  readonly kinetic: readonly Point[];
  /** Mean speed at the end, m/s. */
  readonly finalSpeed: number;
}

/**
 * Drops a `cells` × `cells` cloth, 60 cm wide, hanging from its two top corners (without long-range
 * attachments), and records its energy every frame for `seconds`.
 */
export function swingEnergy(material: Material, seconds: number, cells = 10): EnergyRun {
  // Without long-range attachments, which would stop most of the swinging on their own.
  const spec = { ...hangingCloth(cells, 0.6, 0, material, 'corners'), attachments: false };
  const world = createCpuWorld();
  const cloth = world.addCloth(spec);
  // Lumped masses from the rest shape, as the solver does.
  const density = material.density ?? 0.1;
  const r = spec.positions;
  const mass = new Float64Array(r.length / 3);
  for (let t = 0; t < spec.triangles.length / 3; t++) {
    const [a, b, c] = spec.triangles.subarray(3 * t, 3 * t + 3);
    const ux = r[3 * b] - r[3 * a];
    const uy = r[3 * b + 1] - r[3 * a + 1];
    const wx = r[3 * c] - r[3 * a];
    const wy = r[3 * c + 1] - r[3 * a + 1];
    const area = Math.abs(ux * wy - uy * wx) / 2; // the cloth starts flat in the xy plane
    for (const i of [a, b, c]) mass[i] += (area * density) / 3;
  }
  const total: Point[] = [];
  const kinetic: Point[] = [];
  let speed = 0;
  for (let f = 0; f <= Math.round(seconds * 60); f++) {
    if (f > 0) world.step(1 / 60);
    const p = world.positions(cloth);
    const v = world.velocities(cloth);
    let k = 0;
    let u = 0;
    speed = 0;
    for (let i = 0; i < mass.length; i++) {
      const s2 = v[3 * i] ** 2 + v[3 * i + 1] ** 2 + v[3 * i + 2] ** 2;
      k += 0.5 * mass[i] * s2;
      u += mass[i] * 9.81 * p[3 * i + 1];
      speed += Math.sqrt(s2) / mass.length;
    }
    total.push([f / 60, k + u]);
    kinetic.push([f / 60, k]);
  }
  const floor = Math.min(...total.map((e) => e[1]));
  return {
    total: total.map(([t, e]) => [t, e - floor] as const),
    kinetic,
    finalSpeed: speed,
  };
}
