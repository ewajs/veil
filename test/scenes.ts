/** Shared scenes and measurements for the physics tests. */
import { createCpuWorld, type CpuWorld } from '../src/cpu/CpuWorld';
import { createGrid } from '../src/meshes/grid';
import type { ClothHandle, ClothSpec, Material, Vec3, WorldOptions } from '../src/types';

/** A square cloth hanging from its whole top edge (`'edge'`) or its two top corners (`'corners'`). */
export function hangingSquare(
  cells: number,
  material: Material = {},
  pins: 'edge' | 'corners' = 'edge',
  size = 1,
): ClothSpec {
  const g = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    center: [0, 1.5, 0],
  });
  const top = cells * g.stride;
  const pinned =
    pins === 'edge'
      ? Uint32Array.from({ length: g.stride }, (_, i) => top + i)
      : Uint32Array.from([top, top + cells]);
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs, pinned, material };
}

/** Length of the clamped end of {@link cantilever}, meters (the same at every resolution). */
export const CLAMP = 0.03;

/** A horizontal strip 30 cm long, clamped over its first {@link CLAMP} meters, sticking out along +x. */
export function cantilever(cells: number, material: Material = {}): ClothSpec {
  const g = createGrid({
    width: 0.3,
    height: 0.06,
    columns: cells,
    rows: Math.max(2, Math.round(cells / 5)),
    plane: 'xz',
    center: [0.15, 1, 0],
  });
  const pinned: number[] = [];
  for (let v = 0; v < g.positions.length / 3; v++)
    if (g.positions[3 * v] < CLAMP + 1e-6) pinned.push(v);
  return {
    positions: g.positions,
    triangles: g.triangles,
    uvs: g.uvs,
    pinned: Uint32Array.from(pinned),
    material,
  };
}

/** Runs `seconds` of 60 Hz frames, calling `each` after every frame with the time. */
export function run(world: CpuWorld, seconds: number, each?: (t: number) => void): void {
  const frames = Math.round(seconds * 60);
  for (let f = 1; f <= frames; f++) {
    world.step(1 / 60);
    each?.(f / 60);
  }
}

/** Creates a world with one cloth. */
export function single(
  spec: ClothSpec,
  options: WorldOptions = {},
): { world: CpuWorld; cloth: ClothHandle } {
  const world = createCpuWorld(options);
  return { world, cloth: world.addCloth(spec) };
}

/** Mean and largest edge length over rest length. */
export function edgeStretch(
  spec: ClothSpec,
  positions: Float32Array,
): { mean: number; max: number } {
  const seen = new Set<string>();
  let sum = 0;
  let count = 0;
  let max = 0;
  const p0 = spec.positions;
  for (let t = 0; t < spec.triangles.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = spec.triangles[3 * t + k];
      const b = spec.triangles[3 * t + ((k + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const d = (p: Float32Array) =>
        Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
      const r = d(positions) / d(p0);
      sum += r;
      count++;
      max = Math.max(max, r);
    }
  }
  return { mean: sum / count, max };
}

/** Mean speed of the vertices, m/s. */
export function meanSpeed(v: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < v.length / 3; i++) sum += Math.hypot(v[3 * i], v[3 * i + 1], v[3 * i + 2]);
  return sum / (v.length / 3);
}

/** Kinetic energy plus gravitational potential energy (relative to y = 0), joules. */
export function mechanicalEnergy(spec: ClothSpec, world: CpuWorld, cloth: ClothHandle): number {
  const p = world.positions(cloth);
  const v = world.velocities(cloth);
  const density = spec.material?.density ?? 0.1;
  // Lumped masses, recomputed from the rest shape (pinned vertices included: they never move).
  const mass = new Float64Array(p.length / 3);
  const r = spec.positions;
  for (let t = 0; t < spec.triangles.length / 3; t++) {
    const [a, b, c] = spec.triangles.subarray(3 * t, 3 * t + 3);
    const ux = r[3 * b] - r[3 * a],
      uy = r[3 * b + 1] - r[3 * a + 1],
      uz = r[3 * b + 2] - r[3 * a + 2];
    const wx = r[3 * c] - r[3 * a],
      wy = r[3 * c + 1] - r[3 * a + 1],
      wz = r[3 * c + 2] - r[3 * a + 2];
    const area = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    for (const i of [a, b, c]) mass[i] += (area * density) / 3;
  }
  let e = 0;
  for (let i = 0; i < mass.length; i++) {
    e += 0.5 * mass[i] * (v[3 * i] ** 2 + v[3 * i + 1] ** 2 + v[3 * i + 2] ** 2);
    e += mass[i] * 9.81 * p[3 * i + 1];
  }
  return e;
}

/** Lowest y of any vertex. */
export function lowest(p: Float32Array): number {
  let y = Infinity;
  for (let i = 0; i < p.length / 3; i++) y = Math.min(y, p[3 * i + 1]);
  return y;
}

/** Mean y of the vertices whose rest y is the lowest (the hem). */
export function hemHeight(spec: ClothSpec, p: Float32Array): number {
  const restLow = lowest(spec.positions);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < p.length / 3; i++) {
    if (spec.positions[3 * i + 1] < restLow + 1e-6) {
      sum += p[3 * i + 1];
      n++;
    }
  }
  return sum / n;
}

/**
 * An open tube around the y axis, a skirt-like shape: `around` vertices per ring, `rows + 1` rings
 * from `top` down `height` meters, welded at the seam. Ring 0 is the top; vertex `j * around + i` is
 * ring j, angle `2π i / around`.
 */
export function tube(
  radius: number,
  height: number,
  around: number,
  rows: number,
  top: number,
): { positions: Float32Array; triangles: Uint32Array } {
  const positions = new Float32Array(3 * around * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < around; i++) {
      const a = (2 * Math.PI * i) / around;
      positions.set(
        [radius * Math.cos(a), top - (height * j) / rows, radius * Math.sin(a)],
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
  return { positions, triangles: Uint32Array.from(triangles) };
}

/** Height of the lower of {@link tangledSheets}, meters. */
export const TANGLE_HEIGHT = 1;

/**
 * Two sheets `size` wide (`cells` × `cells`) 8 mm apart, held all around their borders, with a patch
 * of the upper one a third of `size` across already pulled 3 cm down through the lower one: a
 * crossing that self-collision alone keeps (it holds each vertex on the side it was on). Run without
 * gravity.
 */
export function tangledSheets(cells = 15, size = 0.3): [ClothSpec, ClothSpec] {
  const make = (x: number, y: number, z: number, dent: number): ClothSpec => {
    const g = createGrid({
      width: size,
      height: size,
      columns: cells,
      rows: cells,
      plane: 'xz',
      center: [x, y, z],
    });
    const radius = size / 6;
    for (let v = 0; v < g.positions.length / 3; v++) {
      const d = Math.hypot(g.positions[3 * v], g.positions[3 * v + 2]);
      if (d < radius) g.positions[3 * v + 1] -= dent * (1 - d / radius);
    }
    const border: number[] = [];
    for (let i = 0; i <= cells; i++) {
      border.push(i, cells * g.stride + i, i * g.stride, i * g.stride + cells);
    }
    return {
      positions: g.positions,
      triangles: g.triangles,
      uvs: g.uvs,
      pinned: Uint32Array.from(new Set(border)),
    };
  };
  // The upper grid is shifted off the lower one, so no edge lines up with a vertex below it.
  return [make(0, TANGLE_HEIGHT, 0, 0), make(0.007, TANGLE_HEIGHT + 0.008, 0.004, 0.038)];
}

/**
 * Two sheets that cut each other along a horizontal line, one vertical and one leaning forwards. A
 * little wavy: a perfectly straight crossing gives untangling no way to push at all.
 */
export function sheetsCutStraight(): [ClothSpec, ClothSpec] {
  const sheet = { width: 0.4, height: 0.2, columns: 16, rows: 8, center: [0, 0, 0] } as const;
  const [upright, leaning] = [
    createGrid(sheet),
    createGrid({ ...sheet, center: [0.007, 0.004, 0] }),
  ];
  const p = leaning.positions;
  for (let k = 0; k < p.length; k += 3) p[k + 2] = p[k + 1] - 0.003 + 0.002 * Math.sin(97 * p[k]);
  return [upright, leaning];
}

/**
 * A slightly wavy square of fabric, 40 cm, its lower edge `bottom` meters up, 17 vertices a side.
 * `pinned` holds its upper corners.
 */
export function crumpledSquare(bottom: number, pinned: boolean): ClothSpec {
  const [cells, size] = [16, 0.4];
  const grid = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    center: [0, bottom + size / 2, 0],
  });
  const p = grid.positions;
  for (let i = 0; i < p.length; i += 3) {
    p[i + 2] += 0.02 * Math.sin(7 * p[i + 1] + 5 * p[i]) + 0.01 * Math.sin(17 * p[i]);
  }
  const top = cells * grid.stride;
  return {
    positions: p,
    triangles: grid.triangles,
    uvs: grid.uvs,
    ...(pinned ? { pinned: Uint32Array.from([top, top + cells]) } : {}),
  };
}

/**
 * Pinches a pinned {@link crumpledSquare} onto itself: takes it right of its middle with a soft grab
 * and moves the hand for half a second, then keeps it still for `held` seconds.
 */
export async function pinchSquare(
  world: Pick<CpuWorld, 'step' | 'grab' | 'moveGrab' | 'readPositions'>,
  cloth: ClothHandle,
  held: number,
): Promise<Vec3> {
  for (let f = 0; f < 30; f++) world.step(1 / 60);
  const v = 8 * 17 + 12;
  const [x, y, z] = (await world.readPositions(cloth)).subarray(3 * v, 3 * v + 3);
  world.grab(cloth, v, [x, y, z], { radius: 0.05 });
  const hand = (t: number): Vec3 => [x - 0.4 * t, y + 0.1 * t, z + 0.2 * t];
  for (let f = 1; f <= 30; f++) {
    world.moveGrab(hand(f / 60));
    world.step(1 / 60);
  }
  for (let f = 0; f < 60 * held; f++) world.step(1 / 60);
  return hand(0.5);
}

/** Mean speed of a cloth's vertices over the next `seconds`, from frame to frame, m/s. */
export async function speedOver(
  world: Pick<CpuWorld, 'step' | 'readPositions'>,
  cloth: ClothHandle,
  seconds: number,
): Promise<number> {
  const frames = Math.round(60 * seconds);
  let before = (await world.readPositions(cloth)).slice();
  let sum = 0;
  for (let f = 0; f < frames; f++) {
    world.step(1 / 60);
    const after = (await world.readPositions(cloth)).slice();
    sum += meanSpeed(after.map((x, i) => (x - before[i]) * 60));
    before = after;
  }
  return sum / frames;
}
