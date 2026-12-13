/**
 * Self-collision, on the CPU reference: the geometry it is built on, the candidate search, and
 * scenes where layers meet. Margins come from measured values (in the comments).
 */
import { describe, expect, it } from 'vitest';
import { createCpuWorld } from '../src/cpu/CpuWorld';
import { createGrid } from '../src/meshes/grid';
import { buildClothModel } from '../src/model/cloth';
import { buildLayout } from '../src/model/layout';
import {
  allocateSelfCandidates,
  closestOnTriangle,
  findSelfCandidates,
  SELF_CANDIDATES,
  type ClosestPoint,
} from '../src/sim/selfCollision';
import type { ClothSpec } from '../src/types';
import { crossingEdges } from './crossings';
import { meanSpeed, run, tube } from './scenes';

/** Default cloth thickness. */
const THICKNESS = 0.003;

/** A horizontal square sheet. */
function sheet(size: number, cells: number, center: [number, number, number]): ClothSpec {
  const g = createGrid({
    width: size,
    height: size,
    columns: cells,
    rows: cells,
    plane: 'xz',
    center,
  });
  return { positions: g.positions, triangles: g.triangles, uvs: g.uvs };
}

/** A skirt: a 15 cm tube, 45 cm long, held at ten points of its waist. */
function skirt(selfCollision: boolean): ClothSpec {
  const around = 40;
  const t = tube(0.15, 0.45, around, 18, 1);
  const pinned = Uint32Array.from({ length: around / 4 }, (_, i) => 4 * i);
  return { ...t, pinned, selfCollision };
}

describe('closest point on a triangle', () => {
  // Triangle (0,0,0), (1,0,0), (0,1,0), as vertices 1..3 of a stride-4 array.
  const pos = new Float32Array([0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1]);
  const out: ClosestPoint = { x: 0, y: 0, z: 0, u: 0, v: 0, w: 0 };
  const at = (x: number, y: number, z: number) => {
    closestOnTriangle(x, y, z, pos, 1, 2, 3, out);
    return [out.x, out.y, out.z, out.u, out.v, out.w].map((n) => Math.round(n * 1e6) / 1e6);
  };

  it('is the projection over the inside', () => {
    expect(at(0.2, 0.3, 0.5)).toEqual([0.2, 0.3, 0, 0.5, 0.2, 0.3]);
  });

  it('is on an edge beside it', () => {
    expect(at(0.5, -1, 0)).toEqual([0.5, 0, 0, 0.5, 0.5, 0]);
    expect(at(1, 1, 0)).toEqual([0.5, 0.5, 0, 0, 0.5, 0.5]);
  });

  it('is a corner beyond it', () => {
    expect(at(-1, -1, 2)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(at(3, -0.5, 0)).toEqual([1, 0, 0, 0, 1, 0]);
  });
});

describe('candidates', () => {
  /** Two parallel sheets 1 cm apart, as one world; returns the candidates of every vertex. */
  function twoLayers(gap: number, secondCollides = true) {
    const a = buildClothModel(sheet(0.1, 4, [0, 0, 0]));
    const b = buildClothModel({ ...sheet(0.1, 4, [0, gap, 0]), selfCollision: secondCollides });
    const layout = buildLayout([a, b]);
    const out = allocateSelfCandidates(layout);
    const vel = new Float32Array(layout.restState.length);
    findSelfCandidates(layout.restState, vel, layout, 1 / 120, out);
    const list = (v: number) => {
      const base = (SELF_CANDIDATES + 1) * v;
      return Array.from(out.candidates.subarray(base + 1, base + 1 + out.candidates[base]));
    };
    return { layout, list };
  }

  it("lists the facing layer's triangles, never the vertex's own", () => {
    const { layout, list } = twoLayers(0.006);
    const center = 12; // the middle of the 5×5 lower sheet
    const found = list(center);
    expect(found.length).toBeGreaterThan(0);
    const upper = layout.ranges[1];
    for (const t of found) {
      const corners = Array.from(layout.triangles.subarray(4 * t, 4 * t + 3));
      expect(corners).not.toContain(center);
      // In-plane neighbors are at least an edge (2.5 cm) away: only the upper sheet is near.
      expect(t).toBeGreaterThanOrEqual(upper.triangleStart);
    }
  });

  it('finds nothing farther than the thickness and margin', () => {
    const { list } = twoLayers(0.05);
    expect(list(12)).toEqual([]);
  });

  it('skips cloths that opt out', () => {
    const { list } = twoLayers(0.006, false);
    expect(list(12)).toEqual([]); // the upper sheet's triangles aren't in the grid
  });
});

describe('self-collision', () => {
  it('a sheet dropped on another rests on it, two thicknesses above the floor', () => {
    for (const self of [true, false]) {
      const world = createCpuWorld();
      const lower = world.addCloth({ ...sheet(0.4, 16, [0, THICKNESS, 0]), selfCollision: self });
      const upper = world.addCloth({ ...sheet(0.3, 12, [0.03, 0.1, 0.02]), selfCollision: self });
      world.addCollider({ kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] });
      let low = Infinity;
      run(world, 1.5, () => {
        const p = world.positions(upper);
        for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]);
      });
      if (self) {
        // Measured 5.8 mm: on top of the lower sheet, which lies at 3 mm.
        expect(low).toBeGreaterThan(1.8 * THICKNESS);
        const p = world.positions(lower);
        for (let i = 1; i < p.length; i += 3) expect(p[i]).toBeCloseTo(THICKNESS, 4);
        expect(meanSpeed(world.velocities(upper))).toBeLessThan(1e-3); // and comes to rest
      } else {
        expect(low).toBeLessThan(THICKNESS + 1e-4); // straight through, onto the floor
      }
    }
  });

  /** The most crossing edges of the skirt in a gusty breeze, checked every 1/6 s for 1 s. */
  const skirtCrossings = (self: boolean) => {
    const spec = skirt(self);
    const world = createCpuWorld();
    const cloth = world.addCloth(spec);
    world.setWind({ velocity: [2.5, 0, 0], gustiness: 0.5 });
    let most = 0;
    run(world, 1, (t) => {
      if (Math.round(t * 60) % 10 === 0) {
        most = Math.max(most, crossingEdges(spec.triangles, world.positions(cloth)));
      }
    });
    return most;
  };

  it('a skirt in a breeze passes through itself without self-collision', () => {
    expect(skirtCrossings(false)).toBeGreaterThan(150); // measured 385
  });

  it('a skirt in a breeze keeps its front out of its back', () => {
    // Measured 14: brief pokes of a millimeter at the hems, gone the next substep.
    expect(skirtCrossings(true)).toBeLessThan(40);
  });
});
